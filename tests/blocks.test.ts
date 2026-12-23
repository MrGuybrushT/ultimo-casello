import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BlockMeshes } from '../src/client/render/blocks';
import { liftedBars } from '../src/client/bars';
import { makeMaze } from '../src/shared/closures';
import { rectVsRect, type Rect } from '../src/shared/geom';
import type { Block } from '../src/shared/phys';
import { mulberry32 } from '../src/shared/rng';
import { city } from './city';

const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
/** Something drawn above this spot of road. */
const drawn = (g: THREE.Group, x: number, z: number) => { ray.set(new THREE.Vector3(x, 20, z), down); return ray.intersectObject(g, true).some((h) => h.point.y > 0.15); };
/** A point of a slab: `t` from end to end, `w` metres off its middle line. */
const on = (q: Rect, t: number, w: number) => ({ x: q.x + Math.sin(q.h) * q.l * t + Math.cos(q.h) * w, z: q.z + Math.cos(q.h) * q.l * t - Math.sin(q.h) * w });

describe('niente muri invisibili', () => {
  it('dove si sbatte contro una chiusura si vede qualcosa, e il varco di un incidente è libero', () => {
    const kinds = new Map<Block['kind'], number>();
    for (const seed of [1, 2, 3]) for (const b of makeMaze(city, mulberry32(seed)).blocks) {
      if ((kinds.get(b.kind) ?? 0) >= 12) continue;
      kinds.set(b.kind, (kinds.get(b.kind) ?? 0) + 1);
      const m = new BlockMeshes(); m.set(b); m.update(1); m.group.updateMatrixWorld(true);
      for (const [i, q] of b.rects.entries()) for (let d = -q.l + 0.7; d <= q.l - 0.7; d += 0.7) {
        const seen = [0.1 - q.w, -0.45, 0, 0.45, q.w - 0.1].some((w) => [-0.6, 0, 0.6].some((e) => { const p = on(q, (d + e) / q.l, w); return drawn(m.group, p.x, p.z); }));
        expect(seen, `${b.kind} ${b.id} (seed ${seed}), lastra ${i} a ${d.toFixed(1)} m dal centro`).toBe(true);
      }
      if (b.kind !== 'incidente') continue;
      // a car straight down the middle of the gap touches nothing, neither in the rules nor in the picture
      const [big, kerb] = b.rects, out = { x: kerb.x - big.x, z: kerb.z - big.z }, n = Math.hypot(out.x, out.z), at = kerb.l + 1.85;
      const c = { x: kerb.x - (out.x / n) * at, z: kerb.z - (out.z / n) * at };
      expect(b.rects.some((q) => rectVsRect({ ...c, h: b.h, w: 0.95, l: 2.2 }, q))).toBe(false);
      for (const w of [-0.9, 0, 0.9]) for (const l of [-1.5, 0, 1.5]) expect(drawn(m.group, c.x + (out.x / n) * w + Math.sin(b.h) * l, c.z + (out.z / n) * w + Math.cos(b.h) * l), `varco ${b.id} (seed ${seed})`).toBe(false);
    }
    expect([...kinds.keys()].sort()).toEqual(['casello', 'furgoni', 'incidente', 'lavori', 'posto']);
  });
});

describe('posti di blocco per le volanti', () => {
  const b: Block = { id: 9, kind: 'posto', x: 100, z: 100, h: 0, half: 8, open: false, rects: [] };
  const car = (z: number, vz: number, x = 100) => ({ x, z, vx: 0, vz }), up = (...a: [ReturnType<typeof car>[], ReturnType<typeof car> | null, boolean?]) => liftedBars([b], a[0], a[1], a[2] ?? false).has(9);
  it('si alzano per chi arriva, non per chi passa di traverso o si allontana', () => {
    expect(up([car(75, 25)], null)).toBe(true);
    expect(up([car(98, 25)], null)).toBe(true);
    expect(up([car(103, 25)], null)).toBe(true); // still underneath
    expect(up([car(115, 25)], null)).toBe(false);
    expect(up([car(20, 25)], null)).toBe(false);
    expect(up([{ x: 85, z: 88, vx: 20, vz: 0 }], null)).toBe(false);
    expect(liftedBars([{ ...b, open: true }], [car(90, 20)], null, false).size).toBe(0);
  });
  it('restano giù se il ladro è in mezzo, non se è dietro o dall\'altra parte', () => {
    expect(up([car(75, 25)], car(88, 20))).toBe(false);
    expect(up([car(75, 25)], car(60, 20))).toBe(true);
    expect(up([car(75, 25)], car(120, 20))).toBe(true);
  });
  it('un ladro che il poliziotto non vede non cambia niente: la sbarra non fa la spia', () => {
    expect(up([car(75, 25)], null)).toBe(true);
  });
  it('per il ladro, da vicino, sono sempre chiusi', () => {
    expect(up([car(110, -20)], car(75, 25), true)).toBe(false);
    expect(up([car(110, -20)], car(40, 25), true)).toBe(true);
  });
});
