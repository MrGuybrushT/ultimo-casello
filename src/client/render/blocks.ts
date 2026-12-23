import * as THREE from 'three';
import { WORKS } from '../../shared/closures';
import type { Block } from '../../shared/phys';
import { mulberry32 } from '../../shared/rng';
import { paint, propInk, at, Sculptor } from './toon';

const ORANGE = '#f0702c', CREAM = '#fff4dc', RED = '#d7332b', BLUE = '#1c4fa8', SIGN = '#0f7a4a', STEEL = '#59606d';

function striped(s: Sculptor, x0: number, x1: number, y: number, h: number, z: number, a: string, b: string, step = 0.9) {
  const n = Math.max(1, Math.round((x1 - x0) / step)), w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) s.box(x0 + i * w, y, z - 0.09, x0 + (i + 1) * w, y + h, z + 0.09, i % 2 ? a : b);
  s.shellBox(x0, y, z - 0.09, x1, y + h, z + 0.09, 0.07);
}
const cone = (s: Sculptor, x: number, z: number) => s.add(new THREE.ConeGeometry(0.26, 0.85, 8), ORANGE, at(x, 0.45, z), 0.05).add(new THREE.CylinderGeometry(0.15, 0.2, 0.17, 8), CREAM, at(x, 0.45, z));

const DIGGER = '#ffc21f', DARK = '#1b1722', PANE = '#8fb4c9';
/** Yellow, tall and lopsided: from above nobody takes it for a police bar. Nose towards +x, or -x with `d` = -1. */
function excavator(s: Sculptor, cx: number, d: number) {
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: string, ink = 0) => s.box(Math.min(cx + d * x0, cx + d * x1), y0, z0, Math.max(cx + d * x0, cx + d * x1), y1, z1, c, ink);
  for (const z of [-1, 1]) box(-1.7, 0, z * 0.78 - 0.3, 1.7, 0.75, z * 0.78 + 0.3, DARK, 0.06);
  box(-1.9, 0.8, -1.05, 0.9, 2, 1.05, DIGGER, 0.1); // engine and counterweight
  box(-0.5, 2, -1, 0.9, 3.1, 0.1, DIGGER, 0.08); box(-0.3, 2.2, -1.05, 0.95, 2.9, 0.15, PANE);
  const beam = (x0: number, y0: number, x1: number, y1: number, t: number) => s.add(new THREE.BoxGeometry(Math.hypot(x1 - x0, y1 - y0), t, t), DIGGER, at(cx + (d * (x0 + x1)) / 2, (y0 + y1) / 2, 0.45, 0, 0, d * Math.atan2(y1 - y0, x1 - x0)), 0.08);
  beam(0.6, 1.7, 2.6, 4.6, 0.5); beam(2.5, 4.6, 4, 2.3, 0.38);
  box(3.4, 1.3, -0.15, 4.5, 2.3, 1.05, STEEL, 0.08); // bucket
}
function roller(s: Sculptor, cx: number) {
  for (const x of [-1.25, 1.25]) s.add(new THREE.CylinderGeometry(0.75, 0.75, 1.9, 14), STEEL, at(cx + x, 0.75, 0, Math.PI / 2), 0.07);
  s.box(cx - 1.7, 1.1, -0.8, cx + 1.7, 1.9, 0.8, ORANGE, 0.09);
  for (const [x, z] of [[-0.6, -0.7], [-0.6, 0.7], [0.7, -0.7], [0.7, 0.7]]) s.box(cx + x - 0.05, 1.9, z - 0.05, cx + x + 0.05, 3, z + 0.05, DARK);
  s.box(cx - 0.9, 3, -0.95, cx + 1, 3.14, 0.95, CREAM, 0.07);
}
/** Local axes: x across the street, z along it. Everything stands inside the slab a car hits. */
function roadworks(s: Sculptor, half: number, rnd: () => number) {
  const w = half + 2.4, d = rnd() < 0.5 ? 1 : -1, wide = half > 6;
  for (const z of [-WORKS, WORKS]) { striped(s, -w, w, 0.55, 0.42, z, ORANGE, CREAM); for (let x = -w + 0.4; x <= w; x += 3.2) s.box(x - 0.07, 0, z - 0.12, x + 0.07, 0.6, z + 0.12, STEEL, 0.05); }
  excavator(s, d * (wide ? -w + 3 : -2.6), d);
  s.add(new THREE.ConeGeometry(1.1, 1.3, 9), '#a9825a', at(d * (wide ? -w + 7.4 : 2.4), 0.6, 0), 0.08);
  if (wide) roller(s, d * (w - 4.5));
  for (const x of [-w + 0.3, w - 0.3]) s.add(new THREE.SphereGeometry(0.2, 8, 6), DIGGER, at(x, 1.25, -WORKS), 0.05);
}
/** Someone on foot in a white cap, holding the little red paddle every driver in the country knows. Feet at the origin, facing +z. */
function officer(): THREE.Object3D {
  const s = new Sculptor(), k = 1.4; // larger than life, or from up here he's a full stop
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: string, ink = 0.05) => s.box(x0 * k, y0 * k, z0 * k, x1 * k, y1 * k, z1 * k, c, ink);
  for (const x of [-0.13, 0.13]) box(x - 0.1, 0, -0.11, x + 0.1, 0.8, 0.11, '#6f86b5');
  box(-0.3, 0.8, -0.18, 0.3, 1.42, 0.18, BLUE);
  box(-0.32, 1.02, -0.2, 0.32, 1.14, 0.2, CREAM, 0);
  box(-0.43, 0.85, -0.1, -0.3, 1.4, 0.1, BLUE); box(0.3, 1.25, -0.1, 0.75, 1.38, 0.1, BLUE); // one arm out
  s.add(new THREE.SphereGeometry(0.2 * k, 10, 8), '#e8b48c', at(0, 1.62 * k, 0), 0.05);
  s.add(new THREE.CylinderGeometry(0.27 * k, 0.23 * k, 0.14 * k, 10), CREAM, at(0, 1.8 * k, 0), 0.05);
  s.add(new THREE.CylinderGeometry(0.22 * k, 0.22 * k, 0.05 * k, 12), RED, at(0.85 * k, 1.55 * k, 0, Math.PI / 2), 0.05);
  return s.mesh(true, paint, propInk);
}

/** Where a slab sits on the local x axis. */
const across = (b: Block, q: Block['rects'][number]) => (q.x - b.x) * Math.cos(b.h) - (q.z - b.z) * Math.sin(b.h);
function crash(s: Sculptor, rects: Block['rects'], b: Block, rnd: () => number) {
  const mid = across(b, rects[0]), len = rects[0].l;
  const cols = ['#c4574a', '#4f86a8', '#c9a43c'];
  // cars nobody will be driving home, end to end across the lanes
  for (let i = 0, n = Math.max(2, Math.round((len * 2) / 5)); i < n; i++) {
    const x = mid - len + ((i + 0.5) * 2 * len) / n, turn = Math.PI / 2 + (rnd() - 0.5) * 0.5, c = cols[i % 3];
    s.add(new THREE.BoxGeometry(1.8, 0.62, 4.2, 2, 1, 4), c, at(x, 0.6, (rnd() - 0.5) * 0.5, 0, turn, (rnd() - 0.5) * 0.12), 0.08);
    s.add(new THREE.BoxGeometry(1.5, 0.55, 2), '#2f4258', at(x, 1.1, 0, 0, turn), 0.06); s.add(new THREE.BoxGeometry(1.4, 0.07, 1.7), c, at(x, 1.4, 0, 0, turn), 0.04);
  }
  // the pavement beside the gap is shut too: it has to look it
  const kerb = across(b, rects[1]), l = rects[1].l;
  striped(s, kerb - l, kerb + l, 0.55, 0.42, 0, RED, CREAM, 0.65);
  for (const e of [-1, 1]) s.box(kerb + e * (l - 0.2) - 0.07, 0, -0.4, kerb + e * (l - 0.2) + 0.07, 1.05, 0.4, STEEL, 0.05);
  // cones along both sides of the way through
  const side = Math.sign(kerb - mid), edges = [mid + side * (len - 0.3), kerb - side * (l - 0.3)];
  for (const x of edges) for (const z of [-1.7, 1.7]) cone(s, x, z);
}

const NAVY = '#27304a', PLATE = '#5a688f', GLASS = '#8fb4c9';
/** Armoured vans nose to tail across the street, a bit crooked: parked in a hurry by people who don't pay for bumpers. */
function vans(s: Sculptor, half: number, rnd: () => number): [number, number][] {
  const wide = half + 2.4, n = Math.max(2, Math.round((wide * 2) / 6.2)), step = (wide * 2) / n, L = step / 2 - 0.3, lamps: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const cx = -wide + (i + 0.5) * step, d = i % 2 ? -1 : 1, z = (i % 2 ? 0.35 : -0.35) + (rnd() - 0.5) * 0.3, box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: string, ink = 0) => { const a = cx + d * x0, b = cx + d * x1; s.box(Math.min(a, b), y0, z + z0, Math.max(a, b), y1, z + z1, c, ink || undefined); };
    for (const x of [-L * 0.6, L * 0.55]) for (const q of [-1, 1]) s.add(new THREE.CylinderGeometry(0.52, 0.52, 0.36, 12), '#1b1722', at(cx + d * x, 0.52, z + q * 1.0, Math.PI / 2), 0.04);
    box(-L, 0.55, -1.12, L * 0.42, 3.05, 1.12, NAVY, 0.1); // the box with the men in it
    box(L * 0.42, 0.55, -1.06, L * 0.74, 2.6, 1.06, NAVY, 0.1); // cab
    box(L * 0.74, 0.55, -1.0, L, 1.6, 1.0, PLATE, 0.09); // bonnet
    box(L * 0.7, 1.72, -0.85, L * 0.77, 2.4, 0.85, GLASS);
    box(-L * 0.9, 3.05, -0.95, L * 0.3, 3.16, 0.95, PLATE, 0.05);
    box(-L * 0.55, 3.16, -0.42, -L * 0.2, 3.36, 0.42, STEEL, 0.05); // hatch
    for (const q of [-1, 1]) {
      box(-L, 1.25, q * 1.13 - 0.03, L * 0.42, 1.6, q * 1.13 + 0.03, CREAM);
      for (let k = 0; k < 3; k++) box(-L * 0.85 + k * L * 0.4, 2.1, q * 1.13 - 0.03, -L * 0.62 + k * L * 0.4, 2.45, q * 1.13 + 0.03, GLASS);
      box(L * 0.48, 1.75, q * 1.07 - 0.03, L * 0.68, 2.35, q * 1.07 + 0.03, GLASS);
    }
    lamps.push([cx + d * L * 0.56, z]);
  }
  return lamps;
}

export class BlockMeshes {
  readonly group = new THREE.Group();
  private bars = new Map<number, { group: THREE.Object3D; arm: THREE.Object3D; kind: Block['kind']; open: boolean; k: number; lamps: THREE.Mesh[]; halves: THREE.Object3D[]; up: number; men: { body: THREE.Object3D; x: number; z: number }[]; /** Seconds since the bar broke. */ since: number }>();
  private clock = 0;

  /** Called when a closure is first seen, and again when it gives way. */
  set(b: Block) {
    const old = this.bars.get(b.id);
    if (old) { old.open = b.open; return; }
    const g = new THREE.Group(), s = new Sculptor(), arm = new Sculptor(), rnd = mulberry32(b.id * 7919 + Math.round(b.x)), lamps: THREE.Mesh[] = [], halves: THREE.Object3D[] = [], men: { body: THREE.Object3D; x: number; z: number }[] = [];
    if (b.kind === 'lavori') roadworks(s, b.half, rnd);
    else if (b.kind === 'incidente') crash(s, b.rects, b, rnd);
    else if (b.kind === 'furgoni') {
      for (const [x, z] of vans(s, b.half, rnd)) for (const q of [-0.5, 0.5]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshBasicMaterial({ color: 0x2a6bff })); m.position.set(x, 2.78, z + q); lamps.push(m); g.add(m); }
    } else if (b.kind === 'posto') {
      // two halves, hinged on the pavements like a drawbridge; the sign rides on the first
      const w = b.half + 2.3;
      for (const e of [-1, 1]) {
        const a = new Sculptor(), X = (x: number) => e * (w - x); // metres from the hinge
        striped(a, Math.min(0, -e * w), Math.max(0, -e * w), 0, 0.34, 0, BLUE, CREAM, 1.1);
        a.box(-e * w * 0.55 - 0.08, -0.85, -0.35, -e * w * 0.55 + 0.08, 0, 0.35, STEEL, 0.05);
        s.box(X(0) - 0.22, 0, -0.3, X(0) + 0.22, 1.3, 0.3, STEEL, 0.06);
        if (e < 0) { a.box(w - 3, 0.4, -0.08, w - 0.1, 1.3, 0.08, RED, 0.08); a.box(w - 2.65, 0.75, -0.1, w - 0.45, 0.97, 0.1, CREAM); } // reads as "ALT" even without letters
        const half = a.mesh(true, paint, propInk);
        half.position.set(X(0), 0.85, 0);
        halves.push(half); g.add(half);
        const body = officer();
        body.rotation.y = e > 0 ? 0 : Math.PI;
        men.push({ body, x: e * (b.half + 0.9), z: e * 1.3 }); g.add(body);
      }
      for (const x of [-b.half - 0.4, b.half + 0.4]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: 0x2a6bff })); m.position.set(x, 1.5, 0); lamps.push(m); g.add(m); }
    } else {
      const w = b.half;
      for (const sx of [-1, 1]) {
        s.box(sx * (w + 1.15) - 0.95, 0, -1.6, sx * (w + 1.15) + 0.95, 3, 1.6, '#e9e3d6', 0.12, SIGN);
        s.box(sx * (w + 1.15) - 0.7, 1.2, -1.65, sx * (w + 1.15) + 0.7, 2.3, 1.65, '#3f5570');
        s.box(sx * (w + 1.6) - 0.2, 3, -0.2, sx * (w + 1.6) + 0.2, 6, 0.2, STEEL, 0.08);
      }
      // the gantry: motorway green, because hope has a colour and a tariff
      s.box(-w - 1.9, 5.4, -0.45, w + 1.9, 6.9, 0.45, SIGN, 0.14, '#13915a');
      s.box(-w - 1.5, 5.62, -0.5, w + 1.5, 5.74, 0.5, CREAM); s.box(-w - 1.5, 6.55, -0.5, w + 1.5, 6.67, 0.5, CREAM);
      for (let i = 0; i < 5; i++) s.box(-w * 0.62 + i * w * 0.31 - 0.35, 5.98, -0.52, -w * 0.62 + i * w * 0.31 + 0.35, 6.35, 0.52, i === 4 ? '#ffd23f' : CREAM);
      striped(arm, 0, w * 2, 0, 0.34, 0, RED, CREAM, 1.2);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3b2f })); m.position.set(0, 7.5, 0); lamps.push(m); g.add(m);
    }
    if (!s.empty) g.add(s.mesh(true, paint, propInk));
    const a = arm.empty ? new THREE.Group() : arm.mesh(true, paint, propInk);
    if (b.kind === 'casello') a.position.set(-b.half, 0.95, 0);
    g.add(a);
    g.position.set(b.x, 0, b.z);
    g.rotation.y = b.h;
    this.group.add(g);
    this.bars.set(b.id, { group: g, arm: a, kind: b.kind, open: b.open, k: b.open ? 1 : 0, lamps, halves, up: 0, men, since: b.open ? 99 : 0 });
  }
  /** `lifted`: police bars standing up right now, to let a patrol car through. */
  update(dt: number, lifted?: Set<number>) {
    this.clock += dt;
    for (const [id, b] of this.bars) {
      b.k = Math.max(0, Math.min(1, b.k + (b.open ? 2.6 : -2.6) * dt));
      if (b.kind === 'casello') { b.arm.rotation.z = b.k * 1.35; (b.lamps[0].material as THREE.MeshBasicMaterial).color.setHex(b.k > 0.5 ? 0x3fe07a : 0xff3b2f); }
      else if (b.kind === 'furgoni') b.group.visible = !b.open;
      else if (b.kind === 'posto') {
        b.up = Math.max(0, Math.min(1, b.up + (lifted?.has(id) && !b.open ? 3.2 : -3.2) * dt));
        b.halves.forEach((a, i) => { a.rotation.set(b.k * 1.5, 0, (i ? -1 : 1) * b.up * 1.3); a.position.y = 0.85 - b.k * 0.7; });
        // when somebody comes through: a dive, a moment to think about one's career, and up again
        if (b.open) b.since += dt; else b.since = 0;
        const t = b.since, leap = Math.min(1, t / 0.45), flat = leap * (1 - Math.max(0, Math.min(1, (t - 2) / 0.5)));
        for (const [i, m] of b.men.entries()) {
          const e = Math.sign(m.z);
          m.body.position.set(m.x + Math.sign(m.x) * leap * 0.6, Math.sin(leap * Math.PI) * 1.1 + flat * 0.3 + (t ? 0 : Math.max(0, Math.sin(this.clock * 5 + i * 2)) * 0.08), m.z + e * leap * 2.6);
          m.body.rotation.x = flat * 1.45;
        }
      }
      if (b.kind === 'posto' || b.kind === 'furgoni') {
        b.lamps.forEach((m, i) => (m.material as THREE.MeshBasicMaterial).color.setHex(Math.floor(this.clock * 4) % 2 === i ? 0xcfe4ff : 0x1f4fd0));
      }
    }
  }
  clear() { this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); this.group.clear(); this.bars.clear(); }
}
