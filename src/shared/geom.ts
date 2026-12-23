import type { Box } from './citymap';
import type { Vehicle } from './phys';
import type { VehicleSpec } from './vehicles';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

export interface Contact { nx: number; nz: number; depth: number; px: number; pz: number }
export const contact: Contact = { nx: 0, nz: 0, depth: 0, px: 0, pz: 0 };

/** Oriented rectangle: centre, heading, half width (right axis), half length (forward axis). */
export interface Rect { x: number; z: number; h: number; w: number; l: number }
export const rectA: Rect = { x: 0, z: 0, h: 0, w: 0, l: 0 };
export const rectB: Rect = { x: 0, z: 0, h: 0, w: 0, l: 0 };

function corners(r: Rect): [number, number][] {
  const fx = Math.sin(r.h), fz = Math.cos(r.h);
  const out: [number, number][] = [];
  for (const sf of [-1, 1]) for (const sr of [-1, 1]) out.push([r.x + fx * r.l * sf - fz * r.w * sr, r.z + fz * r.l * sf + fx * r.w * sr]);
  return out;
}
export const insideRect = (r: Rect, x: number, z: number) => {
  const fx = Math.sin(r.h), fz = Math.cos(r.h);
  const dx = x - r.x, dz = z - r.z;
  return Math.abs(dx * fx + dz * fz) <= r.l + 1e-6 && Math.abs(-dx * fz + dz * fx) <= r.w + 1e-6;
};

/** Separating-axis test. Fills `contact` with the normal pushing A away from B. */
export function rectVsRect(a: Rect, b: Rect): boolean {
  let best = Infinity, nx = 0, nz = 0;
  const dx = a.x - b.x, dz = a.z - b.z;
  const afx = Math.sin(a.h), afz = Math.cos(a.h), bfx = Math.sin(b.h), bfz = Math.cos(b.h);
  for (const [ax, az] of [[afx, afz], [-afz, afx], [bfx, bfz], [-bfz, bfx]]) {
    const ra = a.l * Math.abs(ax * afx + az * afz) + a.w * Math.abs(-ax * afz + az * afx);
    const rb = b.l * Math.abs(ax * bfx + az * bfz) + b.w * Math.abs(-ax * bfz + az * bfx);
    const d = dx * ax + dz * az;
    const overlap = ra + rb - Math.abs(d);
    if (overlap <= 0) return false;
    if (overlap < best) {
      best = overlap;
      const s = d < 0 ? -1 : 1;
      nx = ax * s; nz = az * s;
    }
  }
  let px = 0, pz = 0, n = 0;
  for (const [x, z] of corners(a)) if (insideRect(b, x, z)) { px += x; pz += z; n++; }
  for (const [x, z] of corners(b)) if (insideRect(a, x, z)) { px += x; pz += z; n++; }
  if (n === 0) { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; n = 1; }
  contact.nx = nx; contact.nz = nz; contact.depth = best; contact.px = px / n; contact.pz = pz / n;
  return true;
}

/** Circle against rectangle. Normal pushes the CIRCLE out. */
export function circleVsRect(cx: number, cz: number, r: number, b: Rect): boolean {
  const fx = Math.sin(b.h), fz = Math.cos(b.h);
  const dx = cx - b.x, dz = cz - b.z;
  const lf = dx * fx + dz * fz, lr = -dx * fz + dz * fx;
  const qf = clamp(lf, -b.l, b.l), qr = clamp(lr, -b.w, b.w);
  let ef = lf - qf, er = lr - qr;
  const d = Math.hypot(ef, er);
  if (d >= r) return false;
  let depth: number;
  if (d > 1e-6) { ef /= d; er /= d; depth = r - d; }
  else if (b.l - Math.abs(lf) < b.w - Math.abs(lr)) { ef = lf < 0 ? -1 : 1; er = 0; depth = r + b.l - Math.abs(lf); }
  else { ef = 0; er = lr < 0 ? -1 : 1; depth = r + b.w - Math.abs(lr); }
  contact.nx = fx * ef - fz * er; contact.nz = fz * ef + fx * er;
  contact.depth = depth;
  contact.px = b.x + fx * qf - fz * qr; contact.pz = b.z + fz * qf + fx * qr;
  return true;
}

export const boxRect = (b: Box, out: Rect) => {
  out.x = (b.x0 + b.x1) / 2; out.z = (b.z0 + b.z1) / 2; out.h = 0; out.w = (b.x1 - b.x0) / 2; out.l = (b.z1 - b.z0) / 2;
  return out;
};
export const carRect = (v: Vehicle, out: Rect = rectB) => {
  out.x = v.x; out.z = v.z; out.h = v.h; out.w = v.spec.halfW; out.l = v.spec.halfL;
  return out;
};
export const inertia = (s: VehicleSpec) => (s.mass * (s.halfL * s.halfL + s.halfW * s.halfW) * 4) / 12;
