import { clamp } from '../shared/geom';
import type { Hud } from '../shared/protocol';
import type { Chart, Mark } from './chart';
import type { ExitInfo, GameClient } from './net';
import { UP, type Stage } from './render/stage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
interface Pin { key: string; x: number; z: number; text: string; cls: string; /** Shown even when the spot is on screen. */ always: boolean }

/** The thief's standing with the law: name, what it means, what it means when they are after this model. */
const HEAT = [
  ['Anonimo', 'Non sanno che auto hai', 'Sanno il modello, non che sei tu'],
  ['Ricercato', 'Conoscono l\'auto, non ti vedono', ''],
  ['Ti vedono', 'Una volante ti ha a vista', ''],
] as const;
const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const EYE = '<path d="M2 12q10-13 20 0q-10 13-20 0z"/>';
const ICON = [svg(`${EYE}<path d="M4 21 20 3"/>`), svg('<circle cx="10" cy="10" r="7"/><path d="m15.5 15.5 6 6"/>'), svg(`${EYE}<circle cx="12" cy="12" r="3" fill="currentColor"/>`)];
const PHONE = '<svg class="phone" viewBox="0 0 24 24"><path d="M3 9c5-6 13-6 18 0l-2.5 4-4-1.500V9q-2.5-.8-5 0v2.5L5.500 13zM8 14h8l3 6H5z"/></svg>';

/** Paper, signs and bad news, laid over the picture. */
export class HudView {
  private pins = new Map<string, HTMLElement>();
  private mapOpen = false;
  private ears: HTMLElement[] = [];
  private exitKey = '';
  private last = 99;
  private tells: { key: string; x: number; z: number; text: string; until: number }[] = [];
  private told = 0;
  /** The way to the last news, for the maps. */
  way: { x: number; z: number }[] = [];
  onBeep: (last: boolean) => void = () => {};
  constructor(private c: GameClient, private stage: Stage) {
    for (let i = 0; i < 8; i++) { const e = document.createElement('i'); e.className = 'ear'; $('ears').append(e); this.ears.push(e); }
  }
  reset() { this.tells = []; for (const p of this.pins.values()) p.remove(); this.pins.clear(); $('radio').replaceChildren(); this.exitKey = ''; this.last = 99; this.mapOpen = false; $('map').hidden = true; }
  toggleMap() { this.mapOpen = !this.mapOpen; $('map').hidden = !this.mapOpen; }

  say(kind: string, text: string) {
    const p = document.createElement('p'), box = $('radio');
    p.className = kind; p.textContent = text;
    box.prepend(p);
    while (box.children.length > 4) box.lastElementChild!.remove();
    setTimeout(() => p.classList.add('old'), 6500 + text.length * 25);
    setTimeout(() => p.remove(), 7000 + text.length * 25);
  }

  /** Somebody made a phone call about you, here. */
  tell(x: number, z: number, text: string) { this.tells.push({ key: `t${this.told++}`, x, z, text, until: performance.now() + 5500 }); if (this.tells.length > 3) this.tells.shift(); }

  private exitState(h: Hud, e: ExitInfo) { const s = h.exits.find((q) => q.id === e.id); return s?.open ? 'open' : s?.tried ? 'tried' : ''; }

  update(chart: Chart, up: { style: string; pad: boolean }) {
    const { c } = this, h = c.hud, me = c.me;
    if (!h || !me) return;
    const cop = c.role === 'polizia';
    $('time').textContent = `${Math.floor(h.left / 60)}:${String(h.left % 60).padStart(2, '0')}`;
    $('time').className = h.left < 60 ? 'late' : '';
    $('status').textContent = h.out ? `Volante fuori uso: ne arriva un'altra tra ${h.out}`
      : cop ? (h.contact?.live ? 'Contatto visivo' : h.contact ? `Perso da ${Math.round(h.contact.age)} s` : h.hearsay ? `Cercate una ${h.hearsay}` : 'Nessuna traccia')
      : HEAT[h.heat ?? 0][h.model ? 2 : 1];
    $('heat').hidden = cop;
    if (!cop) { const [name] = HEAT[h.heat ?? 0], el = $('heat'); if (el.dataset.level !== String(h.heat)) { el.dataset.level = String(h.heat); el.innerHTML = `${ICON[h.heat ?? 0]}<b>${name}</b>`; } }
    $('arrest').hidden = h.arrest <= 0;
    ($('arrest').lastElementChild as HTMLElement).style.transform = `scaleX(${h.arrest})`;
    $('arrest').firstElementChild!.textContent = cop ? 'Lo state arrestando' : 'Ti arrestano: muoviti!';

    const key = c.exits.map((e) => this.exitState(h, e)).join();
    if (key !== this.exitKey) {
      this.exitKey = key;
      $('exits').replaceChildren(...c.exits.map((e) => { const li = document.createElement('li'), s = this.exitState(h, e), a = document.createElement('span'), b = document.createElement('span'); li.className = s; a.textContent = e.name; b.textContent = s === 'open' ? 'LIBERO' : s === 'tried' ? 'bloccato' : '?'; li.append(a, b); return li; }));
    }

    const n = Math.ceil(h.lock), count = $('count');
    count.className = n > 0 ? '' : 'word';
    if (n > 0) {
      if (n !== this.last && n <= 3) this.onBeep(false);
      const big = document.createTextNode(String(n)), small = document.createElement('small');
      small.textContent = cop ? 'La centrale vi libera tra' : "L'allarme suona. Stanno salendo.";
      count.replaceChildren(big, small);
    } else if (this.last > 0 && this.last < 99) { this.onBeep(true); count.textContent = cop ? 'Prendetelo!' : 'Vai!'; setTimeout(() => { if (this.last === 0) count.textContent = ''; }, 900); }
    this.last = n;

    // hint
    const hint = $('hint'), moving = Math.hypot(me.vx, me.vz);
    hint.textContent = !cop && h.swap && n <= 0 ? `Tieni premuto ${up.pad ? 'Y' : 'E'}: prendi la ${h.swap}` : '';
    hint.style.backgroundSize = `${(h.hold ?? 0) * 100}% 100%`;

    // car
    $('car-name').textContent = me.spec.name;
    $('speed').textContent = String(Math.round(moving * 3.6));
    const left = clamp(1 - me.damage, 0, 1), body = $('body');
    body.className = left < 0.3 ? 'worse' : left < 0.6 ? 'bad' : '';
    (body.firstElementChild as HTMLElement).style.transform = `scaleX(${left})`;

    // sirens: a bar on the side they come from
    this.ears.forEach((e, i) => {
      const l = (h.sirens ?? []).find(([d]) => d === i)?.[1] ?? 0;
      e.style.opacity = String(l / 3.4);
      const a = UP - (i / 8) * Math.PI * 2, rx = innerWidth / 2, ry = innerHeight / 2;
      const k = 1 / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
      e.style.transform = `translate(${Math.sin(a) * k * rx}px, ${-Math.cos(a) * k * ry}px) rotate(${Math.abs(Math.cos(a)) > Math.abs(Math.sin(a)) ? 90 : 0}deg)`;
    });
    this.draw(chart, h, cop);
  }

  private draw(chart: Chart, h: Hud, cop: boolean) {
    const { c } = this, me = c.me!, marks: Mark[] = this.way.length > 1 ? [{ kind: 'via', x: me.x, z: me.z, color: '#59d0ff', way: this.way }] : [], pins: Pin[] = [];
    for (const b of c.phys!.blocks) if (b.kind !== 'casello' && b.kind !== 'furgoni' && !b.open) marks.push({ kind: 'chiuso', x: b.x, z: b.z, h: b.h, r: b.half, icon: b.kind, color: b.kind === 'posto' ? '#4f8bff' : b.kind === 'incidente' ? '#d7332b' : '#ffc21f' });
    for (const e of c.exits) {
      const s = this.exitState(h, e);
      marks.push({ kind: 'punto', x: e.x, z: e.z, color: s === 'open' ? '#ffd23f' : s === 'tried' ? '#8b8594' : '#13915a', label: e.name });
      if (s !== 'tried' && (!cop || s === 'open')) pins.push({ key: e.id, x: e.x, z: e.z, text: `${e.name} ${Math.round(Math.hypot(e.x - me.x, e.z - me.z) / 10) * 10} m`, cls: s, always: false });
    }
    h.reports.forEach(([x, z, r, life], i) => { marks.push({ kind: 'cerchio', x, z, r, color: '#f0b429', life }); if (cop) pins.push({ key: `r${i}`, x, z, text: 'Segnalazione', cls: 'report', always: false }); });
    this.tells = this.tells.filter((t) => t.until > performance.now());
    for (const t of this.tells) pins.unshift({ key: t.key, x: t.x, z: t.z, text: t.text, cls: 'tell', always: true });
    for (const m of h.mates ?? []) if (!m.me && !m.out) marks.push({ kind: 'auto', x: m.x, z: m.z, h: m.h, color: '#6ea0ff', label: m.name });
    if (h.contact) {
      marks.push({ kind: 'auto', x: h.contact.x, z: h.contact.z, h: h.contact.h, color: h.contact.live ? '#ff4b3a' : '#c9847a', label: h.contact.live ? 'Contatto' : 'Ultimo contatto' });
      pins.push({ key: 'contact', x: h.contact.x, z: h.contact.z, text: h.contact.live ? 'Contatto' : `Visto ${Math.round(h.contact.age)} s fa`, cls: `contact${h.contact.live ? '' : ' old'}`, always: !h.contact.live });
    }
    chart.small($('mini') as HTMLCanvasElement, me, UP, 340, marks);
    if (this.mapOpen) chart.big($('map').firstElementChild as HTMLCanvasElement, me, marks);

    const placed = ['exits', 'clock', 'mini', 'car', 'radio'].map((id) => { const r = $(id).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }), alive = new Set<string>(), mx = innerWidth / 2, my = innerHeight / 2;
    for (const p of pins) {
      const [x, y] = this.stage.project(p.x, p.z), inside = x > 60 && x < innerWidth - 60 && y > 60 && y < innerHeight - 60;
      if (inside && !p.always) continue;
      alive.add(p.key);
      let el = this.pins.get(p.key);
      if (!el) { el = document.createElement('div'); el.innerHTML = `<svg viewBox="0 0 12 12"><path d="M6 0 11 11 6 8 1 11z"/></svg>${p.cls === 'tell' ? PHONE : ''}<span></span>`; $('pins').append(el); this.pins.set(p.key, el); }
      el.className = `pin ${p.cls}`;
      const label = el.lastElementChild as HTMLElement; if (label.textContent !== p.text) label.textContent = p.text;
      const dx = x - mx, dy = y - my, W = el.offsetWidth / 2, H = el.offsetHeight / 2;
      const k = inside ? 1 : Math.min((mx - W - 16) / (Math.abs(dx) || 1), (my - H - 16) / (Math.abs(dy) || 1));
      (el.firstElementChild as SVGElement).style.transform = `rotate(${inside ? 180 : (Math.atan2(dx, -dy) * 180) / Math.PI}deg)`;
      let px = mx + dx * k - W, py = my + dy * k - H - (inside ? (p.cls === 'tell' ? 64 : 26) : 0);
      // two signs in the same spot, or a sign over a panel: the later one queues beside, along the edge it sits on
      const along = Math.abs(dx) * my > Math.abs(dy) * mx, dir = (along ? py > my : px > mx) ? -1 : 1;
      for (let n = 0; n < 9; n++) {
        const q = placed.find(([a, b, w, t]) => px < a + w + 6 && px + W * 2 > a - 6 && py < b + t + 6 && py + H * 2 > b - 6);
        if (!q) break;
        const nx = dir > 0 ? q[0] + q[2] + 7 : q[0] - W * 2 - 7;
        if (along) py = dir > 0 ? q[1] + q[3] + 7 : q[1] - H * 2 - 7;
        else if (nx > 8 && nx + W * 2 < innerWidth - 8) px = nx;
        else py = py < my ? q[1] + q[3] + 7 : q[1] - H * 2 - 7;
      }
      placed.push([px, py, W * 2, H * 2]);
      el.style.transform = `translate(${px}px, ${py}px)`;
    }
    for (const [k, el] of this.pins) if (!alive.has(k)) { el.remove(); this.pins.delete(k); }
  }
}
