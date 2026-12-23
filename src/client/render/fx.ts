import * as THREE from 'three';
import { gradientMap } from './toon';

interface Puff { life: number; rate: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; g: number; size: number; grow: number }

/** One instanced pool per look: smoke, sparks, splashes. No allocation after start-up. */
class Puffs {
  readonly mesh: THREE.InstancedMesh;
  private list: Puff[];
  private next = 0;
  private m = new THREE.Matrix4();
  constructor(n: number, color: number, geo: THREE.BufferGeometry) {
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshToonMaterial({ color, gradientMap, emissive: color, emissiveIntensity: 0.35 }), n);
    this.mesh.frustumCulled = false;
    this.list = Array.from({ length: n }, () => ({ life: 0, rate: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, size: 0, grow: 0 }));
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
  }
  emit(p: Partial<Puff>) {
    Object.assign(this.list[this.next], { life: 1, rate: 1, y: 0.2, vx: 0, vy: 0, vz: 0, g: 0, size: 0.4, grow: 1 }, p);
    this.next = (this.next + 1) % this.list.length;
  }
  update(dt: number) {
    this.list.forEach((p, i) => {
      if (p.life <= 0) return;
      p.life = Math.max(0, p.life - dt * p.rate);
      p.vy -= p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      // opaque puffs that swell and then shrink away: no sorting, no transparency, more cartoon
      const s = p.size * (1 + (1 - p.life) * p.grow) * Math.min(1, p.life * 2.5);
      this.mesh.setMatrixAt(i, this.m.makeScale(s, s, s).setPosition(p.x, p.y, p.z));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const rnd = (a: number) => (Math.random() - 0.5) * 2 * a; // cosmetic only: never touches the simulation

export class Effects {
  readonly group = new THREE.Group();
  private smoke = new Puffs(120, 0xf3ecdc, new THREE.IcosahedronGeometry(1, 1));
  private sparks = new Puffs(60, 0xffc93c, new THREE.BoxGeometry(1, 0.35, 0.35));
  private drops = new Puffs(80, 0xbdeef5, new THREE.IcosahedronGeometry(1, 0));
  private soot = new Puffs(90, 0x3a3540, new THREE.IcosahedronGeometry(1, 1));
  private fire = new Puffs(260, 0xff8a1f, new THREE.IcosahedronGeometry(1, 0));
  private glow = new Puffs(200, 0xffe45c, new THREE.IcosahedronGeometry(1, 0));
  private debris: { o: THREE.Object3D; vx: number; vy: number; vz: number; rx: number; rz: number; life: number }[] = [];
  private skid: THREE.Mesh;
  private skidPos: THREE.BufferAttribute;
  private skidNext = 0;
  private last = new Map<number, [number, number, number, number]>();
  constructor(private maxSkids = 1500) {
    const g = new THREE.BufferGeometry();
    this.skidPos = new THREE.BufferAttribute(new Float32Array(maxSkids * 18), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.skidPos);
    this.skid = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x24202a, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.skid.frustumCulled = false;
    this.group.add(this.smoke.mesh, this.sparks.mesh, this.drops.mesh, this.soot.mesh, this.fire.mesh, this.glow.mesh, this.skid);
  }
  /** Call every frame for each tyre; `on` false lifts the pen. */
  tyre(id: number, x: number, z: number, on: boolean) {
    const p = this.last.get(id);
    if (!on) { if (p) this.last.delete(id); return; }
    if (!p) { this.last.set(id, [x, z, 0, 0]); return; }
    const dx = x - p[0], dz = z - p[1], d = Math.hypot(dx, dz);
    if (d < 0.35) return;
    if (d < 4) {
      const nx = (-dz / d) * 0.12, nz = (dx / d) * 0.12, y = 0.03;
      const ox = p[2] || nx, oz = p[3] || nz;
      const a = [p[0] + ox, y, p[1] + oz], b = [p[0] - ox, y, p[1] - oz], c = [x - nx, y, z - nz], e = [x + nx, y, z + nz];
      (this.skidPos.array as Float32Array).set([...a, ...c, ...b, ...a, ...e, ...c], this.skidNext * 18);
      this.skidPos.addUpdateRange(this.skidNext * 18, 18);
      this.skidPos.needsUpdate = true;
      this.skidNext = (this.skidNext + 1) % this.maxSkids;
      this.last.set(id, [x, z, nx, nz]);
    } else this.last.set(id, [x, z, 0, 0]);
  }
  drift(x: number, z: number, vx: number, vz: number) {
    this.smoke.emit({ x: x + rnd(0.2), z: z + rnd(0.2), vx: vx * 0.15 + rnd(0.6), vy: 0.8 + Math.random(), vz: vz * 0.15 + rnd(0.6), size: 0.22 + Math.random() * 0.16, grow: 2.2, rate: 1.7 });
  }
  impact(x: number, z: number, power: number) {
    for (let i = 0; i < 3 + power * 12; i++) this.sparks.emit({ x, y: 0.6, z, vx: rnd(4 + power * 8), vy: 2 + Math.random() * 4, vz: rnd(4 + power * 8), g: 14, size: 0.12 + Math.random() * 0.12, grow: 0, rate: 1.9 });
    if (power > 0.3) for (let i = 0; i < 6; i++) this.smoke.emit({ x, y: 0.5, z, vx: rnd(3), vy: 1.5, vz: rnd(3), size: 0.4, grow: 1.6, rate: 1.6 });
  }
  splash(x: number, z: number) {
    for (let i = 0; i < 34; i++) this.drops.emit({ x: x + rnd(1), y: -0.8, z: z + rnd(1), vx: rnd(5), vy: 4 + Math.random() * 6, vz: rnd(5), g: 13, size: 0.18 + Math.random() * 0.3, grow: 0.4, rate: 0.9 });
  }
  /** Engine smoke: pale while it's a warning, dark when it's a promise. */
  engine(x: number, z: number, y: number, damage: number) {
    (damage > 0.72 ? this.soot : this.smoke).emit({ x: x + rnd(0.25), y, z: z + rnd(0.25), vx: rnd(0.4), vy: 1.6 + Math.random(), vz: rnd(0.4), size: 0.2 + damage * 0.2, grow: 2.4, rate: 0.9 });
  }
  flames(x: number, z: number, y: number, size: number) {
    this.fire.emit({ x: x + rnd(0.7), y, z: z + rnd(0.7), vx: rnd(0.5), vy: 2.4 + Math.random() * 2, vz: rnd(0.5), size: size * (0.28 + Math.random() * 0.2), grow: 0.5, rate: 1.9 });
    if (Math.random() < 0.4) this.glow.emit({ x: x + rnd(0.4), y, z: z + rnd(0.4), vy: 2, size: size * 0.24, grow: 0.3, rate: 2.6 });
  }
  explosion(x: number, z: number) {
    for (let i = 0; i < 46; i++) this.fire.emit({ x: x + rnd(1), y: 0.6, z: z + rnd(1), vx: rnd(9), vy: 2 + Math.random() * 9, vz: rnd(9), g: 5, size: 0.6 + Math.random() * 0.8, grow: 1, rate: 1.3 });
    for (let i = 0; i < 18; i++) this.glow.emit({ x, y: 0.8, z, vx: rnd(6), vy: 2 + Math.random() * 6, vz: rnd(6), size: 0.8, grow: 0.8, rate: 2.2 });
    for (let i = 0; i < 26; i++) this.soot.emit({ x: x + rnd(1.5), y: 1, z: z + rnd(1.5), vx: rnd(3.5), vy: 3 + Math.random() * 5, vz: rnd(3.5), size: 0.7 + Math.random() * 0.5, grow: 2, rate: 0.55 });
    this.impact(x, z, 1);
  }
  /** Bodywork that has parted ways with its car: bounces, settles, vanishes after a while. */
  shed(part: THREE.Object3D, vx: number, vz: number) {
    part.updateWorldMatrix(true, false);
    const o = part.clone();
    o.visible = true;
    part.matrixWorld.decompose(o.position, o.quaternion, o.scale);
    this.group.add(o);
    this.debris.push({ o, vx: vx * 0.7 + rnd(4), vy: 3 + Math.random() * 3, vz: vz * 0.7 + rnd(4), rx: rnd(7), rz: rnd(7), life: 25 });
    if (this.debris.length > 24) this.group.remove(this.debris.shift()!.o);
  }
  update(dt: number) {
    for (const p of [this.smoke, this.sparks, this.drops, this.soot, this.fire, this.glow]) p.update(dt);
    this.debris = this.debris.filter((d) => {
      d.life -= dt;
      if (d.life <= 0) { this.group.remove(d.o); return false; }
      if (d.vy === 0 && d.o.position.y <= 0.08) return true;
      d.vy -= 16 * dt;
      d.o.position.x += d.vx * dt; d.o.position.y += d.vy * dt; d.o.position.z += d.vz * dt;
      d.o.rotation.x += d.rx * dt; d.o.rotation.z += d.rz * dt;
      if (d.o.position.y < 0.08) {
        d.o.position.y = 0.08;
        d.vx *= 0.45; d.vz *= 0.45; d.rx *= 0.4; d.rz *= 0.4;
        d.vy = d.vy < -1.5 ? -d.vy * 0.35 : 0;
        if (d.vy === 0) { d.o.rotation.x = 0; d.o.rotation.z = 0; }
      }
      return true;
    });
  }
}
