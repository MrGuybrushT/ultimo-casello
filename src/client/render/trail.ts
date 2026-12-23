import * as THREE from 'three';
import type { Step } from '../route';

/** Shown from here to there along the way, in metres: under the bumper nobody looks, and beyond a screenful it's noise. */
const FROM = 9, TO = 95, MANY = 24;

/** Arrows painted on the street, one every cell, for a driver who has better things to do than read a map. */
export class Trail {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private at = new THREE.Vector3();
  private size = new THREE.Vector3();
  constructor() {
    const s = new THREE.Shape([[0, 2], [1.7, 0], [1.7, -1.3], [0, 0.7], [-1.7, -1.3], [-1.7, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
    // drawn over everything: the way matters most exactly where a roof hides it
    const paint = new THREE.MeshBasicMaterial({ color: 0x59d0ff, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).rotateY(Math.PI), paint, MANY);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.count = 0;
  }
  update(way: Step[], me: { x: number; z: number }, clock: number) {
    let n = 0;
    for (let i = 0; i < way.length && n < MANY; i++) {
      const p = way[i], d = Math.hypot(p.x - me.x, p.z - me.z);
      if (d < FROM || (i < 2 && d < FROM + 3)) continue;
      if (d > TO) break;
      // they stand still, a wave of light runs along them
      const k = Math.min(1, (d - FROM) / 6, (TO - d) / 12) * (1 + 0.22 * Math.max(0, Math.sin(clock * 7 - i * 0.9)));
      this.m.compose(this.at.set(p.x, 0.1, p.z), this.q.setFromAxisAngle(UP, p.h), this.size.setScalar(Math.max(0.01, k)));
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const UP = new THREE.Vector3(0, 1, 0);
