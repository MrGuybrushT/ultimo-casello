import { randomBytes, randomInt } from 'node:crypto';
import { generateCity } from '../shared/citygen';
import { buildCity, type City } from '../shared/citymap';

import { Match, points, type Result, type SeatInit } from '../shared/match';
import { IDLE, MAX_PLAYERS, SNAPSHOT_EVERY, unpackInput, type Phase, type RoomState, type ServerMsg } from '../shared/protocol';
import { NO_INPUT } from '../shared/phys';
import { RULES } from '../shared/rules';
import type { CityMapFile } from '../shared/citymap';
import { View } from './view';

export interface Conn { send(msg: ServerMsg): void }
/** Ticks without inputs before the hands come off the wheel (tab in background, packet storm...). */
const STARVE_TICKS = 20;
/** Jitter buffer; beyond this the oldest inputs go, to catch up. */
const MAX_QUEUE = 8;
/** How long a chair stays warm for somebody whose connection dropped. */
export const GRACE_MS = Number(process.env.GRACE_MS ?? 20_000);
const NEXT_MS = 14_000;
const BOTS = ['Ag. Bignami', 'App. Scelto', 'Brig. Lodi', 'Mar. Tedesco'];

export class Member {
  conn: Conn | null;
  token = randomBytes(16).toString('hex');
  points = 0;
  lostAt = 0;
  queue: { seq: number; bits: number }[] = [];
  bits = IDLE;
  lastSeq = -1;
  ack = -1;
  starve = 0;
  view: View | null = null;
  constructor(readonly id: number, public name: string, conn: Conn) { this.conn = conn; }
}

export interface CitySource { next(): { map: CityMapFile; city: City } }
/** A town nobody has seen before, every match. If twenty attempts in a row fail, the hand-drawn one never does. */
export const freshCity = (fallback: CityMapFile, seed = () => Math.floor(Math.random() * 2 ** 31), log: (msg: string, extra: object) => void = () => {}): CitySource => ({
  next() {
    const s = seed(), t0 = performance.now(), map = generateCity(s, (rejected, why) => log('city rejected', { seed: rejected, why })) ?? fallback, city = buildCity(map);
    log('city ready', { name: map.name, seed: map.seed, ms: Math.round(performance.now() - t0) });
    return { map, city };
  },
});
export const fixedCity = (map: CityMapFile): CitySource => { const city = buildCity(map); return { next: () => ({ map, city }) }; };

/** Up to six people, one evening: everybody drives the getaway car once, then the ranking, then the arguments. */
export class Room {
  members: Member[] = [];
  phase: Phase = 'atrio';
  match: Match | null = null;
  emptySince = Date.now();
  bytesOut = 0;
  private map: CityMapFile | null = null;
  private turns: number[] = [];
  private round = 0;
  private result: Result | null = null;
  private note = '';
  private thiefName = '';
  private botThief = false;
  private nextAt = 0;

  constructor(readonly code: string, private cities: CitySource) {}

  get full() { return this.members.length >= MAX_PLAYERS; }
  get present() { return this.members.filter((m) => m.conn).length; }
  private get host() { return this.members.find((m) => m.conn); }

  join(id: number, name: string, conn: Conn): Member {
    const m = new Member(id, name, conn);
    this.members.push(m);
    conn.send({ t: 'gettone', token: m.token });
    this.tell();
    return m;
  }
  /** Same tab, same chair. */
  back(token: string, conn: Conn): Member | null {
    const m = this.members.find((q) => q.token === token);
    if (!m) return null;
    m.conn = conn; m.lostAt = 0; m.queue = []; m.lastSeq = -1; m.ack = -1; m.bits = IDLE;
    conn.send({ t: 'gettone', token: m.token });
    const seat = this.match && m.view ? m.view.seat : null;
    if (this.phase === 'gioco' && this.match && seat) {
      if (seat.brain) this.match.handBack(seat);
      m.view = new View(this.match, seat);
      this.greet(m);
    }
    this.tell();
    return m;
  }
  lost(m: Member, onPurpose = false) {
    m.conn = null; m.lostAt = onPurpose ? 1 : Date.now(); m.bits = IDLE; m.queue = [];
    if (this.phase !== 'gioco' || !m.view) this.members = this.members.filter((q) => q !== m);
    if (this.present === 0) this.emptySince = Date.now();
    this.tell();
  }

  start(by: Member, bot: boolean) {
    if (by !== this.host || this.phase === 'gioco' || this.phase === 'fine') return;
    for (const m of this.members) m.points = 0;
    this.botThief = bot;
    this.turns = bot ? [-1] : this.members.map((m) => m.id);
    for (let i = this.turns.length - 1; i > 0; i--) { const k = randomInt(i + 1); [this.turns[i], this.turns[k]] = [this.turns[k], this.turns[i]]; }
    this.round = 0;
    this.play();
  }
  next(by: Member) { if (by === this.host && this.phase === 'fine') this.advance(); else if (by === this.host && this.phase === 'classifica') { this.phase = 'atrio'; this.tell(); } }
  private advance() {
    this.round++;
    // whoever left has lost their turn; whoever came late gets one
    this.turns = this.turns.filter((id, i) => i < this.round || this.members.some((m) => m.id === id));
    if (!this.botThief) for (const m of this.members) if (!this.turns.includes(m.id)) this.turns.push(m.id);
    if (this.round >= this.turns.length) { this.phase = 'classifica'; this.match = null; this.tell(); return; }
    this.play();
  }

  private play() {
    const { map, city } = this.cities.next(), thief = this.turns[this.round];
    const seats: SeatInit[] = this.members.map((m) => ({ id: m.id, name: m.name, bot: false, role: m.id === thief ? ('ladro' as const) : ('polizia' as const) }));
    if (this.botThief) seats.push({ id: -1, name: 'Il Cugino', bot: true, role: 'ladro' });
    for (let i = 0; seats.filter((s) => s.role === 'polizia').length < RULES.bots.police; i++) seats.push({ id: -10 - i, name: BOTS[i], bot: true, role: 'polizia' });
    // Nobody is ever told this number: with it a browser could work out every closed street.
    this.match = new Match(city, seats, randomInt(2 ** 32));
    this.map = map; this.result = null; this.note = ''; this.phase = 'gioco';
    this.thiefName = this.match.thief.name;
    for (const m of this.members) {
      m.queue = []; m.ack = -1; m.bits = IDLE; m.starve = 0;
      m.view = new View(this.match, this.match.seats.find((s) => s.id === m.id)!);
      this.greet(m);
    }
    this.tell();
  }
  private greet(m: Member) {
    m.conn?.send({ t: 'inizio', role: m.view!.seat.role, map: this.map!, exits: this.match!.exits.map(({ id, name, x, z, h, radius }) => ({ id, name, x, z, h, radius })) });
  }

  push(m: Member, first: number, bits: number[]) {
    bits.forEach((b, i) => {
      const seq = first + i;
      if (seq <= m.lastSeq) return; // duplicate
      m.lastSeq = seq;
      m.queue.push({ seq, bits: b & 0x3ffff });
    });
    if (m.queue.length > MAX_QUEUE) m.ack = m.queue.splice(0, m.queue.length - MAX_QUEUE).at(-1)!.seq;
  }

  step() {
    if (this.phase === 'fine' && Date.now() > this.nextAt) this.advance();
    const g = this.match;
    if (this.phase !== 'gioco' || !g) return;
    const now = Date.now();
    for (const m of this.members) {
      const seat = m.view?.seat;
      if (!seat) continue;
      if (!m.conn && now - m.lostAt > GRACE_MS && !seat.brain) {
        if (seat.role === 'ladro') return this.finish(null, `${m.name} è sparito. Turno annullato: scappare dalla partita non vale.`);
        g.automate(seat);
      }
      if (seat.brain) continue;
      const q = m.queue.shift();
      if (q) { m.bits = q.bits; m.ack = q.seq; m.starve = 0; } else if (++m.starve > STARVE_TICKS) m.bits = IDLE;
      seat.input = m.conn ? unpackInput(m.bits) : { ...NO_INPUT };
    }
    g.step();
    const due = g.tick % SNAPSHOT_EVERY === 0 || !!g.result;
    for (const m of this.members) {
      if (!m.view) continue;
      m.view.watch();
      if (due && m.conn) m.conn.send(m.view.snapshot(m.ack));
    }
    if (g.result) this.finish(g.result, '');
    else if (this.present === 0 && now - this.emptySince > GRACE_MS) this.finish(null, 'Tutti a casa.');
  }
  private finish(r: Result | null, note: string) {
    const g = this.match!;
    if (r) for (const m of this.members) {
      const s = m.view?.seat;
      if (!s) continue;
      m.points += points(r, s.role, r.by === m.id);
    }
    this.result = r; this.note = note; this.phase = 'fine'; this.nextAt = Date.now() + NEXT_MS;
    this.thiefName = g.thief.name;
    this.members = this.members.filter((m) => m.conn);
    for (const m of this.members) m.view = null;
    this.match = null;
    this.tell();
  }

  tell() {
    const now = this.turns[this.round];
    const members = this.members.map((m) => {
      const i = this.turns.indexOf(m.id);
      return { id: m.id, name: m.name, points: m.points, here: !!m.conn, host: m === this.host, turn: i >= 0 && i < this.round ? ('fatto' as const) : m.id === now && this.phase === 'gioco' ? ('ora' as const) : ('attesa' as const) };
    });
    for (const m of this.members) {
      const s: RoomState = { t: 'stanza', code: this.code, you: m.id, phase: this.phase, members, round: this.round + 1, rounds: this.turns.length, result: this.result, note: this.note, thief: this.thiefName, nextIn: this.phase === 'fine' ? Math.max(0, Math.round((this.nextAt - Date.now()) / 1000)) : 0 };
      m.conn?.send(s);
    }
  }
}
