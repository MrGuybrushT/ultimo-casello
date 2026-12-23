import type { City } from './citymap';
import { makeMaze, type Exit } from './closures';
import { DT, TICK_HZ } from './constants';
import { clamp } from './geom';
import { newVehicle, NO_INPUT, Phys, type Block, type Input, type SimEvent, type Vehicle } from './phys';
import { CopBrain, ThiefBrain } from './bots';
import { Parking } from './parking';
import { mulberry32 } from './rng';
import { RoadGraph } from './roads';
import { RULES } from './rules';
import { Traffic, type Host } from './traffic';
import { VEHICLES, type VehicleSpec } from './vehicles';

export type Role = 'ladro' | 'polizia';
export interface SeatInit { id: number; name: string; bot: boolean; role: Role }
export interface Seat extends SeatInit {
  v: Vehicle;
  input: Input;
  brain: { think(): Input } | null;
  /** Vehicles in view and the last tick they were. The only thing anybody, bots included, may act upon. */
  sees: Map<number, number>;
  /** Closures this seat has found out about. */
  knows: Set<number>;
  /** Seconds to go before a new patrol car, 0 = driving. */
  out: number;
  hold: number;
  resetAt: number;
  suspicion: number;
}
export type How = 'fuga' | 'arresto' | 'rottame' | 'lago' | 'tempo';
export interface Result { winner: Role; how: How; by: number; seconds: number; tried: number; swaps: number }
/** Got away in the very car he started in, which every cop in town was looking for. */
export const loyal = (r: Result) => r.how === 'fuga' && r.swaps === 0;
/** Points of one turn. `mine`: this is the cop who made the arrest. */
export const points = (r: Result, role: Role, mine: boolean) =>
  role === 'ladro' ? (r.winner === 'ladro' ? 5 + (loyal(r) ? 2 : 0) : Math.min(2, r.tried))
    : r.winner !== 'polizia' ? 0 : r.how === 'tempo' ? 1 : mine ? 3 : 2;
export interface Report { x: number; z: number; r: number; until: number }
/** What gave the thief away, and the exact spot. For his eyes only. */
export interface Tell { x: number; z: number; text: string }
/** What the police believe about where he is. `live`: somebody is looking at him right now. */
export interface Contact { x: number; z: number; h: number; speed: number; tick: number; live: boolean }

/** Lines on the radio. `to`: a side, or everybody. */
export type Say = { to: Role | 'tutti'; kind: 'radio' | 'banda' | 'avviso'; text: string };

const T = (s: number) => Math.round(s * TICK_HZ);
export const LOCK = T(RULES.lock), RELEASE = T(RULES.lock + RULES.headStart), LIMIT = T(RULES.limit) + LOCK;

/**
 * One chase, from the alarm to the last toll. Deterministic: same seed, same seats, same inputs, same ending.
 * It knows everything; who may be told what is decided by `sees`, `knows`, and the code that writes to the sockets.
 */
export class Match implements Host {
  readonly phys: Phys;
  readonly roads: RoadGraph;
  readonly exits: Exit[];
  readonly seats: Seat[] = [];
  readonly vehicles: Vehicle[] = [];
  live: Vehicle[] = [];
  anchors: { x: number; z: number }[] = [];
  tick = 0;
  opening = true;
  result: Result | null = null;
  arrest = 0;
  /** The car the police are after: maybe the right one. -1 = no idea. */
  wanted = -1;
  /** Model on the stolen car report, when that is all there is. */
  hearsay = '';
  contact: Contact | null = null;
  reports: Report[] = [];
  /** This tick's news. */
  says: Say[] = [];
  tells: Tell[] = [];
  happened: SimEvent[] = [];
  swaps = 0;
  readonly rand: () => number;
  private traffic: Traffic;
  private parking: Parking;
  private lastReport = -1e9;
  private pending: { at: number; x: number; z: number; r: number; text: string }[] = [];
  private theft: { at: number; x: number; z: number; name: string } | null = null;
  private lastNews = 0;
  private jokeAt = 0;
  readonly thief: Seat;

  constructor(readonly city: City, seats: SeatInit[], seed: number, options: { traffic?: boolean; closures?: number } = {}) {
    this.rand = mulberry32(seed);
    this.phys = new Phys(city);
    this.phys.hurt = (v, amount) => this.hurt(v, amount);
    const maze = makeMaze(city, this.rand, options.closures);
    this.phys.blocks = maze.blocks;
    this.exits = maze.exits;
    this.roads = new RoadGraph(city);
    this.roads.close(maze.closed);
    const C = city.file.cell, W = city.file.width;
    this.traffic = new Traffic(this);
    this.parking = new Parking(this, new Set(city.bays.flatMap((b, i) => (maze.blocks.some((k) => Math.hypot(k.x - b.x, k.z - b.z) < 11 + C / 2) || maze.closed.has(Math.floor(b.z / C) * W + Math.floor(b.x / C)) ? [i] : []))));

    const bank = city.place('banca'), spots = this.policeSpots(bank, seats.filter((s) => s.role === 'polizia').length);
    for (const s of seats) {
      const v = this.addVehicle(VEHICLES[s.role === 'ladro' ? 'notturna' : 'pattuglia'], s.role === 'ladro' ? '#23222b' : '#f4f6f8', 'posto');
      const at = s.role === 'ladro' ? bank : spots.pop()!;
      this.activate(v, at.x, at.z, at.h);
      v.driven = true;
      const seat: Seat = { ...s, v, input: { ...NO_INPUT }, brain: null, sees: new Map(), knows: new Set(s.role === 'polizia' ? maze.blocks.map((b) => b.id) : maze.exits.flatMap((e) => [e.block.id, e.vans.id])), out: 0, hold: 0, resetAt: -1e9, suspicion: 0 };
      this.seats.push(seat);
      if (s.bot) this.automate(seat);
    }
    this.thief = this.seats.find((s) => s.role === 'ladro')!;
    this.wanted = this.thief.v.id;
    this.contact = { x: bank.x, z: bank.z, h: bank.h, speed: 0, tick: 0, live: false };
    this.anchors = this.seats.map((s) => s.v);
    if (options.traffic !== false) { this.traffic.populate(); this.parking.populate(); }
    else this.traffic.populate = this.parking.populate = () => {};
    this.opening = false;
    this.jokeAt = LOCK + T(25);
    this.look();
  }

  /** Give a chair to a machine: at the start, or when somebody's Wi-Fi gives up. */
  automate(s: Seat) { s.bot = true; s.v.ai = this.traffic.newDriver(this.roads.nearest(s.v.x, s.v.z, s.v.h, 200) ?? this.roads.nodes[0]); s.brain = s.role === 'ladro' ? new ThiefBrain(this, s) : new CopBrain(this, s); }
  /** ...and back to a person. */
  handBack(s: Seat) { s.bot = false; s.brain = null; s.v.ai = null; s.input = { ...NO_INPUT }; }
  get driver() { return this.traffic; }
  get cops() { return this.seats.filter((s) => s.role === 'polizia'); }
  isSeat(v: Vehicle) { return this.seats.some((s) => s.v === v); }
  get seconds() { return Math.max(0, (this.tick - LOCK) / TICK_HZ); }

  // ---------------------------------------------------------------- cars come and go
  addVehicle(spec: VehicleSpec, color: string, role: Vehicle['role']): Vehicle {
    const v = newVehicle(this.vehicles.length, spec, color, role);
    this.vehicles.push(v);
    return v;
  }
  activate(v: Vehicle, x: number, z: number, h: number) {
    Object.assign(v, { x, z, h, vx: 0, vz: 0, yaw: 0, spin: 0, steer: 0, throttle: 0, braking: false, drift: 0, slip: 0, driven: false, ai: null, handbrake: false, sinking: 0, hit: 0, damage: 0, wreck: 0, generation: v.generation + 1 });
    if (!v.active) { v.active = true; this.live.push(v); }
  }
  retire(v: Vehicle) {
    if (v.ai) this.traffic.release(v);
    v.active = false; v.ai = null; v.driven = false;
    this.live = this.live.filter((o) => o !== v);
  }

  /** Patrol cars start scattered, never on top of the bank. */
  private policeSpots(bank: { x: number; z: number }, n: number) {
    const { min, max } = RULES.policeStart, out: { x: number; z: number; h: number }[] = [];
    const steps = this.roads.distances(this.roads.nearest(bank.x, bank.z, null, 200)!.id);
    const around = this.roads.nodes.filter((q) => { const d = Math.hypot(q.x - bank.x, q.z - bank.z); return !q.closed && steps[q.id] >= 0 && d > min && d < max; });
    // as the crow flies the cemetery island is next door; by car it's a pilgrimage
    const near = around.filter((q) => steps[q.id] * this.city.file.cell < Math.hypot(q.x - bank.x, q.z - bank.z) * 1.8), ring = near.length > 20 ? near : around;
    while (out.length < n) {
      // farthest of a handful: spread out, but not the same corners every night
      let best = ring[0], bd = -1;
      for (let i = 0; i < 12; i++) {
        const q = ring[Math.floor(this.rand() * ring.length)], d = Math.min(400, ...out.map((o) => Math.hypot(o.x - q.x, o.z - q.z)));
        if (d > bd) { bd = d; best = q; }
      }
      out.push({ x: best.x, z: best.z, h: [Math.PI, Math.PI / 2, 0, -Math.PI / 2][best.d] });
    }
    return out;
  }

  private hurt(v: Vehicle, amount: number) {
    if (v.wreck > 0) return;
    v.damage = Math.min(1, v.damage + amount);
    if (v.damage < 1) return;
    v.wreck = DT;
    v.driven = false;
    if (v.ai) { this.traffic.release(v); v.ai = null; }
    this.phys.events.push({ type: 'rottame', vehicle: v.id, x: v.x, z: v.z });
  }

  // ---------------------------------------------------------------- the clock
  step() {
    this.says = []; this.tells = []; this.happened = [];
    if (this.result) return;
    this.tick++;
    if (this.tick === LOCK) this.say('ladro', 'banda', 'Vai vai vai! Caselli ce ne sono cinque: qualcuno sarà pure libero.');
    if (this.tick === RELEASE) this.say('polizia', 'radio', 'A tutte le unità: rapina in Centro. Coupé nera, guida sportiva, pessime intenzioni.');
    this.anchors = this.seats.map((s) => s.v);
    this.traffic.populate(); this.parking.populate(); this.traffic.expire();

    const ph = this.phys, inputs = new Map<Vehicle, Input>();
    for (const s of this.seats) {
      if (s.brain && s.out === 0) s.input = s.brain.think();
      const held = this.tick < (s.role === 'ladro' ? LOCK : RELEASE);
      inputs.set(s.v, held || s.v.wreck > 0 ? { ...NO_INPUT, handbrake: true, horn: s.input.horn } : s.input);
    }
    for (const v of [...this.live]) {
      if (v.wreck > 0) v.wreck += DT;
      ph.stepVehicle(v, inputs.get(v) ?? (v.ai ? this.traffic.drive(v, v.ai, 0, this.traffic.wander) : NO_INPUT));
    }
    const L = this.live, awake = (v: Vehicle) => v.driven || v.vx !== 0 || v.vz !== 0;
    for (let i = 0; i < L.length; i++) for (let k = i + 1; k < L.length; k++) if (Math.abs(L[i].x - L[k].x) < 7 && (awake(L[i]) || awake(L[k]))) ph.collidePair(L[i], L[k]);
    for (const v of L) { ph.collideStatic(v); ph.collideBlocks(v); ph.collideProps(v); }

    if (this.tick % 6 === 0) this.look();
    this.digest(ph.events);
    ph.events = [];
    this.swap(); this.resets(); this.tolls(); this.repairs();
    this.believe();
    this.gossip();
    this.judge();
  }

  // ---------------------------------------------------------------- who sees what
  private look() {
    const linger = T(RULES.linger);
    for (const s of this.seats) {
      if (s.out > 0) { s.sees.clear(); continue; }
      for (const v of this.live) if (v !== s.v && this.canSee(s.v, v)) s.sees.set(v.id, this.tick);
      for (const [id, t] of s.sees) if (this.tick - t > linger || !this.vehicles[id].active) s.sees.delete(id);
      for (const b of this.phys.blocks) {
        const d = Math.hypot(b.x - s.v.x, b.z - s.v.z);
        if (!s.knows.has(b.id) && d < RULES.sight + 10 && (d < 30 || this.phys.sees(s.v.x, s.v.z, b.x, b.z))) s.knows.add(b.id);
      }
    }
  }
  /** Middle, nose or tail: a bumper round the corner is enough. */
  canSee(from: { x: number; z: number }, v: Vehicle): boolean {
    if (Math.hypot(v.x - from.x, v.z - from.z) > RULES.sight) return false;
    const fx = Math.sin(v.h) * v.spec.halfL, fz = Math.cos(v.h) * v.spec.halfL;
    return this.phys.sees(from.x, from.z, v.x, v.z) || this.phys.sees(from.x, from.z, v.x + fx, v.z + fz) || this.phys.sees(from.x, from.z, v.x - fx, v.z - fz);
  }
  seesPoint(s: Seat, x: number, z: number) { return s.out === 0 && Math.hypot(x - s.v.x, z - s.v.z) < RULES.sight && this.phys.sees(s.v.x, s.v.z, x, z); }

  isVisible(s: Seat, id: number) { return s.sees.has(id); }

  // ---------------------------------------------------------------- what the police think they know
  private tell(text: string, x = this.thief.v.x, z = this.thief.v.z) { this.tells.push({ x, z, text }); }
  private recognise(why: string, tell = '') {
    if (this.wanted === this.thief.v.id) return;
    this.wanted = this.thief.v.id; this.theft = null; this.hearsay = '';
    this.say('polizia', 'radio', `${why} È su una ${this.thief.v.spec.name}!`);
    if (tell) this.tell(tell);
    this.say('ladro', 'banda', 'Ci hanno riconosciuti. Bella guida discreta, complimenti.');
  }
  private believe() {
    const me = this.thief.v, seen = this.cops.filter((s) => s.sees.has(me.id));
    if (this.wanted !== me.id) {
      const S = RULES.suspicion, fast = Math.hypot(me.vx, me.vz) > S.speed;
      for (const s of this.cops) {
        s.suspicion = fast && s.sees.has(me.id) && Math.hypot(s.v.x - me.x, s.v.z - me.z) < S.reach ? s.suspicion + DT : Math.max(0, s.suspicion - DT);
        if (s.suspicion > S.time) { s.suspicion = 0; this.recognise('Quello corre troppo per essere onesto.', 'Riconosciuti: correvi troppo'); }
      }
      // the old car, still wearing the wanted poster
      const old = this.wanted >= 0 ? this.vehicles[this.wanted] : null;
      if (old && this.cops.some((s) => s.sees.has(old.id) && Math.hypot(s.v.x - old.x, s.v.z - old.z) < 16)) {
        this.wanted = -1; this.contact = null;
        this.say('polizia', 'radio', "L'auto è vuota. Ha cambiato macchina, e noi umore.");
      }
    }
    const target = this.wanted >= 0 ? this.vehicles[this.wanted] : null;
    const live = !!target && this.tick > RELEASE && (target === me ? seen.length > 0 : this.cops.some((s) => s.sees.has(target.id)));
    if (live) {
      this.lastNews = this.tick;
      if (!this.contact?.live || this.tick - this.contact.tick >= T(RULES.contactEvery)) {
        if (!this.contact?.live && this.tick - (this.contact?.tick ?? -1e9) > T(12)) this.say('polizia', 'radio', 'Contatto visivo!');
        this.contact = { x: target.x, z: target.z, h: Math.atan2(target.vx, target.vz), speed: Math.hypot(target.vx, target.vz), tick: this.tick, live: true };
      }
    } else if (this.contact) {
      this.contact.live = false;
      if (this.tick - this.contact.tick > T(RULES.contactLast)) this.contact = null;
    }
  }
  private report(x: number, z: number, r: number, text: string, jitter: number = RULES.reports.jitter) {
    const a = this.rand() * Math.PI * 2, d = Math.sqrt(this.rand()) * jitter;
    this.pending.push({ at: this.tick + T(RULES.reports.delay), x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, r, text });
  }
  private gossip() {
    const R = RULES.reports, me = this.thief.v;
    if (this.theft && this.tick >= this.theft.at) {
      const t = this.theft; this.theft = null;
      this.report(t.x, t.z, R.radius, `Furto d'auto: hanno preso una ${t.name}.`);
      this.tell(`Furto segnalato: cercano una ${t.name}`, t.x, t.z);
      this.wanted = -1; this.hearsay = t.name;
    }
    if (this.tick > RELEASE && this.tick - this.lastNews > T(RULES.tip.after)) {
      this.lastNews = this.tick;
      this.report(me.x, me.z, RULES.tip.radius, `Un pensionato al balcone: "Uno guida come mio genero, ${this.zone(me.x, me.z)}."`, RULES.tip.radius * 0.6);
      this.tell('Pensionato al balcone');
    }
    this.pending = this.pending.filter((p) => {
      if (this.tick < p.at) return true;
      this.reports.push({ x: p.x, z: p.z, r: p.r, until: this.tick + T(R.last) });
      this.say('polizia', 'radio', p.text);
      this.lastNews = this.tick;
      return false;
    });
    this.reports = this.reports.filter((r) => r.until > this.tick);
    if (this.tick > this.jokeAt && this.tick > RELEASE) {
      this.jokeAt = this.tick + T(28 + this.rand() * 25);
      this.say('ladro', 'banda', BANTER[Math.floor(this.rand() * BANTER.length)]);
    }
  }
  zone(x: number, z: number) { return `zona ${this.city.zoneAt(x, z)?.name ?? 'ignota'}`; }

  private digest(list: SimEvent[]) {
    const me = this.thief.v, R = RULES.reports;
    for (const e of list) {
      this.happened.push(e);
      const mine = 'vehicle' in e && e.vehicle === me.id;
      if (e.type === 'sfondato') {
        const b = this.phys.blocks[e.block];
        if (mine) {
          this.recognise('Ha sfondato il posto di blocco.');
          this.tell('Posto di blocco sfondato', b.x, b.z);
          this.contact = { x: b.x, z: b.z, h: Math.atan2(me.vx, me.vz), speed: Math.hypot(me.vx, me.vz), tick: this.tick, live: false };
          this.lastNews = this.tick;
          this.say('polizia', 'radio', `Posto di blocco sfondato, ${this.zone(b.x, b.z)}!`);
          this.say('ladro', 'banda', 'Quello era un posto di blocco. Era.');
        }
      } else if (e.type === 'botta') {
        const other = e.a === me.id ? e.b : e.b === me.id ? e.a : -1;
        if (other >= 0 && e.power > 0.1 && this.cops.some((s) => s.v.id === other)) this.recognise('Mi è venuto addosso.', 'Riconosciuti: hai urtato una volante');
      }
      if (mine && (e.type === 'oggetto' || (e.type === 'urto' && e.power > 0.35)) && this.tick > RELEASE && this.tick - this.lastReport > T(R.cooldown)
        && this.live.some((v) => v.role === 'traffico' && v.ai && Math.hypot(v.x - me.x, v.z - me.z) < R.witness)) {
        this.lastReport = this.tick;
        this.report(me.x, me.z, R.radius, `${CRASHES[Math.floor(this.rand() * CRASHES.length)]}, ${this.zone(me.x, me.z)}.`);
        this.tell('Un automobilista ha telefonato');
      }
    }
  }

  // ---------------------------------------------------------------- changing cars
  /** The car you could take right now, if you kept the button down. */
  swappable(): Vehicle | null {
    const me = this.thief.v, S = RULES.swap;
    if (this.tick < LOCK || Math.hypot(me.vx, me.vz) > S.speed) return null;
    let best: Vehicle | null = null, bd: number = S.reach;
    for (const v of this.live) {
      if (this.isSeat(v) || v.spec.police || v.wreck > 0 || v.sinking > 0 || Math.hypot(v.vx, v.vz) > S.speed) continue;
      const d = Math.hypot(v.x - me.x, v.z - me.z);
      if (d < bd && this.phys.sees(me.x, me.z, v.x, v.z)) { bd = d; best = v; }
    }
    return best;
  }
  private swap() {
    const s = this.thief, to = s.input.action ? this.swappable() : null;
    s.hold = to ? s.hold + DT : 0;
    if (!to || s.hold < RULES.swap.hold) return;
    const from = s.v, watched = this.cops.some((c) => c.sees.has(from.id) || c.sees.has(to.id));
    s.hold = 0; this.swaps++;
    if (to.ai) this.traffic.release(to);
    if (from.ai) this.traffic.release(from);
    to.ai = null; to.driven = true;
    from.driven = false; from.ai = null; from.throttle = 0;
    s.v = to;
    if (s.bot) this.automate(s);
    s.sees.delete(to.id); s.sees.set(from.id, this.tick);
    if (watched) { this.wanted = to.id; this.theft = null; this.hearsay = ''; this.say('polizia', 'radio', `Ha cambiato auto sotto i nostri occhi: ora è una ${to.spec.name}.`); this.say('ladro', 'banda', 'Ci hanno visti. Il trucco funziona meglio senza pubblico.'); this.tell('Cambio visto dalla polizia'); }
    else { this.theft = { at: this.tick + T(RULES.swap.report), x: to.x, z: to.z, name: to.spec.name }; this.say('ladro', 'banda', `${to.spec.name}. Sedili in finto velluto. Vai piano e siamo invisibili.`); }
  }
  /** Stuck on somebody's flower bed: back on the nearest street, but not as an escape plan. */
  private resets() {
    for (const s of this.seats) {
      const v = s.v;
      if (!s.input.reset || s.out > 0 || v.wreck > 0 || v.sinking > 0 || Math.hypot(v.vx, v.vz) > 2 || this.tick - s.resetAt < T(RULES.resetEvery) || this.tick < LOCK) continue;
      if (s === this.thief && this.cops.some((c) => Math.hypot(c.v.x - v.x, c.v.z - v.z) < 40)) continue;
      s.resetAt = this.tick;
      const at = this.phys.nearestStreet(v.x, v.z, this.live, v.id);
      Object.assign(v, { x: at.x, z: at.z, h: at.h, vx: 0, vz: 0, yaw: 0, spin: 0, drift: 0 });
    }
  }
  /** Patrol cars grow back. Taxpayers don't ask. */
  private repairs() {
    for (const s of this.cops) {
      if (s.out === 0) {
        if (s.v.wreck > 0 || s.v.sinking > 0) { s.out = RULES.respawn; this.say('polizia', 'radio', `${s.name}: volante fuori uso.`); }
        continue;
      }
      s.out = Math.max(0, s.out - DT);
      if (s.out > 0) continue;
      const t = this.contact ?? s.v, me = this.thief.v;
      const ok = this.roads.nodes.filter((n) => { const d = Math.hypot(n.x - t.x, n.z - t.z); return !n.closed && d > 130 && d < 260 && Math.hypot(n.x - me.x, n.z - me.z) > 100 && this.anchors.every((a) => a === s.v || Math.hypot(a.x - n.x, a.z - n.z) > 40); });
      const n = ok[Math.floor(this.rand() * ok.length)] ?? this.roads.nodes.find((q) => !q.closed)!;
      this.activate(s.v, n.x, n.z, [Math.PI, Math.PI / 2, 0, -Math.PI / 2][n.d]);
      s.v.driven = true;
      if (s.bot) this.automate(s);
    }
  }

  // ---------------------------------------------------------------- the tolls
  /** Where a car stands with respect to a gate: metres past it, metres off its axis. */
  static at(e: Exit, x: number, z: number) {
    const dx = x - e.x, dz = z - e.z, s = Math.sin(e.h), c = Math.cos(e.h);
    return { past: dx * s + dz * c, off: Math.abs(-dx * c + dz * s) };
  }
  private tolls() {
    const v = this.thief.v;
    for (const e of this.exits) {
      const { past, off } = Match.at(e, v.x, v.z);
      if (off > e.radius + 5) continue;
      if (e.revealed) {
        if (past > -RULES.exits.lift && past < 0 && !e.block.open) { e.block.open = true; this.say('ladro', 'banda', 'Si alza! Dritto, DRITTO!'); this.say('polizia', 'radio', `${e.name}: la sbarra si sta alzando!`); }
        continue;
      }
      if (e.tried || past < -RULES.exits.trigger || past > 2) continue;
      e.tried = true;
      const n = this.exits.filter((q) => q.tried).length;
      if (this.wanted !== this.thief.v.id) { this.wanted = -1; this.hearsay = v.spec.name; this.theft = null; }
      this.report(v.x, v.z, 40, `${e.name}: dai blindati vedono una ${v.spec.name} che ci ha ripensato.`, 10);
      this.tell('Visto dai blindati');
      if (n === RULES.exits.closedFirst) {
        // nobody may watch the vans go: never the thief, and no cop either as long as there is a choice
        const all = this.exits.filter((q) => !q.tried), far = all.filter((q) => Math.hypot(q.x - v.x, q.z - v.z) > RULES.exits.unseen), quiet = far.filter((q) => !this.cops.some((c) => this.seesPoint(c, q.vans.x, q.vans.z)));
        const left = quiet.length ? quiet : far.length ? far : all;
        // the far ones are likelier: nobody pays to see a chase that ends round the corner
        const w = left.map((q) => Math.hypot(q.x - v.x, q.z - v.z)), sum = w.reduce((a, b) => a + b, 0);
        let r = this.rand() * sum, pick = left[left.length - 1];
        for (let i = 0; i < left.length; i++) if ((r -= w[i]) <= 0) { pick = left[i]; break; }
        pick.revealed = pick.vans.open = true;
        this.say('ladro', 'banda', `Blindati pure qui. Ma mio cugino ha chiamato la centrale facendo il questore: i furgoni di ${pick.name} sono partiti. È l'ultimo casello libero, vai!`);
      } else if (!this.exits.some((q) => q.revealed)) this.say('ladro', 'banda', `${e.name}: furgoni blindati. Ci aspettavano. Quelli non li sposti, proviamone un altro.`);
      else this.say('ladro', 'banda', 'Altri blindati. Ti avevamo detto un altro casello, eh.');
    }
  }

  private judge() {
    const me = this.thief.v, A = RULES.arrest, slow = Math.hypot(me.vx, me.vz) < A.speed && this.tick > RELEASE;
    const grip = slow && this.wanted === me.id ? this.cops.filter((s) => s.out === 0 && Math.hypot(s.v.x - me.x, s.v.z - me.z) < A.reach) : [];
    this.arrest = clamp(this.arrest + (grip.length ? DT / A.time : (-DT * A.decay) / A.time), 0, 1);
    if (this.arrest >= 1 - 1e-6) return this.end('polizia', 'arresto', grip[0]?.id ?? -1);
    if (me.wreck > 0) return this.end('polizia', 'rottame');
    if (me.sinking > 0.6) return this.end('polizia', 'lago');
    for (const e of this.exits) if (e.revealed && e.block.open) { const p = Match.at(e, me.x, me.z); if (p.past > 4 && p.off < e.radius + 4) return this.end('ladro', 'fuga', this.thief.id); }
    if (this.tick >= LIMIT) this.end('polizia', 'tempo');
  }
  private end(winner: Role, how: How, by = -1) {
    this.result = { winner, how, by, seconds: Math.round(this.seconds), tried: this.exits.filter((e) => e.tried).length, swaps: this.swaps };
  }

  /** Coarse ears: eight directions, three volumes. Good for the nerves, useless as a radar. */
  sirens(): [number, number][] {
    const me = this.thief.v, out: number[] = Array(8).fill(0);
    if (this.tick > RELEASE) for (const s of this.cops) {
      const dx = s.v.x - me.x, dz = s.v.z - me.z, d = Math.hypot(dx, dz);
      if (s.out > 0 || d > RULES.sirens) continue;
      const i = (Math.round((Math.atan2(dx, dz) / (Math.PI * 2)) * 8) + 8) % 8;
      out[i] = Math.max(out[i], d < 40 ? 3 : d < 80 ? 2 : 1);
    }
    return out.flatMap((l, i): [number, number][] => (l ? [[i, l]] : []));
  }
  say(to: Say['to'], kind: Say['kind'], text: string) { this.says.push({ to, kind, text }); }
  blocksFor(s: Seat): Block[] { return this.phys.blocks.filter((b) => s.knows.has(b.id)); }
}

const CRASHES = ['Segnalato un botto', 'Danni al patrimonio comunale', 'Arredo urbano in volo', 'Una signora riferisce "un gran casino"', 'Specchietti a terra'];
const BANTER = [
  'Hai la patente, vero? Dimmi che hai la patente.', 'Frena prima della curva, non durante.', "Se ci fermano, io ero qui per l'autostop.", 'Il sacco dei soldi mi sta schiacciando il fegato.',
  'Mia madre lo diceva: fai il notaio.', 'Hai messo la freccia? Durante una fuga?', 'Se vomito, vomito sul sedile tuo.', "L'ultima volta che siamo passati di qui non c'erano i lavori.",
  'Ma quanto beve questa macchina?', 'Gira a destra. No, l\'altra destra.', 'Io alle strisce avrei rallentato.', 'Chi ha portato il cane?', "Secondo me l'allarme si sente ancora.",
  'Dopo questa smetto. Lo dico ogni volta.', 'Il navigatore dice di fare inversione, se possibile.', 'Quanto manca? E adesso?',
];
