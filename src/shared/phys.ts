import { GROUND, PROP, type City } from './citymap';
import { DT } from './constants';
import { boxRect, carRect, circleVsRect, clamp, contact, inertia, rectA, rectB, rectVsRect, wrapAngle, type Rect } from './geom';
import type { Driver } from './traffic';
import type { VehicleSpec } from './vehicles';

/**
 * Cars and what they run into. Pure and deterministic: no DOM, no clock, no Math.random.
 * The server runs it for everybody, each browser runs it for its own car only.
 * Heading h: forward = (sin h, cos h), right = (-cos h, sin h). Positive spin turns left.
 */
export interface Input {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1, + = right
  handbrake: boolean;
  action: boolean; // held: take the car next to yours
  horn: boolean;
  reset: boolean;
}
export const NO_INPUT: Input = { throttle: 0, brake: 0, steer: 0, handbrake: false, action: false, horn: false, reset: false };

export interface Vehicle {
  id: number;
  spec: VehicleSpec;
  color: string;
  x: number; z: number; h: number;
  vx: number; vz: number;
  yaw: number; // from steering
  spin: number; // from collisions, decays
  steer: number;
  throttle: number;
  braking: boolean;
  drift: number; // seconds spent sliding, 0 = gripping
  slip: number; // rad
  driven: boolean;
  /** Whoever is driving when it isn't a seat at the table. */
  ai: Driver | null;
  role: 'traffico' | 'sosta' | 'posto';
  active: boolean;
  handbrake: boolean;
  sinking: number; // seconds since it hit the water, 0 = dry
  hit: number; // impact intensity 0..1, decays (for effects)
  damage: number; // 0 = showroom, 1 = scrap
  wreck: number; // seconds since it died, 0 = still a car
  generation: number; // bumped every time it is made new again, so the renderer knows to un-dent it
}

export const newVehicle = (id: number, spec: VehicleSpec, color: string, role: Vehicle['role']): Vehicle => ({
  id, spec, color, role, x: 0, z: 0, h: 0, vx: 0, vz: 0, yaw: 0, spin: 0, steer: 0, throttle: 0, braking: false, drift: 0, slip: 0,
  driven: false, ai: null, active: false, handbrake: false, sinking: 0, hit: 0, damage: 0, wreck: 0, generation: 0,
});

/** Something closing a street: roadworks, somebody's accident, a police bar, the gate of a toll, the armoured vans in front of it. */
export type BlockKind = 'lavori' | 'incidente' | 'posto' | 'casello' | 'furgoni';
export interface Block {
  id: number;
  kind: BlockKind;
  /** What a car hits. One slab, or two when an accident leaves a gap. */
  rects: Rect[];
  /** Centre, direction of the street, and half the width it closes: for whoever draws it. */
  x: number; z: number; h: number; half: number;
  /** Broken through, lifted, or driven away. */
  open: boolean;
}
export const BREAK_BLOCK = 7; // m/s into a police bar before it gives

export type SimEvent =
  | { type: 'urto'; x: number; z: number; power: number; vehicle: number }
  | { type: 'oggetto'; x: number; z: number; prop: number; vx: number; vz: number; vehicle: number }
  /** Bodywork damage in vehicle axes: contact point (right, forward), push direction, strength. */
  | { type: 'danno'; vehicle: number; r: number; f: number; dr: number; df: number; power: number }
  | { type: 'sfondato'; block: number; x: number; z: number; vehicle: number }
  | { type: 'botta'; a: number; b: number; power: number; x: number; z: number }
  | { type: 'rottame'; vehicle: number; x: number; z: number }
  | { type: 'tuffo'; vehicle: number; x: number; z: number }
  | { type: 'clacson'; x: number; z: number; long: number };

const HANDBRAKE_GRIP = 0.9, MAX_SLIP = 0.62, MAX_SLIP_HANDBRAKE = 0.9, STEER_SPEED = 9, STEER_RETURN = 13;

export class Phys {
  events: SimEvent[] = [];
  blocks: Block[] = [];
  /** Street furniture that no longer stands. Where it flew is a matter for the browsers. */
  readonly broken = new Set<number>();
  private propGrid = new Map<number, number[]>();
  /** Set by whoever keeps the books on damage. */
  hurt: (v: Vehicle, amount: number) => void = (v, amount) => { v.damage = Math.min(1, v.damage + amount); };
  /** Police cars go through police bars: the bar is theirs. */
  passes = (v: Vehicle, b: Block) => b.kind === 'posto' && !!v.spec.police;

  constructor(readonly city: City) {
    const { cell, width } = city.file;
    city.props.forEach((p, i) => {
      const c = Math.floor(p.z / cell) * width + Math.floor(p.x / cell), l = this.propGrid.get(c);
      if (l) l.push(i); else this.propGrid.set(c, [i]);
    });
  }

  /** Line of sight. `drive`: also refuse anything a car couldn't cross. */
  sees(x0: number, z0: number, x1: number, z1: number, drive = false): boolean {
    const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / (drive ? 1.2 : 2))), { cell, width } = this.city.file;
    for (let i = 1; i < n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n, c = this.city.codeAt(x, z);
      if (c === 'f' || c === 'x' || (drive && c === '~')) return false;
      for (const b of this.city.boxGrid[Math.floor(z / cell) * width + Math.floor(x / cell)]) if ((drive || 'height' in b) && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return false;
    }
    if (drive) for (const b of this.blocks) {
      if (b.open || b.kind === 'posto' || Math.hypot(b.x - x0, b.z - z0) > d + 12) continue;
      for (let i = 1; i < n; i++) if (b.rects.some((r) => circleVsRect(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, 1, r))) return false;
    }
    return true;
  }

  isFree(x: number, z: number, r: number, live: Vehicle[] = [], ignore = -1): boolean {
    if (!GROUND[this.city.codeAt(x, z)].drivable) return false;
    let ok = true;
    this.forCells(x, z, r, (c) => {
      for (const b of this.city.boxGrid[c]) if (circleVsRect(x, z, r, boxRect(b, rectB))) ok = false;
      for (const t of this.city.treeGrid[c]) if (Math.hypot(t.x - x, t.z - z) < t.r + r) ok = false;
    });
    for (const b of this.blocks) if (!b.open && b.rects.some((q) => circleVsRect(x, z, r, q))) ok = false;
    for (const v of live) if (v.id !== ignore && circleVsRect(x, z, r, carRect(v, rectB))) ok = false;
    return ok;
  }

  /** Centre of the closest street cell with room for a car. */
  nearestStreet(x: number, z: number, live: Vehicle[] = [], ignore = -1): { x: number; z: number; h: number } {
    const { cell, width, height } = this.city.file, cx = Math.floor(x / cell), cy = Math.floor(z / cell);
    let best = { x, z, h: 0 }, bd = Infinity;
    for (let r = 0; r < Math.max(width, height) && (r - 1) * cell < bd; r++) for (let j = cy - r; j <= cy + r; j++) for (let i = cx - r; i <= cx + r; i++) {
      if (Math.max(Math.abs(j - cy), Math.abs(i - cx)) !== r || this.city.code(i, j) !== '#') continue;
      const px = (i + 0.5) * cell, pz = (j + 0.5) * cell, d = Math.hypot(px - x, pz - z);
      if (d >= bd || !this.isFree(px, pz, 2.6, live, ignore)) continue;
      bd = d;
      best = { x: px, z: pz, h: this.city.code(i - 1, j) === '#' && this.city.code(i + 1, j) === '#' ? Math.PI / 2 : 0 };
    }
    return best;
  }

  stepVehicle(v: Vehicle, inp: Input) {
    v.hit *= Math.exp(-6 * DT);
    if (v.sinking > 0) {
      v.sinking += DT;
      v.vx *= Math.exp(-3 * DT); v.vz *= Math.exp(-3 * DT);
      v.x += v.vx * DT; v.z += v.vz * DT;
      return;
    }
    const s = v.spec;
    const ground = GROUND[this.city.codeAt(v.x, v.z)];
    const fx = Math.sin(v.h), fz = Math.cos(v.h);
    const rx = -fz, rz = fx;
    let vF = v.vx * fx + v.vz * fz;
    let vL = v.vx * rx + v.vz * rz;
    const speed = Math.hypot(vF, vL);

    if (!v.driven) {
      // Parked: tyres resist, but a van can still shove it down the street.
      const k = speed > 0 ? Math.max(0, speed - 7 * DT) / speed : 0;
      vF *= k * Math.exp(-0.6 * DT); vL *= k * Math.exp(-2.5 * DT);
      v.throttle = 0; v.braking = v.handbrake = false; v.drift = 0; v.slip = 0;
      v.steer += clamp(-v.steer, -STEER_RETURN * DT, STEER_RETURN * DT);
      v.yaw *= Math.exp(-10 * DT);
      this.integrate(v, fx, fz, rx, rz, vF, vL);
      return;
    }

    // A battered engine gives up some power, never all of it: limping home is part of the fun.
    const maxSpeed = s.maxSpeed * (1 - 0.2 * v.damage);
    const { throttle, brake, handbrake } = inp;
    v.handbrake = handbrake;
    const steerIn = clamp(inp.steer, -1, 1);
    const rate = Math.abs(steerIn) < 0.05 || Math.sign(steerIn) !== Math.sign(v.steer) ? STEER_RETURN : STEER_SPEED;
    v.steer += clamp(steerIn - v.steer, -rate * DT, rate * DT);
    v.throttle = throttle;
    v.braking = brake > 0 && vF > 0.5;

    // longitudinal
    if (throttle > 0) {
      if (vF < -0.5) vF += s.brake * throttle * DT;
      else vF += s.engine * (1 - 0.25 * v.damage) * throttle * Math.max(0, 1 - vF / maxSpeed) * (v.drift > 0 ? 0.85 : 1) * (0.55 + 0.45 * ground.grip) * DT;
    }
    if (brake > 0) {
      if (vF > 0.5) vF = Math.max(0, vF - s.brake * brake * ground.grip * DT);
      else if (vF > -s.reverseMax) vF -= 9 * brake * DT;
    }
    if (handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 7 * DT);
    vF -= vF * ((throttle > 0 ? 0.015 : 0.1) + ground.drag) * DT;
    if (throttle === 0 && brake === 0) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 1.6 * DT);

    // Drift: easy in (handbrake, or lift/brake at full lock while quick), easy out.
    const slip = Math.atan2(vL, Math.max(Math.abs(vF), 1));
    const hardLock = Math.abs(v.steer) > 0.75;
    if (v.drift === 0) {
      if ((handbrake && vF > 6 && Math.abs(v.steer) > 0.15) || (hardLock && speed > maxSpeed * 0.55 && (brake > 0 || throttle < 0.2))) {
        v.drift = DT;
        vL -= Math.sign(v.steer || 1) * Math.min(speed * 0.12, 3);
      }
    } else {
      v.drift += DT;
      if ((Math.abs(slip) < 0.07 && v.drift > 0.35) || vF < 4 || (!hardLock && Math.abs(slip) < 0.12 && !handbrake)) v.drift = 0;
    }

    if (v.drift > 0) {
      // Keep the speed, let travel direction chase the nose, cap the angle: a slide never becomes a spin.
      let sp = Math.hypot(vF, vL);
      let rel = Math.atan2(vL, Math.max(vF, 0.1));
      const counter = v.steer * vL > 0;
      const follow = (handbrake ? 1.2 : counter ? 8 : s.driftFollow);
      const cap = handbrake ? MAX_SLIP_HANDBRAKE : MAX_SLIP;
      rel = clamp(rel * Math.exp(-follow * DT), -cap, cap);
      sp *= 1 - 0.16 * DT;
      vF = sp * Math.cos(rel); vL = sp * Math.sin(rel);
    } else {
      vL *= Math.exp(-(handbrake ? HANDBRAKE_GRIP : s.gripNormal * ground.grip) * DT);
    }
    v.slip = Math.atan2(vL, Math.max(Math.abs(vF), 1));

    // yaw: arcade steering, limited by how much sideways acceleration the tyres can give
    const lock = v.drift > 0 ? 1 : 1 / (1 + Math.max(0, speed - 14) / 60);
    let want = -v.steer * lock * s.turnRate * clamp(Math.abs(vF) / 7, 0, 1) * (vF >= 0 ? 1 : -1);
    if (v.drift > 0) want *= 1.2;
    const lat = (v.drift > 0 ? s.latAccelDrift : s.latAccelGrip) * ground.grip;
    const cap = lat / Math.max(speed, 1);
    want = clamp(want, -cap, cap);
    v.yaw += (want - v.yaw) * Math.min(1, 18 * DT);

    this.integrate(v, fx, fz, rx, rz, vF, vL);
  }

  private integrate(v: Vehicle, fx: number, fz: number, rx: number, rz: number, vF: number, vL: number) {
    v.vx = fx * vF + rx * vL;
    v.vz = fz * vF + rz * vL;
    if (Math.hypot(v.vx, v.vz) < 0.02) { v.vx = 0; v.vz = 0; }
    v.spin *= Math.exp(-4.5 * DT);
    if (Math.abs(v.spin) < 0.005) v.spin = 0;
    v.h = wrapAngle(v.h + (v.yaw + v.spin) * DT);
    v.x += v.vx * DT;
    v.z += v.vz * DT;
    if (this.city.codeAt(v.x, v.z) === '~') {
      v.sinking = DT;
      this.events.push({ type: 'tuffo', vehicle: v.id, x: v.x, z: v.z });
    }
  }

  /** Push out and bounce off something immovable, using the current `contact` (normal towards the car). */
  private bounce(v: Vehicle, restitution: number) {
    const { nx, nz, depth, px, pz } = contact;
    v.x += nx * depth; v.z += nz * depth;
    const rX = px - v.x, rZ = pz - v.z;
    const w = v.yaw + v.spin;
    const vn = (v.vx + w * rZ) * nx + (v.vz - w * rX) * nz;
    if (vn >= 0) return;
    const cross = rZ * nx - rX * nz;
    const m = v.spec.mass, I = inertia(v.spec);
    const j = (-(1 + restitution) * vn) / (1 / m + (cross * cross) / I);
    v.vx += (j * nx) / m; v.vz += (j * nz) / m;
    v.spin = clamp(v.spin + (j * cross) / I, -4, 4);
    const scrape = Math.exp(-Math.abs(vn) * 0.02);
    v.vx *= scrape; v.vz *= scrape;
    this.registerHit(v, -vn, px, pz, nx, nz);
  }

  /** (nx, nz) is the direction the impact pushes the bodywork. `silent`: the other car already made the noise. */
  private registerHit(v: Vehicle, dv: number, x: number, z: number, nx: number, nz: number, silent = false) {
    const power = clamp(dv / 16, 0, 1);
    if (power > 0.09 && power > v.hit + 0.05) {
      if (!silent) this.events.push({ type: 'urto', x, z, power, vehicle: v.id });
      if (power > 0.15) {
        const fx = Math.sin(v.h), fz = Math.cos(v.h), dx = x - v.x, dz = z - v.z;
        this.events.push({ type: 'danno', vehicle: v.id, r: -dx * fz + dz * fx, f: dx * fx + dz * fz, dr: -nx * fz + nz * fx, df: nx * fx + nz * fz, power });
        this.hurt(v, 0.27 * (power - 0.15) ** 1.2 * Math.sqrt(1000 / v.spec.mass));
      }
    }
    v.hit = Math.max(v.hit, power);
    if (power > 0.35) v.drift = 0;
    if (v.ai && power > 0.2) v.ai.pause = v.spec.police ? 0.15 : Math.max(v.ai.pause, 0.4 + power * 1.5);
  }

  private forCells(x: number, z: number, r: number, fn: (cell: number) => void) {
    const { cell, width, height } = this.city.file;
    const x0 = Math.max(0, Math.floor((x - r) / cell)), x1 = Math.min(width - 1, Math.floor((x + r) / cell));
    const z0 = Math.max(0, Math.floor((z - r) / cell)), z1 = Math.min(height - 1, Math.floor((z + r) / cell));
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) fn(cz * width + cx);
  }

  collideStatic(v: Vehicle) {
    if (v.sinking > 0 || (!v.driven && v.vx === 0 && v.vz === 0 && v.spin === 0)) return;
    this.forCells(v.x, v.z, v.spec.halfL + 0.5, (c) => {
      for (const b of this.city.boxGrid[c]) if (rectVsRect(carRect(v, rectA), boxRect(b, rectB))) this.bounce(v, 0.22);
      for (const t of this.city.treeGrid[c]) {
        if (!circleVsRect(t.x, t.z, t.r, carRect(v, rectA))) continue;
        contact.nx *= -1; contact.nz *= -1;
        this.bounce(v, 0.15);
      }
    });
    // Belt and braces: nobody leaves the map.
    v.x = clamp(v.x, 1, this.city.size.x - 1);
    v.z = clamp(v.z, 1, this.city.size.z - 1);
  }

  collideBlocks(v: Vehicle) {
    if (v.sinking > 0 || (v.vx === 0 && v.vz === 0)) return;
    for (const b of this.blocks) {
      if (b.open || Math.abs(b.x - v.x) > b.half + 5 || Math.abs(b.z - v.z) > b.half + 5 || this.passes(v, b)) continue;
      for (const r of b.rects) {
        if (!rectVsRect(carRect(v, rectA), r)) continue;
        const into = -(v.vx * contact.nx + v.vz * contact.nz);
        if (b.kind === 'posto' && into > BREAK_BLOCK) {
          b.open = true;
          const { px, pz } = contact;
          v.vx *= 0.72; v.vz *= 0.72;
          this.events.push({ type: 'sfondato', block: b.id, x: px, z: pz, vehicle: v.id });
          this.hurt(v, 0.07);
          break;
        }
        this.bounce(v, 0.15);
      }
    }
  }

  /** `anchored`: only `a` feels it. That's how a browser predicts its own car against copies of the others. */
  collidePair(a: Vehicle, b: Vehicle, anchored = false) {
    if (a.sinking > 0 || b.sinking > 0 || (a.ai && b.ai && (a.ai.ghost > 0 || b.ai.ghost > 0))) return;
    const reach = a.spec.halfL + b.spec.halfL + 0.6;
    if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) return;
    if (!rectVsRect(carRect(a, rectA), carRect(b, rectB))) return;
    const { nx, nz, depth, px, pz } = contact;
    const ma = a.spec.mass, mb = b.spec.mass, tot = ma + mb;
    a.x += (nx * depth * mb) / tot; a.z += (nz * depth * mb) / tot;
    if (!anchored) { b.x -= (nx * depth * ma) / tot; b.z -= (nz * depth * ma) / tot; }
    const ax = px - a.x, az = pz - a.z, bx = px - b.x, bz = pz - b.z;
    const wa = a.yaw + a.spin, wb = b.yaw + b.spin;
    const vn = (a.vx + wa * az - b.vx - wb * bz) * nx + (a.vz - wa * ax - b.vz + wb * bx) * nz;
    if (vn >= 0) return;
    const ca = az * nx - ax * nz, cb = bz * nx - bx * nz;
    const Ia = inertia(a.spec), Ib = inertia(b.spec);
    const j = (-1.25 * vn) / (1 / ma + 1 / mb + (ca * ca) / Ia + (cb * cb) / Ib);
    a.vx += (j * nx) / ma; a.vz += (j * nz) / ma; a.spin = clamp(a.spin + (j * ca) / Ia, -4, 4);
    // patrol cars have padded bumpers: a chase should wear you down, not end at the first kiss
    const soft = a.spec.police || b.spec.police ? 0.6 : 1;
    this.registerHit(a, (-vn * 1.6 * mb * soft) / tot, px, pz, nx, nz);
    if (anchored) return;
    b.vx -= (j * nx) / mb; b.vz -= (j * nz) / mb; b.spin = clamp(b.spin - (j * cb) / Ib, -4, 4);
    this.registerHit(b, (-vn * 1.6 * ma * soft) / tot, px, pz, -nx, -nz, true);
    if (-vn > 1.5) this.events.push({ type: 'botta', a: a.id, b: b.id, power: clamp(-vn / 16, 0, 1), x: px, z: pz });
  }

  collideProps(v: Vehicle) {
    if (v.sinking > 0 || (v.vx === 0 && v.vz === 0)) return;
    const speed = Math.hypot(v.vx, v.vz);
    this.forCells(v.x, v.z, v.spec.halfL + 0.8, (c) => {
      for (const i of this.propGrid.get(c) ?? []) {
        if (this.broken.has(i)) continue;
        const p = this.city.props[i], k = PROP[p.kind];
        if (!circleVsRect(p.x, p.z, k.r, carRect(v, rectA))) continue;
        if (speed < k.breakSpeed) {
          contact.nx *= -1; contact.nz *= -1;
          this.bounce(v, 0.1);
          continue;
        }
        const push = Math.max(0, v.vx * contact.nx + v.vz * contact.nz) * 1.25;
        this.broken.add(i);
        this.events.push({ type: 'oggetto', x: p.x, z: p.z, prop: i, vx: contact.nx * push + v.vx * 0.15, vz: contact.nz * push + v.vz * 0.15, vehicle: v.id });
        const loss = 1 - k.mass / (k.mass + v.spec.mass);
        v.vx *= loss; v.vz *= loss;
      }
    });
  }
}
