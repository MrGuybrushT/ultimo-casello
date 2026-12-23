import * as THREE from 'three';
import type { VehicleSpec } from '../../shared/vehicles';
import type { Vehicle } from '../../shared/phys';
import { at, ink, paint, Sculptor, shade } from './toon';

/** Box with a narrower top: cabins, noses. */
function tapered(w: number, h: number, l: number, k: number, back = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k + back); }
  return g;
}

/** Cross-sections along the car, nose first: [z, half width, bottom, top]. Joined, closed, faceted. */
function loft(rings: [number, number, number, number][], flare = 1): THREE.BufferGeometry {
  const p: number[] = [], R = rings.map(([z, w, lo, hi]) => [[-w, lo, z], [w, lo, z], [w * flare, hi, z], [-w * flare, hi, z]]);
  const quad = (a: number[], b: number[], c: number[], d: number[]) => p.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 1; i < R.length; i++) for (let j = 0; j < 4; j++) quad(R[i - 1][j], R[i][j], R[i][(j + 1) % 4], R[i - 1][(j + 1) % 4]);
  quad(R[0][0], R[0][1], R[0][2], R[0][3]);
  const e = R[R.length - 1]; quad(e[1], e[0], e[3], e[2]);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
}

/** Low nose, round eyes, a roof that falls all the way to the bumper and hips that arrive before the rest. Drawn from affection, not from a catalogue. */
function sculptNotturna(spec: VehicleSpec, color: string): Sculptor {
  const s = new Sculptor(), L = spec.halfL, dark = '#17161d', glass = '#51678a', shine = '#aab4d0', edge = '#5d6484';
  s.add(loft([[L, 0.76, 0.3, 0.52], [L - 0.25, 0.86, 0.26, 0.66], [1.25, 0.92, 0.26, 0.78], [0.5, 0.9, 0.26, 0.82], [-0.5, 0.92, 0.26, 0.84], [-1.2, 1.02, 0.26, 0.88], [-1.75, 1.02, 0.28, 0.82], [-L + 0.08, 0.92, 0.34, 0.68], [-L, 0.88, 0.36, 0.6]], 0.93), color, at(0, 0, 0), 0.085);
  s.add(loft([[0.95, 0.74, 0.74, 0.8], [0.2, 0.74, 0.76, 1.24], [-0.35, 0.74, 0.76, 1.29], [-0.95, 0.72, 0.76, 1.16], [-1.6, 0.66, 0.74, 0.9], [-1.95, 0.6, 0.7, 0.76]], 0.82), glass, at(0, 0, 0), 0.06);
  // roof skin: black again from the windscreen to where the rear window starts
  s.add(loft([[0.2, 0.61, 1.22, 1.265], [-0.35, 0.61, 1.27, 1.315], [-0.8, 0.6, 1.18, 1.235]], 0.98), color, at(0, 0, 0), 0.03);
  // engine lid: the noise lives back here
  s.add(new THREE.BoxGeometry(1.06, 0.03, 0.42), dark, at(0, 0.885, -1.6, -0.3));
  for (let i = 0; i < 3; i++) s.add(new THREE.BoxGeometry(0.98, 0.02, 0.04), edge, at(0, 0.91 - i * 0.032, -1.5 - i * 0.12, -0.3));
  // black on black asphalt is a parking accident: light catches the hips, the wings and the roof
  for (const sx of [-1, 1]) {
    s.add(new THREE.BoxGeometry(0.07, 0.03, 1.15), shine, at(sx * 0.9, 0.885, -1.2, 0, sx * -0.06));
    s.add(new THREE.BoxGeometry(0.07, 0.03, 1.05), shine, at(sx * 0.8, 0.765, 1.3, 0.14, sx * 0.05));
    s.add(new THREE.BoxGeometry(0.05, 0.03, 0.95), shine, at(sx * 0.55, 1.31, -0.28));
    s.add(new THREE.BoxGeometry(0.06, 0.04, 1.5), shine, at(sx * 0.93, 0.5, -0.05));
    s.add(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 12), '#fff6cf', at(sx * 0.62, 0.71, L - 0.42, 0.75), 0.035);
    s.add(new THREE.BoxGeometry(0.22, 0.14, 0.14), color, at(sx * 1.0, 0.92, 0.62), 0.03);
    s.add(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 8).rotateX(Math.PI / 2), '#c8ccd6', at(sx * 0.38, 0.38, -L - 0.02), 0.02);
  }
  // one line of light, side to side
  s.add(new THREE.BoxGeometry(1.74, 0.1, 0.09), '#ff3a2e', at(0, 0.66, -L + 0.02), 0.03);
  s.add(new THREE.BoxGeometry(1.5, 0.05, 0.05), '#c8ccd6', at(0, 0.36, L + 0.01));
  return s;
}

function sculptBody(spec: VehicleSpec, color: string): Sculptor {
  if (spec.id === 'notturna') return sculptNotturna(spec, color);
  const s = new Sculptor(), k = spec.shape;
  const w = spec.halfW * 2, l = spec.halfL * 2, T = 0.075;
  const floor = 0.32, dark = '#34303c', glass = '#2f4258', trim = '#f6ead0';
  const lower = k.hood - floor;
  s.add(new THREE.BoxGeometry(w, lower, l - 0.16, 4, 1, 8), color, at(0, floor + lower / 2, 0), T);
  // what shows once the bonnet has left the conversation
  s.add(new THREE.BoxGeometry(w * 0.74, 0.03, k.hoodLen * 0.72), dark, at(0, k.hood + 0.005, spec.halfL - k.hoodLen / 2 - 0.12));
  s.add(new THREE.BoxGeometry(w * 0.4, 0.05, k.hoodLen * 0.4), '#8d9298', at(0, k.hood + 0.01, spec.halfL - k.hoodLen / 2 - 0.12));

  const cl = k.cabinTo - k.cabinFrom, cz = (k.cabinTo + k.cabinFrom) / 2, ch = k.height - k.hood;
  s.add(tapered(w * 0.92, ch, cl, k.taper, -cl * 0.03), glass, at(0, k.hood + ch / 2, cz), 0.06);
  // roof panel, in the body colour: from above, this IS the car
  s.add(new THREE.BoxGeometry(w * 0.9 * k.taper, 0.07, cl * k.taper * 0.94, 2, 1, 4), color, at(0, k.height + 0.02, cz - cl * 0.03), 0.045);
  // pillars
  for (const sx of [-1, 1]) s.add(new THREE.BoxGeometry(0.07, ch * 1.02, 0.12), color, at(sx * w * 0.43, k.hood + ch / 2, cz, 0, 0, sx * (1 - k.taper) * 0.55));

  if (spec.id === 'sportiva') {
    for (const sx of [-0.2, 0.2]) {
      s.add(new THREE.BoxGeometry(0.2, 0.02, cl * k.taper * 0.9), trim, at(sx, k.height + 0.065, cz - cl * 0.03));
    }
    s.add(new THREE.BoxGeometry(w * 0.96, 0.07, 0.38), shade(color, 0.7), at(0, k.hood + 0.34, -spec.halfL + 0.25), 0.05);
    for (const sx of [-0.6, 0.6]) s.add(new THREE.BoxGeometry(0.07, 0.34, 0.2), dark, at(sx, k.hood + 0.16, -spec.halfL + 0.25));
  }
  if (k.rack) {
    for (const z of [-0.95, -0.35, 0.2]) s.add(new THREE.BoxGeometry(w * 0.62, 0.06, 0.07), dark, at(0, k.height + 0.13, z));
    s.add(new THREE.BoxGeometry(0.62, 0.24, 0.85), '#a9683c', at(0.08, k.height + 0.26, -0.45), 0.045);
  }
  if (spec.id === 'pattuglia') {
    // white and blue, as tradition and lazy witnesses demand
    s.add(new THREE.BoxGeometry(w * 0.72 * k.taper, 0.03, cl * k.taper * 0.7), '#1c4fa8', at(0, k.height + 0.07, cz - cl * 0.03));
    s.add(new THREE.BoxGeometry(w * 0.3, 0.03, k.hoodLen * 0.8), '#1c4fa8', at(0, k.hood + 0.09, spec.halfL - k.hoodLen / 2 - 0.12));
    for (const sx of [-1, 1]) s.add(new THREE.BoxGeometry(0.03, 0.26, l * 0.8), '#1c4fa8', at(sx * (spec.halfW + 0.015), 0.62, 0));
    s.add(new THREE.BoxGeometry(1.02, 0.08, 0.34), dark, at(0, k.height + 0.1, 0.05), 0.03);
  }
  if (spec.id === 'berlina') {
    // chrome where it matters: to the neighbours
    s.add(new THREE.BoxGeometry(w * 0.52, 0.18, 0.08), '#e6e2d6', at(0, k.hood - 0.18, spec.halfL + 0.01), 0.025);
    s.add(new THREE.BoxGeometry(w * 0.8, 0.05, 0.55), shade(color, 0.82), at(0, k.hood + 0.03, -spec.halfL + 0.42), 0.02);
  }
  if (spec.id === 'carro') {
    // the client rides on the roof, so that everybody can see how much you spent
    const wood = '#9a5a30', y = k.height + 0.08;
    for (const z of [-1.9, 0.1]) s.add(new THREE.BoxGeometry(w * 0.7, 0.07, 0.1), '#c9a24a', at(0, y, z));
    s.add(tapered(0.98, 0.42, 2.5, 0.82), wood, at(0, y + 0.26, -0.9), 0.06);
    s.add(new THREE.BoxGeometry(0.5, 0.05, 1.7), shade(wood, 1.25), at(0, y + 0.49, -0.9), 0.02);
    for (const sx of [-1, 1]) for (const z of [-1.7, -0.9, -0.1]) s.add(new THREE.BoxGeometry(0.06, 0.08, 0.32), '#e8c25a', at(sx * 0.51, y + 0.2, z));
    s.add(new THREE.TorusGeometry(0.36, 0.12, 6, 12).rotateX(-Math.PI / 2), '#3f7a45', at(0, y + 0.58, -1.45), 0.04);
    ['#f3efe2', '#d7443a', '#f3efe2', '#e0709a', '#f3efe2', '#d7443a'].forEach((c, i) => s.add(new THREE.IcosahedronGeometry(0.11, 0), c, at(Math.sin(i * 1.047) * 0.36, y + 0.7, -1.45 + Math.cos(i * 1.047) * 0.36)));
    for (const sx of [-1, 1]) s.add(new THREE.BoxGeometry(0.03, 0.05, l * 0.84), '#c9a24a', at(sx * (spec.halfW + 0.015), 0.74, 0));
  }
  if (spec.id === 'furgone') {
    // box body: windowless behind the seats, ribs on the roof
    s.add(new THREE.BoxGeometry(w, k.height - k.hood, 3.2, 3, 2, 6), color, at(0, k.hood + ch / 2, -0.9), T);
    for (let i = 0; i < 5; i++) s.add(new THREE.BoxGeometry(w * 0.86, 0.05, 0.09), shade(color, 0.78), at(0, k.height + 0.03, -2.2 + i * 0.65));
    s.add(new THREE.BoxGeometry(0.03, 0.4, 2.4), '#e59c2f', at(spec.halfW + 0.02, 1.1, -0.9)).add(new THREE.BoxGeometry(0.03, 0.4, 2.4), '#e59c2f', at(-spec.halfW - 0.02, 1.1, -0.9));
  }
  for (const sx of [-1, 1]) {
    s.add(new THREE.BoxGeometry(0.34, 0.2, 0.12), '#fff3b8', at(sx * (spec.halfW - 0.26), k.hood - 0.16, spec.halfL - 0.03), 0.035);
    s.add(new THREE.BoxGeometry(0.32, 0.16, 0.12), '#e3342b', at(sx * (spec.halfW - 0.24), k.hood - 0.16, -spec.halfL + 0.03), 0.035);
    s.add(new THREE.BoxGeometry(0.2, 0.14, 0.12), color, at(sx * (spec.halfW + 0.12), k.hood + 0.08, k.cabinTo - 0.25), 0.035);
  }
  return s;
}

type PartId = 'cofano' | 'davanti' | 'dietro';
/** Pieces that come off in a crash, in the order people lose them. */
function sculptPart(spec: VehicleSpec, color: string, id: PartId): Sculptor {
  const s = new Sculptor(), k = spec.shape, w = spec.halfW * 2;
  if (spec.id === 'notturna') return id === 'cofano' ? s.add(new THREE.BoxGeometry(1.12, 0.04, 0.85), color, at(0, -0.02, 0, 0.13), 0.03) : s.add(new THREE.BoxGeometry(1.62, 0.16, 0.16), '#2c2b36', at(0, -0.06, 0), 0.04);
  if (id !== 'cofano') return s.add(new THREE.BoxGeometry(w * 0.98, 0.2, 0.24), '#4a4552', at(0, 0, 0), 0.05);
  s.add(new THREE.BoxGeometry(w * 0.86, 0.05, k.hoodLen * 0.86), color, at(0, 0, 0), 0.04);
  if (spec.id === 'sportiva') for (const sx of [-0.2, 0.2]) s.add(new THREE.BoxGeometry(0.2, 0.02, k.hoodLen * 0.86), '#f6ead0', at(sx, 0.035, 0));
  return s;
}
const partHome = (spec: VehicleSpec, id: PartId): [number, number, number] => id === 'cofano'
  ? [0, spec.shape.hood + 0.045, spec.halfL - spec.shape.hoodLen / 2 - 0.12] : [0, 0.44, (id === 'davanti' ? 1 : -1) * (spec.halfL - 0.08)];

const bodyCache = new Map<string, ReturnType<Sculptor['bake']>>();
const wheelCache = new Map<number, ReturnType<Sculptor['bake']>>();

export class VehicleMesh {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private wheels: { pivot: THREE.Group; spin: THREE.Group; front: boolean }[] = [];
  private brakeLights: THREE.Mesh[] = [];
  private beacons: THREE.Mesh[] = [];
  private roll = 0;
  private pitch = 0;
  private lastF = 0;
  private skin: { geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array | null }[] = [];
  private parts = new Map<PartId, THREE.Group>();
  private generation = 0;
  private charred = false;
  private zones = { davanti: 0, dietro: 0 };
  constructor(private spec: VehicleSpec, private color: string) {
    const key = `${spec.id}|${color}`;
    const geo = bodyCache.get(key) ?? bodyCache.set(key, sculptBody(spec, color).bake()).get(key)!;
    // Each car owns its sheet metal: dents are moved vertices.
    const own = geo.body.clone(), shell = geo.shell!.clone();
    const m = new THREE.Mesh(own, paint);
    m.castShadow = m.receiveShadow = true;
    this.body.add(m, new THREE.Mesh(shell, ink));
    this.skin = [
      { geo: own, pos: (own.getAttribute('position').array as Float32Array).slice(), col: (own.getAttribute('color').array as Float32Array).slice() },
      { geo: shell, pos: (shell.getAttribute('position').array as Float32Array).slice(), col: null },
    ];
    for (const id of ['cofano', 'davanti', 'dietro'] as const) {
      const g = sculptPart(spec, color, id).mesh();
      g.position.set(...partHome(spec, id));
      this.parts.set(id, g);
      this.body.add(g);
    }
    const lit = new THREE.MeshBasicMaterial({ color: 0xff5a4a });
    for (const sx of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.2), lit);
      b.position.set(sx * (spec.halfW - 0.24), spec.shape.hood - 0.14, -spec.halfL + 0.0);
      b.visible = false;
      this.brakeLights.push(b);
      this.body.add(b);
    }
    if (spec.police) for (const sx of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.2, 8), new THREE.MeshBasicMaterial({ color: 0x2a6bff }));
      b.position.set(sx * 0.34, spec.shape.height + 0.23, 0.05);
      this.beacons.push(b);
      this.body.add(b);
    }
    this.root.add(this.body);
    const r = spec.shape.wheelR;
    const wg = wheelCache.get(r) ?? wheelCache.set(r, new Sculptor()
      .add(new THREE.CylinderGeometry(r, r, 0.26, 12).rotateZ(Math.PI / 2), '#2b2833', at(0, 0, 0), 0.04)
      .add(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.28, 6).rotateZ(Math.PI / 2), '#e8dfc8').bake()).get(r)!;
    for (const front of [true, false]) for (const sx of [-1, 1]) {
      const pivot = new THREE.Group(), spin = new THREE.Group();
      spin.add(new THREE.Mesh(wg.body, paint), new THREE.Mesh(wg.shell!, ink));
      pivot.position.set(sx * (spec.halfW - 0.06), r, (front ? 1 : -1) * spec.halfL * 0.62);
      pivot.add(spin);
      this.root.add(pivot);
      this.wheels.push({ pivot, spin, front });
    }
  }
  /** Crumple the bodywork around a contact point (vehicle axes: right, forward). Returns the parts that let go. */
  dent(r: number, f: number, dr: number, df: number, power: number): THREE.Group[] {
    const R = 0.7 + power * 1.1, deep = 0.12 + power * 0.42, MAX = 0.62;
    // model axes: +x is the car's left, so "right" flips sign
    const cx = -r, cz = f, dx = -dr, dz = df;
    for (const s of this.skin) {
      const a = s.geo.getAttribute('position').array as Float32Array;
      for (let i = 0; i < a.length; i += 3) {
        const d = Math.hypot(s.pos[i] - cx, s.pos[i + 2] - cz);
        if (d > R) continue;
        // jitter from the pristine position, so vertices that share a corner move together and nothing tears
        const n = Math.sin(Math.round(s.pos[i] * 9) * 12.9 + Math.round(s.pos[i + 1] * 9) * 4.1 + Math.round(s.pos[i + 2] * 9) * 78.2);
        const k = (1 - (d / R) ** 2) * deep * (1 + n * 0.35);
        const x = a[i] - s.pos[i] + dx * k, z = a[i + 2] - s.pos[i + 2] + dz * k, len = Math.hypot(x, z) || 1, cap = Math.min(1, MAX / len);
        a[i] = s.pos[i] + x * cap; a[i + 2] = s.pos[i + 2] + z * cap;
        a[i + 1] += n * k * 0.14;
      }
      s.geo.getAttribute('position').needsUpdate = true;
      if (s.col) s.geo.computeVertexNormals();
    }
    const lost: THREE.Group[] = [];
    const drop = (id: PartId) => { const g = this.parts.get(id)!; if (g.visible) { g.visible = false; lost.push(g); } };
    if (Math.abs(f) > this.spec.halfL * 0.45) {
      const end = f > 0 ? 'davanti' : 'dietro';
      this.zones[end] += power;
      if (this.zones[end] > 0.65) drop(end);
      if (this.zones.davanti > 1.35) drop('cofano');
      // until it goes, the bonnet pops up a little more each time
      this.parts.get('cofano')!.rotation.x = -Math.min(0.5, this.zones.davanti * 0.32);
      const push = Math.min(0.3, this.zones[end] * 0.25);
      this.parts.get(end)!.position.z = partHome(this.spec, end)[2] - Math.sign(f) * push;
      this.parts.get(end)!.rotation.z = Math.sign(r || 1) * push * 0.6;
    }
    return lost;
  }
  private char() {
    this.charred = true;
    const c = this.skin[0].geo.getAttribute('color'), a = c.array as Float32Array;
    // soot is grey: keep only a whisper of the original paint
    for (let i = 0; i < a.length; i += 3) { const l = (a[i] + a[i + 1] + a[i + 2]) / 3; for (let k = 0; k < 3; k++) a[i + k] = l * 0.05 + a[i + k] * 0.012 + 0.011; }
    c.needsUpdate = true;
    for (const g of this.parts.values()) g.visible = false;
  }
  /** New colour, same metal: the shapes don't depend on the paint, so only the vertex colours change. */
  private repaint(color: string) {
    this.color = color;
    const key = `${this.spec.id}|${color}`;
    const geo = bodyCache.get(key) ?? bodyCache.set(key, sculptBody(this.spec, color).bake()).get(key)!;
    this.skin[0].col = (geo.body.getAttribute('color').array as Float32Array).slice();
    for (const [id, g] of this.parts) {
      const c = (g.children[0] as THREE.Mesh).geometry.getAttribute('color');
      (c.array as Float32Array).set(sculptPart(this.spec, color, id).bake().body.getAttribute('color').array as Float32Array);
      c.needsUpdate = true;
    }
  }
  private restore() {
    for (const s of this.skin) {
      (s.geo.getAttribute('position').array as Float32Array).set(s.pos);
      s.geo.getAttribute('position').needsUpdate = true;
      if (s.col) { (s.geo.getAttribute('color').array as Float32Array).set(s.col); s.geo.getAttribute('color').needsUpdate = true; s.geo.computeVertexNormals(); }
    }
    for (const [id, g] of this.parts) { g.visible = true; g.position.set(...partHome(this.spec, id)); g.rotation.set(0, 0, 0); }
    this.zones = { davanti: 0, dietro: 0 };
    this.charred = false;
  }
  /** Own sheet metal goes back to the scrapyard; shared shapes stay. */
  dispose() { for (const k of this.skin) k.geo.dispose(); }
  update(v: Vehicle, x: number, z: number, h: number, dt: number, siren = 0) {
    this.root.visible = v.active;
    if (!v.active) return;
    this.beacons.forEach((b, i) => {
      const on = siren > 0 && Math.floor(siren * 5) % 2 === i;
      (b.material as THREE.MeshBasicMaterial).color.setHex(on ? 0xbfe0ff : siren > 0 ? 0x1f5cff : 0x2b4f9c);
      b.scale.setScalar(on ? 1.5 : 1);
    });
    if (v.color !== this.color) { this.repaint(v.color); this.generation = -1; }
    if (v.generation !== this.generation) { this.generation = v.generation; this.restore(); }
    if (v.wreck > 0 && !this.charred) this.char();
    this.root.position.set(x, v.sinking > 0 ? -v.sinking * 1.1 : 0, z);
    this.root.rotation.set(v.sinking > 0 ? Math.min(0.5, v.sinking * 0.35) : 0, h, 0, 'YXZ');
    this.root.visible = v.sinking < 2.6;
    const vF = v.vx * Math.sin(v.h) + v.vz * Math.cos(v.h);
    const speed = Math.hypot(v.vx, v.vz);
    const acc = dt > 0 ? (vF - this.lastF) / dt : 0;
    this.lastF = vF;
    const k = Math.min(1, dt * 7);
    this.roll += (Math.max(-0.11, Math.min(0.11, v.yaw * speed * 0.0062)) - this.roll) * k;
    this.pitch += (Math.max(-0.05, Math.min(0.05, -acc * 0.0026)) - this.pitch) * k;
    this.body.rotation.set(this.pitch, 0, this.roll);
    this.body.position.y = v.wreck > 0 ? -0.14 : 0;
    for (const w of this.wheels) {
      if (w.front) w.pivot.rotation.y = -v.steer * 0.5;
      w.spin.rotation.x += vF * dt * 2.6;
    }
    for (const b of this.brakeLights) b.visible = v.braking;
  }
}
