import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { TICK_MS } from '../shared/constants';
import { parseMap } from '../shared/mapfile';
import { CODE_ALPHABET, isRoomCode, sanitizeName, type ClientMsg, type ServerMsg } from '../shared/protocol';
import { fixedCity, freshCity, Room, type Member } from './room';

const PORT = Number(process.env.PORT ?? 8080), HOST = process.env.HOST ?? '0.0.0.0';
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? 'dist/public'), CONTENT_DIR = resolve(process.env.CONTENT_DIR ?? 'content');
const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 8), MAX_CLIENTS = MAX_ROOMS * 8;
/** Comma-separated origins allowed to open a WebSocket. Empty = same host only. */
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const ROOM_IDLE_MS = 60_000;

const log = (level: string, msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...extra }));

// ---------------------------------------------------------------- rooms and the clock
const drawn = parseMap(JSON.parse(await readFile(join(CONTENT_DIR, 'maps/ultimo-casello.json'), 'utf8')));
/** CITTA: empty = a new one every match, `disegnata` = the hand-drawn one, a number = always the town with that seed. */
const CITTA = process.env.CITTA ?? '';
const cities = CITTA === 'disegnata' ? fixedCity(drawn) : freshCity(drawn, CITTA ? () => Number(CITTA) >>> 0 : undefined, (msg, extra) => log('info', msg, { ...extra }));
const rooms = new Map<string, Room>();
const metrics = { connections: 0, in: 0, out: 0, limited: 0, matches: 0, overruns: 0, tickMs: 0, maxTickMs: 0 };

function newRoom(): Room | null {
  if (rooms.size >= MAX_ROOMS) return null;
  let code: string;
  do code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(''); while (rooms.has(code));
  const r = new Room(code, cities);
  rooms.set(code, r);
  return r;
}

// Fixed step with an accumulator: setInterval jitter doesn't change the speed of the game.
let last = performance.now(), acc = 0;
const loop = setInterval(() => {
  const now = performance.now();
  acc += now - last; last = now;
  if (acc > 250) { metrics.overruns++; acc = TICK_MS; } // way behind: drop time instead of spiralling
  while (acc >= TICK_MS) {
    const t0 = performance.now();
    for (const [code, r] of rooms) {
      const before = r.phase;
      try { r.step(); } catch (e) {
        // one broken match must not take the other seven down with it
        log('error', 'room crashed', { room: code, err: e instanceof Error ? e.stack : String(e) });
        for (const m of r.members) m.conn?.send({ t: 'ciao', reason: 'La stanza è andata a sbattere. Colpa nostra.' });
        rooms.delete(code);
        continue;
      }
      if (before === 'gioco' && r.phase !== 'gioco') metrics.matches++;
    }
    const ms = performance.now() - t0;
    metrics.tickMs = metrics.tickMs * 0.99 + ms * 0.01;
    metrics.maxTickMs = Math.max(metrics.maxTickMs * 0.9995, ms);
    acc -= TICK_MS;
  }
  const t = Date.now();
  for (const [code, r] of rooms) if (r.present === 0 && t - r.emptySince > ROOM_IDLE_MS) { rooms.delete(code); log('info', 'room closed', { room: code }); }
}, 4);

// ---------------------------------------------------------------- http
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
async function serve(req: IncomingMessage, res: ServerResponse) {
  try {
    let rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = normalize(join(STATIC_DIR, rel));
    if (!file.startsWith(STATIC_DIR + sep)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'",
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Strada chiusa.'); }
}
function renderMetrics(): string {
  let players = 0, playing = 0;
  for (const r of rooms.values()) { players += r.present; if (r.phase === 'gioco') playing++; }
  const rows: [string, 'gauge' | 'counter', number][] = [
    ['rooms', 'gauge', rooms.size], ['rooms_playing', 'gauge', playing], ['players', 'gauge', players], ['ws_connections', 'gauge', metrics.connections],
    ['ws_messages_in_total', 'counter', metrics.in], ['ws_bytes_out_total', 'counter', metrics.out], ['ws_rate_limited_total', 'counter', metrics.limited], ['matches_total', 'counter', metrics.matches],
    ['tick_overruns_total', 'counter', metrics.overruns], ['tick_avg_ms', 'gauge', metrics.tickMs], ['tick_max_ms', 'gauge', metrics.maxTickMs],
  ];
  return rows.map(([n, t, v]) => `# TYPE casello_${n} ${t}\ncasello_${n} ${v}`).join('\n') + '\n';
}
let closing = false;
const server = createServer((req, res) => {
  if (req.url === '/healthz') { res.writeHead(closing ? 503 : 200, { 'content-type': 'text/plain' }).end(closing ? 'draining' : 'ok'); return; }
  if (req.url === '/metrics') { res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' }).end(renderMetrics()); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  void serve(req, res);
});

// ---------------------------------------------------------------- websocket
const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws' || closing || wss.clients.size >= MAX_CLIENTS) { socket.destroy(); return; }
  const origin = req.headers.origin;
  if (origin) {
    let ok = ALLOWED_ORIGINS.includes(origin);
    try { ok ||= new URL(origin).host === (req.headers['x-forwarded-host'] ?? req.headers.host); } catch { /* not an origin */ }
    if (!ok) { log('warn', 'ws origin rejected', { origin }); socket.destroy(); return; }
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

let nextId = 1;
wss.on('connection', (ws: WebSocket) => {
  metrics.connections++;
  const id = nextId++;
  let room: Room | null = null, me: Member | null = null, tokens = 120, refill = Date.now(), alive = true, guesses = 0;
  const conn = { send: (m: ServerMsg) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (m.t === 's' && ws.bufferedAmount > 256 * 1024) { ws.terminate(); return; } // a client this far behind won't catch up by receiving more
    const s = JSON.stringify(m);
    metrics.out += s.length;
    ws.send(s);
  } };
  const fail = (code: Extract<ServerMsg, { t: 'errore' }>['code'], msg: string) => conn.send({ t: 'errore', code, msg });
  const leave = (onPurpose: boolean) => { if (room && me && me.conn === conn) room.lost(me, onPurpose); room = null; me = null; };

  ws.on('pong', () => { alive = true; });
  const beat = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; ws.ping(); }, 10_000);

  ws.on('message', (data, binary) => {
    metrics.in++;
    const now = Date.now();
    tokens = Math.min(120, tokens + ((now - refill) / 1000) * 90); refill = now;
    if (--tokens < 0) { metrics.limited++; fail('troppi_messaggi', 'Troppi messaggi.'); ws.close(1008, 'rate limited'); return; }
    if (binary) return;
    let m: ClientMsg;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'in':
        if (!room || !me || !Number.isSafeInteger(m.s) || m.s < 0 || !Array.isArray(m.b) || !m.b.length || m.b.length > 16 || !m.b.every(Number.isInteger)) return;
        room.push(me, m.s, m.b);
        return;
      case 'ping': if (typeof m.c === 'number') conn.send({ t: 'pong', c: m.c }); return;
      case 'crea': {
        leave(true);
        const r = newRoom();
        if (!r) { fail('server_pieno', 'Server pieno. Riprova tra poco.'); return; }
        room = r; me = r.join(id, sanitizeName(m.name), conn);
        log('info', 'room created', { room: r.code, id });
        return;
      }
      case 'entra': {
        const code = typeof m.code === 'string' ? m.code.toUpperCase().trim() : '', r = isRoomCode(code) ? rooms.get(code) : undefined;
        if (!r) { fail('stanza_inesistente', 'Questa stanza non esiste. O non esiste più.'); if (++guesses > 20) ws.close(1008, 'guessing'); return; }
        if (r === room) return;
        leave(true);
        const old = typeof m.token === 'string' ? r.back(m.token, conn) : null;
        if (!old && r.full) { fail('stanza_piena', 'Stanza piena: sei è il massimo, anche in macchina.'); return; }
        room = r; me = old ?? r.join(id, sanitizeName(m.name), conn);
        log('info', old ? 'player back' : 'player joined', { room: r.code, id });
        return;
      }
      case 'via': if (room && me) room.start(me, m.bot === true); return;
      case 'avanti': if (room && me) room.next(me); return;
      case 'esci': leave(true); return;
      default: fail('richiesta', 'Messaggio sconosciuto.');
    }
  });
  ws.on('close', () => { metrics.connections--; clearInterval(beat); leave(false); });
  ws.on('error', (err) => log('warn', 'ws error', { id, err: String(err) }));
});
server.listen(PORT, HOST, () => log('info', 'listening', { port: PORT, staticDir: STATIC_DIR, maxRooms: MAX_ROOMS }));

function shutdown(sig: string) {
  if (closing) return;
  closing = true;
  log('info', 'shutting down', { sig, rooms: rooms.size });
  for (const ws of wss.clients) { ws.send(JSON.stringify({ t: 'ciao', reason: 'Server in manutenzione: il casellante è in pausa.' } satisfies ServerMsg)); ws.close(1001, 'shutdown'); }
  clearInterval(loop);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
