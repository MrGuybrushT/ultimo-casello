import { DT } from './constants';
import type { Match, Seat } from './match';
import { Match as Rules } from './match';
import { NO_INPUT, type Input } from './phys';
import type { LaneNode, Link } from './roads';
import { RULES } from './rules';

/** Follows lanes downhill along a distance field. Shared by both sides of the law. */
class Navigator {
  private field: Int32Array | null = null;
  private goal = -1;
  private asked = -1e9;
  constructor(protected m: Match, protected s: Seat) {}
  /** Head for a point: the field is worked out again only when the point has moved enough to matter. */
  go(x: number, z: number, speed: number): Input {
    const m = this.m, n = m.roads.nearest(x, z, null, 120);
    if (n && n.id !== this.goal && m.tick - this.asked > 30) { this.goal = n.id; this.asked = m.tick; this.field = m.roads.distances(n.id); }
    return m.driver.drive(this.s.v, this.s.v.ai!, speed, this.downhill);
  }
  left(n: number) { return this.field?.[n] ?? -1; }
  /** Extra steps you'd walk to avoid going this way. */
  protected dread(_: Link) { return 0; }
  private downhill = (n: LaneNode): Link => {
    let best: Link | null = null, bd = Infinity;
    if (this.field) for (const l of n.next) { const d = this.field[l.to]; if (d < 0) continue; const c = d + this.dread(l); if (c < bd) { bd = c; best = l; } }
    return best ?? this.m.driver.wander(n);
  };
}

/** Knows what a person in that chair would know: what's in view, what the radio says, where the tolls are. Nothing else. */
export class CopBrain extends Navigator {
  private direct = false;
  private beat: { x: number; z: number; until: number } | null = null;
  private inspected = false;
  think(): Input {
    const m = this.m, v = this.s.v, d = v.ai;
    if (!d) return NO_INPUT;
    const speed = Math.hypot(v.vx, v.vz), order = m.cops.indexOf(this.s);
    const target = m.wanted >= 0 && this.s.sees.has(m.wanted) ? m.vehicles[m.wanted] : null;
    if (target) {
      const dist = Math.hypot(target.x - v.x, target.z - v.z), theirs = Math.hypot(target.vx, target.vz);
      if ((m.tick + v.id) % 6 === 0) {
        const was = this.direct;
        this.direct = dist < 65 && m.phys.sees(v.x, v.z, target.x, target.z, true);
        if (was && !this.direct) m.driver.reroute(v, d);
      }
      if (this.direct) {
        this.beat = null; d.blocked = 0;
        if (theirs < 2) {
          if (dist < 4.6 + speed * 0.3) return { ...NO_INPUT, brake: speed > 0.8 ? 1 : 0, handbrake: speed <= 3 };
          return m.driver.steerTo(v, d, target.x, target.z, Math.min(24, 5 + dist * 0.7), speed);
        }
        // alongside, then in: lead the target a little so the bumper finds the rear wheel
        const lead = Math.min(0.7, dist / 40);
        return m.driver.steerTo(v, d, target.x + target.vx * lead, target.z + target.vz * lead, Math.min(v.spec.maxSpeed, theirs + 4 + dist * 0.3), speed);
      }
    } else if (this.direct) { this.direct = false; m.driver.reroute(v, d); }

    const c = m.contact;
    if (c) {
      const age = (m.tick - c.tick) / 60, reach = Math.min(c.speed * (age + 1), 90);
      const px = c.x + Math.sin(c.h) * reach, pz = c.z + Math.cos(c.h) * reach;
      // two on his tail, the others where he seems to be going
      if (order >= 2) {
        const gate = this.guess(c.x, c.z, c.h);
        if (gate) return this.go((px + gate.x) / 2, (pz + gate.z) / 2, RULES.bots.chase);
      }
      if (Math.hypot(px - v.x, pz - v.z) > 22) return this.go(px, pz, RULES.bots.chase);
      return m.driver.drive(v, d, RULES.bots.search, m.driver.wander);
    }
    const r = m.reports.at(-1);
    if (r) {
      if (Math.hypot(r.x - v.x, r.z - v.z) > r.r * 0.7) return this.go(r.x, r.z, RULES.bots.search);
      return m.driver.drive(v, d, RULES.bots.patrol, m.driver.wander);
    }
    return this.patrol(order);
  }
  /** The toll most in line with where he was heading. The police know which ones have already said no. */
  private guess(x: number, z: number, h: number) {
    let best = null, bs = -Infinity;
    for (const e of this.m.exits) {
      if (e.tried) continue;
      const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz) || 1, score = (dx * Math.sin(h) + dz * Math.cos(h)) / d - d / 600;
      if (score > bs) { bs = score; best = e; }
    }
    return best;
  }
  /** Between tolls and the middle of town, never standing guard for long: that would be effective, and dull. */
  private patrol(order: number): Input {
    const m = this.m, v = this.s.v;
    if (!this.beat || m.tick > this.beat.until || Math.hypot(this.beat.x - v.x, this.beat.z - v.z) < 40) {
      const open = m.exits.filter((e) => !e.tried), e = open[Math.floor(m.rand() * open.length)], n = m.roads.nodes[Math.floor(m.rand() * m.roads.nodes.length)];
      const at = m.rand() < 0.45 && e ? { x: e.x - Math.sin(e.h) * 60, z: e.z - Math.cos(e.h) * 60 } : { x: n.x, z: n.z };
      // first round for the first car: the scene of the crime, in case the driver is still there looking for his keys
      if (!this.inspected && order === 0) { const b = m.city.place('banca'); at.x = b.x; at.z = b.z; }
      this.inspected = true;
      this.beat = { ...at, until: m.tick + 60 * (35 + order * 5) };
    }
    return this.go(this.beat.x, this.beat.z, RULES.bots.patrol);
  }
}

/** Stands in for a human in the tests, and for a friend when you'd rather be the police. Knows the streets, not the open toll. */
export class ThiefBrain extends Navigator {
  private aim: string | null = null;
  private slow = 0;
  private waited = 0;
  private shopAfter = 60 * 25;
  /** A parked car just ahead, on this side of the street. */
  private bargain() {
    const v = this.s.v, fx = Math.sin(v.h), fz = Math.cos(v.h);
    return [...this.s.sees.keys()].map((id) => this.m.vehicles[id]).find((o) => {
      if (o.role !== 'sosta' || o.driven || o.wreck > 0) return false;
      const dx = o.x - v.x, dz = o.z - v.z, f = dx * fx + dz * fz;
      return f > -2.5 && f < 26 && Math.abs(-dx * fz + dz * fx) < 4.2;
    });
  }
  protected dread(l: Link) {
    const n = this.m.roads.nodes[l.to], v = this.s.v;
    let c = 0;
    for (const id of this.s.sees.keys()) {
      const o = this.m.vehicles[id];
      if (this.m.wanted === v.id && o.spec.police && Math.hypot(o.x - n.x, o.z - n.z) < Math.hypot(o.x - v.x, o.z - v.z) - 2) c += 14;
    }
    return c;
  }
  think(): Input {
    const m = this.m, v = this.s.v, d = v.ai;
    if (!d) return NO_INPUT;
    const last = m.exits.find((e) => e.revealed), speed = Math.hypot(v.vx, v.vz);
    let e = last ?? m.exits.find((q) => q.id === this.aim && !q.tried);
    if (!e) {
      const cost = (q: (typeof m.exits)[number]) => Math.hypot(q.x - v.x, q.z - v.z) * (0.7 + m.rand() * 0.6);
      e = m.exits.filter((q) => !q.tried).map((q) => [cost(q), q] as const).sort((a, b) => a[0] - b[0])[0][1];
      this.aim = e.id;
    }
    // stuck for good: do what a person would and press R
    this.slow = speed < 1 ? this.slow + DT : 0;
    const reset = this.slow > 6;
    const { past, off } = Rules.at(e, v.x, v.z);
    if (past > -70 && off < e.radius + 8 && (last ? true : past < -12) && m.phys.sees(v.x, v.z, e.x - Math.sin(e.h) * 12, e.z - Math.cos(e.h) * 12, true)) {
      const goal = last ? 14 : -14;
      return { ...m.driver.steerTo(v, d, e.x + Math.sin(e.h) * goal, e.z + Math.cos(e.h) * goal, last ? 30 : 16, speed), reset };
    }
    // The gang tells him over the shoulder whether the police know this car: a person hears the same line.
    const hidden = m.wanted !== v.id;
    const sirens = m.sirens().some(([, l]) => l > 1);
    if (!hidden && !sirens && m.tick > this.shopAfter) {
      const car = this.bargain();
      if (car) {
        const dist = Math.hypot(car.x - v.x, car.z - v.z);
        if (speed < 1.5 && m.swappable()) { this.waited += DT; if (this.waited > 4) { this.shopAfter = m.tick + 60 * 20; this.waited = 0; } return { ...NO_INPUT, handbrake: true, action: true }; }
        if (dist < 4 + (speed * speed) / 55) return { ...NO_INPUT, brake: 1, handbrake: speed < 2 };
      }
      if (speed < 0.5 && this.slow > 2) this.shopAfter = m.tick + 60 * 20;
    } else this.waited = 0;
    d.bold = !hidden;
    if (hidden) return { ...this.go(e.x - Math.sin(e.h) * 30, e.z - Math.cos(e.h) * 30, 15.5), reset };
    const chased = [...this.s.sees.keys()].some((id) => m.vehicles[id].spec.police);
    return { ...this.go(e.x - Math.sin(e.h) * 30, e.z - Math.cos(e.h) * 30, chased ? 36 : 27), reset };
  }
}
