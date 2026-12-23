import * as THREE from 'three';
import type { City } from '../../shared/citymap';
import { clamp } from '../../shared/geom';
import type { Debris } from '../debris';
import { BlockMeshes } from './blocks';
import { CityMeshes, PropMeshes, SignalMeshes, waterMaterial } from './city';
import { Effects } from './fx';
import { holes, paveStreet, street } from './toon';

/** Isometric in spirit, 50 degrees in practice: at the textbook 35 a two-storey house hides the whole street behind it. */
const PITCH = (50 * Math.PI) / 180, AZIMUTH = Math.PI / 4;
/** Metres of screen height, before foreshortening: close when parked, wider at `fast` m/s, so at top speed there are still two seconds of street ahead. */
const TALL = { still: 44, moving: 58, fast: 34 };
/** The speed the zoom believes in climbs with the car but falls this slowly (m/s each second): braking for a corner is not a reason to zoom in. */
const FORGET = 4;
/** Narrower windows than this widen the picture instead of cropping the street. */
const MIN_ASPECT = 1.4;
const LEAD = 0.95, LEAD_MAX = 23;
/** Heading that points to the top of the screen. */
export const UP = AZIMUTH - Math.PI;
const BACK = new THREE.Vector3(Math.sin(AZIMUTH) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(AZIMUTH) * Math.cos(PITCH));

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 700);
  readonly fx = new Effects();
  readonly blocks = new BlockMeshes();
  readonly renderer: THREE.WebGLRenderer;
  private sun = new THREE.DirectionalLight(0xffedc8, 2.3);
  private cityMeshes = new CityMeshes();
  private props: PropMeshes | null = null;
  private signals: SignalMeshes | null = null;
  private city: City | null = null;
  private focus = new THREE.Vector3();
  private lead = new THREE.Vector2();
  private way = new THREE.Vector2();
  private shake = 0;
  private slow = 0;
  private ratio = Math.min(2, devicePixelRatio);
  private pace = 0;
  private tall = TALL.still;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0xf6cfa0);
    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x9a90b4, 1.7), this.sun, this.sun.target, this.cityMeshes.group, this.fx.group, this.blocks.group);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.08;
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -96; c.right = c.top = 96; c.near = 1; c.far = 340;
    holes.toCamera.copy(BACK);
    addEventListener('resize', () => this.resize());
    this.resize();
  }
  private resize() {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.frame();
  }

  private frame() {
    const aspect = innerWidth / innerHeight, half = (this.tall / 2) * Math.max(1, MIN_ASPECT / aspect), w = half * aspect;
    Object.assign(this.camera, { left: -w, right: w, top: half, bottom: -half });
    this.camera.updateProjectionMatrix();
  }

  load(city: City, debris: Debris) {
    if (this.city !== city) {
      this.cityMeshes.update(city);
      paveStreet(city.file.ground, city.file.cell);
      if (this.signals) this.scene.remove(this.signals.group);
      this.signals = new SignalMeshes(city);
      this.scene.add(this.signals.group);
      this.city = city;
    }
    if (this.props) this.scene.remove(this.props.group);
    this.props = new PropMeshes(debris.props);
    this.scene.add(this.props.group);
    this.blocks.clear();
  }
  /** Straight to the point: new match, new car, new street. */
  cut(x: number, z: number) { this.focus.set(x, 0, z); this.lead.set(0, 0); this.way.set(0, 0); }
  bump(power: number) { this.shake = Math.min(1.4, this.shake + power); }

  follow(x: number, z: number, vx: number, vz: number, h: number, dt: number) {
    const k = 1 - Math.exp(-2 * dt), v = Math.hypot(vx, vz), s = v > 0 ? Math.min(LEAD, LEAD_MAX / v) : 0;
    this.lead.x += (vx * s - this.lead.x) * k; this.lead.y += (vz * s - this.lead.y) * k;
    // the street kept in sight: long the way the car goes, short when it stands, wide enough to see who comes from the side
    const long = 16 + Math.min(v * 1.9, 52), dx = v > 3 ? vx / v : Math.sin(h), dz = v > 3 ? vz / v : Math.cos(h), t = 1 - Math.exp(-5 * dt);
    this.way.x += (dx * long - this.way.x) * t; this.way.y += (dz * long - this.way.y) * t;
    street.from.value.set(x - dx * 4, z - dz * 4); street.to.value.set(x + this.way.x, z + this.way.y); street.reach.value.set(15, 21);
    this.pace = Math.max(v, this.pace - FORGET * dt);
    this.tall += (TALL.still + (TALL.moving - TALL.still) * Math.min(1, this.pace / TALL.fast) - this.tall) * (1 - Math.exp(-1.2 * dt));
    this.frame();
    this.shake *= Math.exp(-7 * dt);
    const j = () => (Math.random() - 0.5) * this.shake;
    this.focus.set(x + this.lead.x + j(), 0, z + this.lead.y + j());
    this.camera.position.copy(this.focus).addScaledVector(BACK, 260);
    this.camera.lookAt(this.focus);
    this.camera.updateMatrixWorld();
    const texel = 192 / 2048, tx = Math.round(this.focus.x / texel) * texel, tz = Math.round(this.focus.z / texel) * texel;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + 84, 120, tz - 34);
  }
  /** Where a spot on the ground falls on the page, in CSS pixels. */
  project(x: number, z: number): [number, number] {
    const p = new THREE.Vector3(x, 0, z).project(this.camera);
    return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
  }
  /** Cars that deserve a hole in whatever stands before them. */
  reveal(cars: { x: number; z: number }[]) { holes.list.forEach((h, i) => { const c = cars[i]; if (c) h.set(c.x, 0.7, c.z, i ? 5 : 7.5); else h.w = 0; }); }

  render(debris: Debris, tick: number, clock: number, dt: number, lifted?: Set<number>) {
    this.props?.update(debris.props);
    this.signals?.update(debris.props, tick);
    this.blocks.update(dt, lifted);
    this.fx.update(dt);
    waterMaterial.uniforms.t.value = clock;
    this.renderer.render(this.scene, this.camera);
    // a tired graphics card gets fewer pixels, not a lecture
    this.slow = clamp(this.slow + (dt > 0.024 ? 1 : -1.5), 0, 90);
    if (this.slow >= 90 && this.ratio > 0.75) { this.ratio = Math.max(0.75, this.ratio * 0.8); this.slow = 0; this.resize(); }
  }
}
