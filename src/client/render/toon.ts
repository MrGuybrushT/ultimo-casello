import * as THREE from 'three';

export const INK = 0x1b1722;

/**
 * Three visible bands. The ramp is sampled at dot(N,L)*0.5+0.5, so the first half is "facing away": zero there
 * leaves only ambient light, and the shadow map can't draw acne on walls the sun never touches.
 */
export const gradientMap = (() => {
  const tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 130, 205, 255]), 6, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
})();

/** One material for everything painted, one for every outline: colour lives in the vertices, so geometry can be merged. */
export const paint = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap });
export const ink = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
/** Same ink, for things nailed to the ground: opens wider, or the inside of the outline would hang in the hole like a black curtain. */
export const propInk = ink.clone();
/** Houses and trees: on top of the holes around cars, they open wherever they hide the street ahead. */
export const wallPaint = paint.clone();
export const wallInk = ink.clone();

/**
 * Buildings are merged by the hundred, so they can't fade one by one. Instead every fragment asks whether it stands
 * between the camera and a car worth seeing, and if so its pixels step aside, with a dithered rim. xyz = car, w = radius of the hole.
 * Only cars the server has shown us are ever in this list.
 */
export const holes = { list: Array.from({ length: 10 }, () => new THREE.Vector4(0, 0, 0, 0)), toCamera: new THREE.Vector3(0, 1, 0) };

/**
 * The street ahead. Everything on one pixel stands over the same spot of ground, so one question is enough for the whole
 * stack: is that spot tarmac, and is it where the car is going? `map` is the city seen as tarmac or not, `from`..`to` the
 * stretch that matters, `reach` how far to its sides. It reveals the street, never who is on it: that's up to the server.
 */
export const street = {
  map: { value: null as THREE.Texture | null }, size: { value: new THREE.Vector2(1, 1) },
  from: { value: new THREE.Vector2() }, to: { value: new THREE.Vector2() }, reach: { value: new THREE.Vector2(0, 0) },
};
export function paveStreet(ground: string[], cell: number) {
  const h = ground.length, w = ground[0].length, data = new Uint8Array(w * h);
  ground.forEach((row, y) => { for (let x = 0; x < w; x++) data[y * w + x] = row[x] === '#' ? 255 : 0; });
  const t = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  street.map.value?.dispose();
  street.map.value = t; street.size.value.set(w * cell, h * cell);
}
const BAYER = `float bayer() {
        ivec2 g = ivec2(gl_FragCoord.xy) % 4;
        int a = g.x ^ g.y;
        return float(((a & 1) << 3) | ((g.y & 1) << 2) | (a & 2) | (g.y >> 1)) / 16.;
      }`;
for (const m of [paint, ink, propInk, wallPaint, wallInk]) {
  const fixed = m === propInk || m === wallInk, wall = m === wallPaint || m === wallInk;
  m.customProgramCacheKey = () => `${fixed ? 'fisso' : 'cosa'}${wall ? '-muro' : ''}`; // three compares the source of the hook, not what it closes over
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHoles = { value: holes.list };
    sh.uniforms.uToCamera = { value: holes.toCamera };
    if (wall) Object.assign(sh.uniforms, { uRoad: street.map, uRoadSize: street.size, uFrom: street.from, uTo: street.to, uReach: street.reach });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <project_vertex>', `#include <project_vertex>
      vec4 at4 = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        at4 = instanceMatrix * at4;
      #endif
      vAt = (modelMatrix * at4).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vAt; uniform vec4 uHoles[10]; uniform vec3 uToCamera;
      ${wall ? 'uniform sampler2D uRoad; uniform vec2 uRoadSize, uFrom, uTo, uReach;' : ''}
      ${BAYER}`).replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      ${wall ? `if (vAt.y > 1. && uReach.x > 0.) {
        vec2 spot = vAt.xz - uToCamera.xz * (vAt.y / uToCamera.y), way = uTo - uFrom;
        float k = clamp(dot(spot - uFrom, way) / max(dot(way, way), .01), 0., 1.), off = length(spot - uFrom - way * k) / mix(uReach.x, uReach.y, k);
        // a third of a cell of slack: the kerb and a strip of pavement come along
        if (off < 1. && texture2D(uRoad, spot / uRoadSize).r > .35 && bayer() >= smoothstep(.8, 1., off)) discard;
      }` : ''}
      if (vAt.y > ${fixed ? '.05' : '1.'}) for (int i = 0; i < 10; i++) {
        if (uHoles[i].w <= 0.) continue;
        vec3 q = vAt - uHoles[i].xyz; float s = dot(q, uToCamera);
        if (s < ${fixed ? '-6.' : '2.6'}) continue;
        float d = length(q - s * uToCamera) / uHoles[i].w;
        if (d > 1.) continue;
        if (bayer() >= smoothstep(.62, 1., d)) discard;
      }`);
  };
}

/** Averaged normals per unique position, so an inflated copy doesn't crack open on hard edges (boxes!). */
export function smoothNormals(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.computeVertexNormals();
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const acc = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const v = acc.get(k) ?? acc.set(k, new THREE.Vector3()).get(k)!;
    v.x += nor.getX(i); v.y += nor.getY(i); v.z += nor.getZ(i);
  }
  for (let i = 0; i < pos.count; i++) {
    const v = acc.get(key(i))!.clone().normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

type V3 = [number, number, number];
const colorCache = new Map<string | number, THREE.Color>();
const col = (c: string | number) => colorCache.get(c) ?? colorCache.set(c, new THREE.Color(c)).get(c)!;
/** Lighten (>1) or darken (<1) a colour. */
export const shade = (c: string | number, k: number) => {
  const r = new THREE.Color(c).multiplyScalar(k);
  return `#${r.getHexString()}`;
};

/** Accumulates flat-shaded coloured triangles plus their outline shell, then bakes two geometries. */
export class Sculptor {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private o: number[] = [];
  get empty() { return this.p.length === 0; }

  tri(a: V3, b: V3, d: V3, color: string | number) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const k = col(color);
    this.p.push(...a, ...b, ...d);
    for (let i = 0; i < 3; i++) { this.n.push(nx, ny, nz); this.c.push(k.r, k.g, k.b); }
  }
  /** Counter-clockwise seen from the front. */
  quad(a: V3, b: V3, d: V3, e: V3, color: string | number) { this.tri(a, b, d, color); this.tri(a, d, e, color); }
  /** Horizontal rectangle facing up. */
  flat(x0: number, z0: number, x1: number, z1: number, y: number, color: string | number) {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color);
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string | number, outline = 0, top?: string | number) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
    this.flat(x0, z0, x1, z1, y1, top ?? color);
    if (outline) this.shellBox(x0, y0, z0, x1, y1, z1, outline);
  }
  shellBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t: number) {
    const s = new Sculptor();
    s.box(x0 - t, y0, z0 - t, x1 + t, y1 + t, z1 + t, 0);
    this.o.push(...s.p);
  }
  shellFrom(s: Sculptor) { this.o.push(...s.p); }
  /** Any Three.js geometry, coloured and placed, with an inflated shell for the outline. */
  add(geo: THREE.BufferGeometry, color: string | number, m = new THREE.Matrix4(), outline = 0) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
    g.computeVertexNormals();
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), k = col(color);
    for (let i = 0; i < pos.count; i++) {
      this.p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.c.push(k.r, k.g, k.b);
    }
    if (outline) {
      const s = smoothNormals(g), sp = s.getAttribute('position'), sn = s.getAttribute('normal');
      for (let i = 0; i < sp.count; i++) this.o.push(sp.getX(i) + sn.getX(i) * outline, sp.getY(i) + sn.getY(i) * outline, sp.getZ(i) + sn.getZ(i) * outline);
    }
    return this;
  }
  bake(): { body: THREE.BufferGeometry; shell: THREE.BufferGeometry | null } {
    const body = new THREE.BufferGeometry();
    body.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    body.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    body.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    let shell: THREE.BufferGeometry | null = null;
    if (this.o.length) {
      shell = new THREE.BufferGeometry();
      shell.setAttribute('position', new THREE.Float32BufferAttribute(this.o, 3));
    }
    return { body, shell };
  }
  /** Painted mesh plus outline, ready for the scene. */
  mesh(shadows = true, skin: THREE.Material = paint, outline: THREE.Material = ink): THREE.Group {
    const { body, shell } = this.bake();
    const g = new THREE.Group();
    const m = new THREE.Mesh(body, skin);
    m.castShadow = shadows; m.receiveShadow = true;
    g.add(m);
    if (shell) g.add(new THREE.Mesh(shell, outline));
    return g;
  }
}

export const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
