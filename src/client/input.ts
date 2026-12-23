import { clamp, wrapAngle } from '../shared/geom';
import { NO_INPUT, type Input } from '../shared/phys';

const HELD: Record<string, string> = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'handbrake', KeyE: 'action', Enter: 'action', KeyR: 'reset', KeyH: 'horn' };
export type UiKey = 'mute' | 'map' | 'style' | 'stats';
const UI: Record<string, UiKey> = { KeyM: 'mute', Tab: 'map', KeyV: 'style', F3: 'stats' };

/** Keyboard and gamepad. Two ways to steer: like a car, or by pointing where you want to go on the screen. */
export class Controls {
  private held = new Set<string>();
  private padPrev: boolean[] = [];
  usingPad = false;
  /** 'punta': left stick or arrows are a direction on the screen, the car sorts out the wheel. */
  style: 'sterzo' | 'punta' = 'sterzo';
  constructor(private onUi: (k: UiKey) => void, private driving: () => boolean) {
    addEventListener('keydown', (e) => {
      if (!this.driving()) return;
      const ui = UI[e.code], a = HELD[e.code];
      if (ui || a) e.preventDefault();
      if (ui && !e.repeat) onUi(ui);
      if (a) { this.usingPad = false; this.held.add(a); }
    });
    addEventListener('keyup', (e) => { const a = HELD[e.code]; if (a) this.held.delete(a); });
    addEventListener('blur', () => this.held.clear());
  }
  /** `up`: heading that points to the top of the screen. */
  read(car: { h: number; vx: number; vz: number } | null, up: number): Input {
    const k = (n: string) => (this.held.has(n) ? 1 : 0);
    let x = k('right') - k('left'), y = k('up') - k('down'), throttle = k('up'), brake = k('down');
    let handbrake = !!k('handbrake'), action = !!k('action'), reset = !!k('reset'), horn = !!k('horn'), trigger = 0;
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (pad) {
      const dz = (v: number) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86), b = (i: number) => pad.buttons[i]?.value ?? 0;
      const px = dz(pad.axes[0]), py = dz(pad.axes[1]);
      if (Math.abs(px) + Math.abs(py) + b(7) + b(6) + b(0) + b(3) > 0.1) this.usingPad = true;
      if (px || py) { x = px; y = -py; }
      throttle = Math.max(throttle, b(7)); brake = Math.max(brake, b(6)); trigger = Math.max(b(7), b(6));
      handbrake ||= b(0) > 0.5; action ||= b(3) > 0.5; horn ||= b(1) > 0.5; reset ||= b(8) > 0.5;
      const now = [b(12) > 0.5, b(9) > 0.5];
      if (now[0] && !this.padPrev[0]) this.onUi('map');
      if (now[1] && !this.padPrev[1]) this.onUi('style');
      this.padPrev = now;
    }
    if (this.style === 'sterzo' || !car) {
      const steer = this.usingPad ? Math.sign(x) * Math.abs(x) ** 1.5 : x; // softer near the centre
      return { ...NO_INPUT, steer, throttle, brake, handbrake, action, horn, reset };
    }
    const push = Math.min(1, Math.hypot(x, y));
    if (push < 0.2) return { ...NO_INPUT, throttle: trigger && brake < 0.1 ? throttle : 0, brake: trigger ? brake : 0, handbrake, action, horn, reset };
    const want = up - Math.atan2(x, y), err = wrapAngle(want - car.h), speed = car.vx * Math.sin(car.h) + car.vz * Math.cos(car.h);
    // pointing backwards while barely moving means reverse, not a three-point turn
    if (Math.abs(err) > 2.5 && speed < 3) return { ...NO_INPUT, brake: push, steer: clamp(-wrapAngle(err + Math.PI) * 2, -1, 1), action, horn, reset };
    return { ...NO_INPUT, steer: clamp(-err * 2.2, -1, 1), throttle: trigger ? throttle : push * (Math.abs(err) > 1.9 && speed > 14 ? 0 : 1), brake: brake && trigger ? brake : Math.abs(err) > 1.9 && speed > 14 ? 0.7 : 0, handbrake, action, horn, reset };
  }
}
