import { randomInt } from 'node:crypto';
import { TICK_HZ } from '../shared/constants';
import type { Match, Seat } from '../shared/match';
import { LIMIT, LOCK, RELEASE } from '../shared/match';
import type { SimEvent, Vehicle } from '../shared/phys';
import { FLAG, HUD_EVERY, ME_KEYS, type Hud, type Snapshot, type WireBlock, type WireCar, type WireEvent, type WireNew } from '../shared/protocol';
import { RULES } from '../shared/rules';
import { VEHICLE_IDS } from '../shared/vehicles';

const T_AGE = (ticks: number) => ticks / TICK_HZ;
const r2 = (n: number) => Math.round(n * 100) / 100, r3 = (n: number) => Math.round(n * 1000) / 1000, r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * What one pair of eyes is told. The only place where the state of the match turns into bytes for somebody:
 * if the thief's position leaks, it leaks from this file. Cars get a throwaway number each time they come into view.
 */
export class View {
  private alias = new Map<number, number>();
  private used = new Set<number>();
  private last = new Map<number, string>();
  private serial = '';
  private props = new Set<number>();
  private blocks = new Map<number, boolean>();
  private events: WireEvent[] = [];
  private says: [string, string][] = [];
  private tells: [number, number, string][] = [];
  constructor(private m: Match, readonly seat: Seat) {}

  private name(id: number): number {
    let a = randomInt(1, 1 << 20);
    while (this.used.has(a)) a = randomInt(1, 1 << 20);
    this.used.add(a);
    this.alias.set(id, a);
    return a;
  }

  /** Every tick: pick the news this seat could witness. */
  watch() {
    const m = this.m, s = this.seat;
    for (const y of m.says) if (y.to === 'tutti' || y.to === s.role) this.says.push([y.kind, y.text]);
    if (s.role === 'ladro') for (const t of m.tells) this.tells.push([r2(t.x), r2(t.z), t.text]);
    for (const e of m.happened) this.witness(e);
    if (m.tick % 12 === 0 && s.out === 0) for (const i of m.phys.broken) {
      if (this.props.has(i)) continue;
      const p = m.city.props[i];
      if (Math.hypot(p.x - s.v.x, p.z - s.v.z) < 14 || m.seesPoint(s, p.x, p.z)) { this.props.add(i); this.events.push(['oggetto', i, 0, 0]); }
    }
  }
  private witness(e: SimEvent) {
    const m = this.m, s = this.seat, mine = 'vehicle' in e && e.vehicle === s.v.id;
    const who = 'vehicle' in e ? (mine ? 0 : m.isVisible(s, e.vehicle) ? this.alias.get(e.vehicle) ?? -1 : -1) : -1;
    if (e.type === 'sfondato' || e.type === 'botta') return;
    if (e.type === 'danno') { if (who >= 0) this.events.push(['danno', who, r2(e.r), r2(e.f), r2(e.dr), r2(e.df), r2(e.power)]); return; }
    if (!mine && !m.seesPoint(s, e.x, e.z)) return;
    if (e.type === 'urto') this.events.push(['urto', r2(e.x), r2(e.z), r2(e.power)]);
    else if (e.type === 'oggetto') { this.props.add(e.prop); this.events.push(['oggetto', e.prop, r2(e.vx), r2(e.vz)]); }
    else if (e.type === 'rottame') this.events.push(['rottame', Math.max(who, -1), r2(e.x), r2(e.z)]);
    else if (e.type === 'tuffo') this.events.push(['tuffo', r2(e.x), r2(e.z)]);
    else if (e.type === 'clacson') this.events.push(['clacson', r2(e.x), r2(e.z), r2(e.long)]);
  }

  private flags(v: Vehicle): number {
    const m = this.m, driver = v.spec.police ? m.seats.find((q) => q.v === v) : undefined;
    let f = 0;
    if (v.braking) f |= FLAG.brake;
    if (v.wreck > 0) f |= FLAG.wreck;
    if (v.sinking > 0) f |= FLAG.sink;
    if (v.drift > 0) f |= FLAG.slide;
    if (driver && m.tick > RELEASE && v.wreck === 0) f |= FLAG.siren;
    // A horn is heard by whoever sees the car; anonymous traffic honks through events.
    if (m.seats.some((q) => q.v === v && q.input.horn)) f |= FLAG.horn;
    if (this.seat.role === 'polizia' && v.id === m.wanted) f |= FLAG.wanted;
    return f;
  }

  snapshot(ack: number): Snapshot {
    const m = this.m, s = this.seat, v = s.v, out: Snapshot = { t: 's', k: m.tick, a: ack, me: ME_KEYS.map((k) => r5(v[k])) };
    const serial = `${v.id}/${v.generation}`;
    if (serial !== this.serial) { this.serial = serial; out.car = [VEHICLE_IDS.indexOf(v.spec.id), v.color, v.generation * 1000 + v.id]; }

    const add: WireNew[] = [], d: WireCar[] = [], rm: number[] = [];
    for (const [id, a] of this.alias) if (id === v.id || !s.sees.has(id)) { rm.push(a); this.alias.delete(id); this.last.delete(id); this.used.delete(a); }
    for (const id of s.sees.keys()) {
      const o = m.vehicles[id];
      if (o === v || !o.active) continue;
      let a = this.alias.get(id);
      if (a === undefined) { a = this.name(id); add.push([a, VEHICLE_IDS.indexOf(o.spec.id), o.color, r2(o.damage)]); }
      const car: WireCar = [a, r2(o.x), r2(o.z), r3(o.h), r2(o.vx), r2(o.vz), r2(o.steer), this.flags(o)], sig = car.join();
      if (this.last.get(id) !== sig) { this.last.set(id, sig); d.push(car); }
    }
    if (add.length) out.add = add;
    if (d.length) out.d = d;
    if (rm.length) out.rm = rm;

    const blk: WireBlock[] = [], op: number[] = [];
    for (const b of m.blocksFor(s)) {
      // the patrol cars were not told that the vans left: they find out by driving there
      const was = this.blocks.get(b.id), open = b.open && (was || b.kind !== 'furgoni' || s.role === 'ladro' || m.seesPoint(s, b.x, b.z));
      if (was === open) continue;
      if (was === undefined) blk.push({ id: b.id, kind: b.kind, x: b.x, z: b.z, h: r5(b.h), half: b.half, open, rects: b.rects.map((q) => [r3(q.x), r3(q.z), r5(q.h), q.w, r3(q.l)]) });
      else op.push(b.id);
      this.blocks.set(b.id, open);
    }
    if (blk.length) out.blk = blk;
    if (op.length) out.op = op;
    if (this.events.length) { out.ev = this.events; this.events = []; }
    if (this.says.length) { out.say = this.says; this.says = []; }
    if (this.tells.length) { out.tell = this.tells; this.tells = []; }
    if (m.tick % HUD_EVERY === 0) out.hud = this.hud();
    return out;
  }

  private hud(): Hud {
    const m = this.m, s = this.seat, cop = s.role === 'polizia';
    const h: Hud = {
      left: Math.max(0, Math.ceil(T_AGE(LIMIT - m.tick))), lock: Math.max(0, r2(T_AGE((cop ? RELEASE : LOCK) - m.tick))), arrest: r2(m.arrest),
      exits: m.exits.map((e) => ({ id: e.id, tried: e.tried, open: e.revealed && (!cop || e.block.open) })),
      reports: m.reports.map((r) => [r2(r.x), r2(r.z), r.r, r2(T_AGE(r.until - m.tick) / RULES.reports.last)]),
    };
    if (cop) {
      const c = m.contact;
      h.contact = c && { x: r2(c.x), z: r2(c.z), h: r2(c.h), age: r2(T_AGE(m.tick - c.tick)), live: c.live };
      h.mates = m.cops.map((q) => ({ name: q.name, x: r2(q.v.x), z: r2(q.v.z), h: r2(q.v.h), out: q.out > 0, me: q === s }));
      h.hearsay = m.hearsay; h.known = m.wanted >= 0; h.out = Math.ceil(s.out);
    } else {
      h.sirens = m.sirens(); h.hold = r2(s.hold / RULES.swap.hold); h.swap = m.swappable()?.spec.name ?? '';
      h.heat = m.wanted !== s.v.id ? 0 : m.contact?.live ? 2 : 1;
      h.model = m.wanted < 0 && m.hearsay === s.v.spec.name;
    }
    return h;
  }
}
