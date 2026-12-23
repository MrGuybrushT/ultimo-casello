import { buildCity, type City } from '../shared/citymap';
import { DT, TICK_MS } from '../shared/constants';
import { wrapAngle } from '../shared/geom';
import type { Role } from '../shared/match';
import { newVehicle, Phys, type Block, type Input, type Vehicle } from '../shared/phys';
import { FLAG, ME_KEYS, packInput, unpackInput, type ClientMsg, type Hud, type RoomState, type ServerMsg, type Snapshot, type WireEvent } from '../shared/protocol';
import { VEHICLE_IDS, VEHICLES } from '../shared/vehicles';

/**
 * Other cars live this far behind the freshest snapshot: between two known poses most of the time, a short guess when
 * the network hiccups. What you see and what you bump into are the same car in the same place.
 */
const BEHIND = 2;

interface Pose { tick: number; x: number; z: number; h: number; vx: number; vz: number; steer: number; flags: number }
/** A car somebody else drives, for as long as it stays in view. */
export interface Other { alias: number; v: Vehicle; buf: Pose[]; flags: number; since: number }
export type ExitInfo = Extract<ServerMsg, { t: 'inizio' }>['exits'][number];

/**
 * DOM-free: prediction, reconciliation, interpolation. The browser draws it, the network test drives it.
 * Own car: simulated here at once, corrected by the server. Everything else: what the server says, slightly late.
 */
export class GameClient {
  readonly ws: WebSocket;
  room: RoomState | null = null;
  token = '';
  role: Role = 'polizia';
  city: City | null = null;
  phys: Phys | null = null;
  exits: ExitInfo[] = [];
  me: Vehicle | null = null;
  prev = { x: 0, z: 0, h: 0 };
  others = new Map<number, Other>();
  hud: Hud | null = null;
  rtt = 0;
  bytesIn = 0;
  /** Visual offset hiding corrections; whoever draws lets it fade. */
  corrX = 0; corrZ = 0;
  lastCorrection = 0;
  private offset = 0;
  private synced = false;
  private seq = 0;
  private outbox: number[] = [];
  private outboxSeq = 0;
  private pending: { seq: number; bits: number }[] = [];
  /** Street furniture and bars this browser broke on its own initiative, and with which input: the server may disagree. */
  private guessed = new Map<number, number>();
  private guessedBars = new Map<number, number>();

  onRoom: () => void = () => {};
  onStart: () => void = () => {};
  onEvent: (e: WireEvent) => void = () => {};
  onBlock: (b: Block) => void = () => {};
  onSay: (kind: string, text: string) => void = () => {};
  onTell: (x: number, z: number, text: string) => void = () => {};
  onCar: () => void = () => {};
  onError: (code: string, msg: string) => void = () => {};

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (ev) => { const s = String(ev.data); this.bytesIn += s.length; this.handle(JSON.parse(s) as ServerMsg); });
    this.ws.addEventListener('close', () => this.onError('disconnesso', 'Connessione persa.'));
  }
  opened(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((res, rej) => { this.ws.addEventListener('open', () => res(), { once: true }); this.ws.addEventListener('error', () => rej(new Error('ws')), { once: true }); });
  }
  send(m: ClientMsg) { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  ping() { this.send({ t: 'ping', c: performance.now() }); }
  serverTick() { return performance.now() / TICK_MS + this.offset; }

  protected handle(m: ServerMsg) {
    if (m.t === 'stanza') { this.room = m; if (m.phase !== 'gioco') this.pending = []; this.onRoom(); }
    else if (m.t === 'gettone') this.token = m.token;
    else if (m.t === 'inizio') this.begin(m);
    else if (m.t === 's') this.apply(m);
    else if (m.t === 'pong') { const r = performance.now() - m.c; this.rtt = this.rtt ? this.rtt * 0.8 + r * 0.2 : r; }
    else if (m.t === 'errore') this.onError(m.code, m.msg);
    else if (m.t === 'ciao') this.onError('ciao', m.reason);
  }

  private begin(m: Extract<ServerMsg, { t: 'inizio' }>) {
    if (!this.city || JSON.stringify(this.city.file) !== JSON.stringify(m.map)) this.city = buildCity(m.map);
    this.phys = new Phys(this.city);
    this.phys.blocks = [];
    this.role = m.role; this.exits = m.exits;
    this.me = null; this.hud = null; this.synced = false;
    this.others.clear(); this.guessed.clear(); this.guessedBars.clear();
    this.pending = []; this.outbox = [];
    this.onStart();
  }

  private held() { return !this.hud || this.hud.lock > 0 || !this.me || this.me.wreck > 0; }

  private simulate(v: Vehicle, bits: number, seq: number, held: boolean) {
    const ph = this.phys!, inp: Input = unpackInput(bits);
    ph.stepVehicle(v, held ? { ...inp, throttle: 0, brake: 0, steer: 0, handbrake: true } : inp);
    for (const o of this.others.values()) if (Math.abs(o.v.x - v.x) < 7) ph.collidePair(v, o.v, true);
    ph.collideStatic(v); ph.collideBlocks(v); ph.collideProps(v);
    for (const e of ph.events) {
      if (e.type === 'oggetto') this.guessed.set(e.prop, seq);
      if (e.type === 'sfondato') this.guessedBars.set(e.block, seq);
    }
  }

  /** Once per fixed tick, with what the hands are doing. */
  tick(input: Input) {
    if (!this.me || !this.phys || this.room?.phase !== 'gioco') return;
    const seq = this.seq++, bits = packInput(input);
    if (!this.outbox.length) this.outboxSeq = seq;
    this.outbox.push(bits);
    this.prev = { x: this.me.x, z: this.me.z, h: this.me.h };
    this.phys.events = [];
    this.simulate(this.me, bits, seq, this.held());
    for (const e of this.phys.events) if (e.type === 'oggetto') this.onEvent(['oggetto', e.prop, e.vx, e.vz]);
    this.pending.push({ seq, bits });
    if (this.pending.length > 180) this.pending.shift();
  }
  flush() {
    while (this.outbox.length) { const b = this.outbox.splice(0, 16); this.send({ t: 'in', s: this.outboxSeq, b }); this.outboxSeq += b.length; }
  }

  private apply(s: Snapshot) {
    const ph = this.phys;
    if (!ph) return;
    // snapshots are at least one trip late: trust the early ones, drift slowly towards the late ones
    const est = s.k - performance.now() / TICK_MS;
    if (!this.synced || Math.abs(est - this.offset) > 30) { this.offset = est; this.synced = true; } else this.offset += (est - this.offset) * (est > this.offset ? 0.2 : 0.02);
    if (s.hud) this.hud = s.hud;
    for (const b of s.blk ?? []) {
      const block: Block = { ...b, rects: b.rects.map(([x, z, h, w, l]) => ({ x, z, h, w, l })) };
      ph.blocks.push(block);
      this.onBlock(block);
    }
    for (const id of s.op ?? []) { const b = ph.blocks.find((q) => q.id === id); if (b) { b.open = true; this.guessedBars.delete(id); this.onBlock(b); } }
    for (const a of s.rm ?? []) this.others.delete(a);
    for (const [alias, model, color, damage] of s.add ?? []) {
      const v = newVehicle(alias, VEHICLES[VEHICLE_IDS[model]], color, 'traffico');
      v.damage = damage; v.active = true; v.driven = true;
      this.others.set(alias, { alias, v, buf: [], flags: 0, since: performance.now() });
    }
    for (const [alias, x, z, h, vx, vz, steer, flags] of s.d ?? []) this.others.get(alias)?.buf.push({ tick: s.k, x, z, h, vx, vz, steer, flags });
    for (const o of this.others.values()) {
      // no news means parked: repeat the last pose, or drawing would slide towards it for a whole second
      const p = o.buf.at(-1);
      if (p && p.tick < s.k) o.buf.push({ ...p, tick: s.k });
      while (o.buf.length > 24) o.buf.shift();
    }
    for (const e of s.ev ?? []) {
      if (e[0] === 'oggetto') { const known = ph.broken.has(e[1]); ph.broken.add(e[1]); this.guessed.delete(e[1]); if (known) continue; }
      this.onEvent(e);
    }
    this.reconcile(s);
    for (const [k, t] of s.say ?? []) this.onSay(k, t);
    for (const [x, z, t] of s.tell ?? []) this.onTell(x, z, t);
  }

  private reconcile(s: Snapshot) {
    const ph = this.phys!;
    let fresh = false;
    if (s.car || !this.me) {
      const [model, color, serial] = s.car!;
      this.me = newVehicle(0, VEHICLES[VEHICLE_IDS[model]], color, 'posto');
      this.me.active = this.me.driven = true; this.me.generation = serial;
      fresh = true;
      this.onCar();
    }
    const me = this.me, bx = me.x, bz = me.z;
    ME_KEYS.forEach((k, i) => { me[k] = s.me[i]; });
    this.pending = this.pending.filter((p) => p.seq > s.a);
    // anything I thought I broke with an input the server hasn't used yet will be broken again by the replay
    for (const [i, seq] of this.guessed) { ph.broken.delete(i); if (seq <= s.a) this.guessed.delete(i); }
    for (const [i, seq] of this.guessedBars) { const b = ph.blocks.find((q) => q.id === i); if (b) b.open = false; if (seq <= s.a) this.guessedBars.delete(i); }
    const held = this.held();
    this.poseAll();
    for (const p of this.pending) this.simulate(me, p.bits, p.seq, held);
    ph.events = [];
    const dx = bx - me.x, dz = bz - me.z;
    this.lastCorrection = fresh ? 0 : Math.hypot(dx, dz);
    if (fresh || this.lastCorrection > 8) { this.corrX = this.corrZ = 0; this.prev = { x: me.x, z: me.z, h: me.h }; }
    else { this.corrX += dx; this.corrZ += dz; this.prev.x -= dx; this.prev.z -= dz; }
  }

  /** Puts a remote car where it was (or, past the last snapshot, where it was going) at a given server tick. */
  pose(o: Other, t: number) {
    const b = o.buf, v = o.v;
    if (!b.length) return;
    let i = b.length - 1;
    while (i > 0 && b[i].tick > t) i--;
    const a = b[i], c = b[i + 1];
    if (c && t > a.tick) {
      const f = Math.min(1, (t - a.tick) / (c.tick - a.tick)), l = (p: number, q: number) => p + (q - p) * f;
      Object.assign(v, { x: l(a.x, c.x), z: l(a.z, c.z), h: a.h + wrapAngle(c.h - a.h) * f, vx: l(a.vx, c.vx), vz: l(a.vz, c.vz), steer: l(a.steer, c.steer) });
    } else {
      const ex = c ? 0 : Math.min(Math.max(0, t - a.tick), 10) * DT;
      Object.assign(v, { x: a.x + a.vx * ex, z: a.z + a.vz * ex, h: a.h, vx: a.vx, vz: a.vz, steer: a.steer });
    }
    o.flags = (c ?? a).flags;
    v.braking = !!(o.flags & FLAG.brake); v.wreck = o.flags & FLAG.wreck ? Math.max(v.wreck, DT) : 0; v.drift = o.flags & FLAG.slide ? 1 : 0;
    v.sinking = o.flags & FLAG.sink ? v.sinking || DT : 0;
  }
  poseAll() { const t = this.serverTick() - BEHIND; for (const o of this.others.values()) this.pose(o, t); }
  close() { this.ws.close(); }
}
