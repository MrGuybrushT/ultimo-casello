import { PROP, type City, type PropKind } from '../shared/citymap';
import { boxRect, circleVsRect, contact, rectB } from '../shared/geom';

/** Street furniture as drawn. The server only knows standing or broken; how it flew is between you and your browser. */
export interface Prop { kind: PropKind; x: number; z: number; h: number; y: number; vx: number; vy: number; vz: number; spin: number; tilt: number; loose: boolean; resting: boolean }

export class Debris {
  readonly props: Prop[];
  private flying = new Set<Prop>();
  constructor(private city: City) { this.props = city.props.map((p) => ({ ...p, y: 0, vx: 0, vy: 0, vz: 0, spin: 0, tilt: 0, loose: false, resting: true })); }
  /** `vx` and `vz` zero: it was already on the ground when we got here. */
  hit(i: number, vx: number, vz: number) {
    const p = this.props[i], v = Math.hypot(vx, vz);
    if (!p || p.loose) return;
    p.loose = true; p.resting = false;
    if (v < 0.01) { p.tilt = 0.999; p.x += Math.sin(i) * 1.5; p.z += Math.cos(i) * 1.5; }
    Object.assign(p, { vx, vz, vy: v > 2 ? Math.min(6, v * 0.24) : 0, spin: Math.sin(i * 12.9898) * Math.min(12, v) });
    this.flying.add(p);
  }
  step(dt: number) {
    const { cell, width } = this.city.file;
    for (const p of this.flying) {
      p.vy -= 16 * dt; p.y += p.vy * dt;
      if (p.y <= 0) { p.y = 0; p.vy = p.vy < -2 ? -p.vy * 0.3 : 0; const k = Math.exp(-3.2 * dt); p.vx *= k; p.vz *= k; p.spin *= k; }
      p.tilt = Math.min(1, p.tilt + 4 * dt); p.h += p.spin * dt; p.x += p.vx * dt; p.z += p.vz * dt;
      for (const b of this.city.boxGrid[Math.floor(p.z / cell) * width + Math.floor(p.x / cell)] ?? []) {
        if (!circleVsRect(p.x, p.z, PROP[p.kind].r, boxRect(b, rectB))) continue;
        p.x += contact.nx * contact.depth; p.z += contact.nz * contact.depth;
        const vn = p.vx * contact.nx + p.vz * contact.nz;
        if (vn < 0) { p.vx -= 1.4 * vn * contact.nx; p.vz -= 1.4 * vn * contact.nz; }
      }
      if (p.y === 0 && p.tilt === 1 && Math.hypot(p.vx, p.vz) < 0.15) { p.resting = true; this.flying.delete(p); }
    }
  }
}
