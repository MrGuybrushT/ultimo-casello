import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GameClient } from '../src/client/net';
import { TICK_MS } from '../src/shared/constants';
import { NO_INPUT, type Input } from '../src/shared/phys';
import type { ClientMsg, ServerMsg } from '../src/shared/protocol';

const PORT = 18_431, URL_WS = `ws://127.0.0.1:${PORT}/ws`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The real client, with a real socket and somebody else's Wi-Fi in the middle. */
class Player extends GameClient {
  corrections: number[] = [];
  errors: string[] = [];
  drive: (t: number) => Partial<Input> = () => ({});
  private timer: ReturnType<typeof setInterval> | undefined;
  private n = 0;
  constructor(private lag = 0) { super(URL_WS); this.onError = (c) => this.errors.push(c); }
  override send(m: ClientMsg) { if (this.lag) setTimeout(() => super.send(m), this.lag / 2); else super.send(m); }
  protected override handle(m: ServerMsg) {
    const go = () => { super.handle(m); if (m.t === 's' && this.hud && this.hud.lock <= 0) this.corrections.push(this.lastCorrection); };
    if (this.lag) setTimeout(go, this.lag / 2); else go();
  }
  play() {
    let last = performance.now(), acc = 0;
    this.timer = setInterval(() => {
      acc += performance.now() - last; last = performance.now();
      while (acc >= TICK_MS) { acc -= TICK_MS; this.poseAll(); this.tick({ ...NO_INPUT, ...this.drive(this.n++) }); }
      this.flush();
    }, 8);
  }
  stop() { clearInterval(this.timer); this.close(); }
}
const until = async (what: string, ok: () => boolean, ms = 10_000) => { const t = Date.now(); while (!ok()) { if (Date.now() - t > ms) throw new Error(`mai successo: ${what}`); await sleep(20); } };

let server: ChildProcess, log = '';
beforeAll(async () => {
  server = spawn(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], { env: { ...process.env, PORT: String(PORT), GRACE_MS: '2500', CITTA: process.env.CITTA ?? 'disegnata' } });
  server.stdout!.on('data', (d) => { log += d; }); server.stderr!.on('data', (d) => { log += d; });
  await until('server in ascolto', () => log.includes('listening'), 20_000);
});
afterAll(() => { server.kill('SIGTERM'); });

describe('rete', () => {
  it('sei giocatori veri, metà con 80 ms di latenza, giocano e finiscono una partita', async () => {
    const ps = Array.from({ length: 6 }, (_, i) => new Player(i % 2 ? 80 : 0));
    await Promise.all(ps.map((p) => p.opened()));
    ps[0].send({ t: 'crea', name: 'Capo' });
    await until('stanza', () => !!ps[0].room);
    const code = ps[0].room!.code;
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    for (let i = 1; i < 6; i++) { ps[i].send({ t: 'entra', code, name: `G${i}` }); await until(`ingresso ${i}`, () => ps[i].room?.members.length === i + 1); }
    const seventh = new Player(); await seventh.opened(); seventh.send({ t: 'entra', code, name: 'Troppo' });
    await until('settimo respinto', () => seventh.errors.includes('stanza_piena')); seventh.stop();

    ps[1].send({ t: 'via' }); await sleep(250);
    expect(ps[0].room!.phase).toBe('atrio'); // only the host starts
    ps[0].send({ t: 'via' });
    await until('partita', () => ps.every((p) => p.me));
    expect(ps.filter((p) => p.role === 'ladro')).toHaveLength(1);
    const thief = ps.find((p) => p.role === 'ladro')!, cops = ps.filter((p) => p !== thief);
    const from = cops.map((c) => [c.me!.x, c.me!.z]), t0 = performance.now(), b0 = ps.map((p) => p.bytesIn);
    cops.forEach((c, k) => { c.drive = (t) => ({ throttle: 1, steer: Math.sin(t / 50 + k) * 0.7 }); });
    ps.forEach((p) => p.play());
    await sleep(19_000);
    cops.forEach((c, i) => expect(Math.hypot(c.me!.x - from[i][0], c.me!.z - from[i][1]), `volante ${i} ferma`).toBeGreaterThan(5));
    for (const p of cops) {
      const s = [...p.corrections].sort((a, b) => a - b);
      expect(s.length).toBeGreaterThan(100);
      expect(s[Math.floor(s.length * 0.9)], 'correzione al 90° percentile, metri').toBeLessThan(0.25);
    }
    const kbs = ps.map((p, i) => (p.bytesIn - b0[i]) / (performance.now() - t0));
    console.log('KB/s per giocatore', kbs.map((k) => k.toFixed(1)).join(' '));
    expect(Math.max(...kbs)).toBeLessThan(50);

    // three walk out: machines take their chairs and arrest a thief who never moved
    const token = cops[2].token;
    for (const c of cops.slice(2)) c.stop();
    cops[0].drive = cops[1].drive = () => ({ handbrake: true });
    await sleep(500);
    const again = new Player(80); await again.opened(); again.send({ t: 'entra', code, name: 'Rientro', token });
    await until('rientro al proprio posto', () => again.role === 'polizia' && !!again.me);
    expect(again.token).toBe(token); again.play(); again.drive = () => ({ handbrake: true });
    // usually a minute, but one time in twenty the machines need two or three to find him
    await until('fine', () => thief.room!.phase === 'fine', 240_000);
    expect(thief.room!.result).toMatchObject({ winner: 'polizia', how: 'arresto' });
    expect(thief.room!.members.some((m) => m.points > 0)).toBe(true);
    ps[0].send({ t: 'avanti' });
    await until('secondo turno', () => thief.room!.phase === 'gioco' && thief.room!.round === 2);
    for (const p of [...ps, again]) p.stop();
    expect(log).not.toContain('crashed');
  }, 300_000);

  it('rifiuta sciocchezze senza cadere', async () => {
    const p = new Player(); await p.opened();
    for (const junk of ['ciao', '{}', '[]', 'null', '{"t":"in","s":-1,"b":[1]}', '{"t":"in","s":1,"b":["x"]}', '{"t":"crea","name":{"a":1}}', '{"t":"entra","code":"AAAAAA"}']) p.ws.send(junk);
    await until('stanza inesistente', () => p.errors.includes('stanza_inesistente'));
    p.ws.send('x'.repeat(5000)); await sleep(200);
    expect(p.ws.readyState).toBeGreaterThan(1);
    const http = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${PORT}${path}`, init);
    expect((await http('/healthz')).status).toBe(200);
    expect((await http('/%2e%2e/%2e%2e/package.json')).status).toBe(404);
    expect((await http('/', { method: 'POST' })).status).toBe(405);
    expect(await (await http('/metrics')).text()).toContain('casello_rooms');
  });
});
