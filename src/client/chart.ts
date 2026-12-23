import type { City, GroundCode } from '../shared/citymap';

const INK = '#1b1722';
const GROUND: Partial<Record<GroundCode, string>> = { '#': '#5b5568', '=': '#ecdcb8', '~': '#4a9db4', B: '#ecdcb8', p: '#94c25c', o: '#f1d9a0', a: '#a29ea8', f: '#4f8a4a', w: '#a9764a', x: '#b3261e' };
export interface Mark { x: number; z: number; kind: 'punto' | 'cerchio' | 'auto' | 'chiuso' | 'via'; color: string; r?: number; h?: number; label?: string; /** 1 fresh, 0 forgotten. */ life?: number; /** What closes the street. */ icon?: string; /** Points of a route. */ way?: { x: number; z: number }[] }

/** The city on paper. The small one turns with the camera, the big one keeps north up like maps have done since before cars. */
export class Chart {
  private sheet: HTMLCanvasElement;
  private k: number;
  constructor(private city: City) {
    const { width: W, height: H, cell: C } = city.file, k = (this.k = Math.max(5, Math.min(12, Math.floor(1300 / W)))), c = (this.sheet = document.createElement('canvas')), g = c.getContext('2d')!;
    c.width = W * k; c.height = H * k;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { g.fillStyle = GROUND[city.code(x, y)] ?? '#000'; g.fillRect(x * k, y * k, k, k); }
    for (const b of city.buildings) { g.fillStyle = b.sign?.startsWith('BANK') ? '#b3261e' : b.sign ? '#7a4b63' : '#d0a98a'; g.fillRect((b.x0 / C) * k, (b.z0 / C) * k, ((b.x1 - b.x0) / C) * k, ((b.z1 - b.z0) / C) * k); }
  }
  private scale() { return this.k / this.city.file.cell; }

  /** Centred on you. `up`: heading at the top. `span`: metres from edge to edge. */
  small(canvas: HTMLCanvasElement, me: { x: number; z: number; h: number }, up: number, span: number, marks: Mark[]) {
    const n = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio)) || 220;
    if (canvas.width !== n) canvas.width = canvas.height = n;
    const g = canvas.getContext('2d')!, s = this.scale(), z = n / span;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#4f8a4a'; g.fillRect(0, 0, n, n);
    g.translate(n / 2, n / 2); g.rotate(up - Math.PI); g.scale(z, z); g.translate(-me.x, -me.z);
    g.drawImage(this.sheet, 0, 0, this.sheet.width / s, this.sheet.height / s);
    this.marks(g, marks, 1 / z, n / 220);
    this.arrow(g, me, 1 / z, n / 220);
  }
  big(canvas: HTMLCanvasElement, me: { x: number; z: number; h: number }, marks: Mark[]) {
    canvas.width = this.sheet.width; canvas.height = this.sheet.height;
    const g = canvas.getContext('2d')!, s = this.scale();
    g.drawImage(this.sheet, 0, 0); g.scale(s, s);
    this.marks(g, marks, 1 / s, canvas.width / 900, true);
    this.arrow(g, me, 1 / s, canvas.width / 620);
  }
  private arrow(g: CanvasRenderingContext2D, me: { x: number; z: number; h: number }, px: number, k: number) {
    g.save(); g.translate(me.x, me.z); g.rotate(Math.PI - me.h); g.scale(px * k, px * k);
    g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath();
    g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.restore();
  }
  /** Told apart by shape, not only by colour: a round police sign, a roadworks triangle, a cross for the accident. Upright whichever way the map is turned. */
  private icon(g: CanvasRenderingContext2D, m: Mark, u: number) {
    const t = g.getTransform();
    g.save(); g.translate(m.x, m.z); g.rotate(-Math.atan2(t.b, t.a)); g.scale(u, u); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = INK; g.fillStyle = m.color;
    if (m.icon === 'posto') { g.beginPath(); g.arc(0, 0, 6.5, 0, 7); g.lineWidth = 3; g.stroke(); g.fill(); g.fillStyle = '#fff'; g.fillRect(-4, -1.4, 8, 2.8); }
    else if (m.icon === 'lavori') { g.beginPath(); g.moveTo(0, -7.5); g.lineTo(7.5, 5.5); g.lineTo(-7.5, 5.5); g.closePath(); g.lineWidth = 3; g.stroke(); g.fill(); g.fillStyle = INK; g.fillRect(-1.1, -3, 2.2, 4.4); g.fillRect(-1.1, 2.4, 2.2, 2); }
    else for (const [w, c] of [[6.5, INK], [3.2, m.color]] as const) { g.beginPath(); g.moveTo(-4.5, -4.5); g.lineTo(4.5, 4.5); g.moveTo(4.5, -4.5); g.lineTo(-4.5, 4.5); g.lineWidth = w; g.strokeStyle = c; g.stroke(); }
    g.restore();
  }
  private marks(g: CanvasRenderingContext2D, marks: Mark[], px: number, k: number, labels = false) {
    for (const m of marks) {
      const u = px * k;
      if (m.kind === 'via') { for (const [w, c] of [[6, INK], [3.2, m.color]] as const) { g.beginPath(); g.moveTo(m.x, m.z); for (const p of m.way!) g.lineTo(p.x, p.z); g.lineJoin = g.lineCap = 'round'; g.lineWidth = w * u; g.strokeStyle = c; g.stroke(); } continue; }
      if (m.kind === 'cerchio') { g.beginPath(); g.arc(m.x, m.z, m.r ?? 40, 0, 7); const a = 0.25 + 0.75 * (m.life ?? 1); g.globalAlpha = 0.32 * a; g.fillStyle = m.color; g.fill(); g.globalAlpha = a; g.lineWidth = 2 * u; g.strokeStyle = m.color; g.stroke(); g.globalAlpha = 1; continue; }
      if (m.kind === 'chiuso') { g.save(); g.translate(m.x, m.z); g.rotate(-(m.h ?? 0)); const w = Math.max(m.r ?? 4, 7 * u); g.fillStyle = INK; g.fillRect(-w - u, -3 * u, 2 * w + 2 * u, 6 * u); g.fillStyle = m.color; g.fillRect(-w, -2 * u, 2 * w, 4 * u); g.restore(); this.icon(g, m, u); continue; }
      if (m.kind === 'auto') { g.save(); g.translate(m.x, m.z); g.rotate(Math.PI - (m.h ?? 0)); g.scale(u, u); g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(-5.5, 6); g.closePath(); g.lineJoin = 'round'; g.lineWidth = 3.5; g.strokeStyle = INK; g.stroke(); g.fillStyle = m.color; g.fill(); g.restore(); }
      else { g.beginPath(); g.arc(m.x, m.z, 6 * u, 0, 7); g.lineWidth = 2.5 * u; g.strokeStyle = INK; g.stroke(); g.fillStyle = m.color; g.fill(); }
      if (labels && m.label) {
        g.font = `800 ${13 * u}px "Avenir Next", "Trebuchet MS", sans-serif`; g.lineJoin = 'round'; g.lineWidth = 4 * u; g.strokeStyle = INK; g.textBaseline = 'middle';
        const right = m.x > this.city.size.x * 0.7; g.textAlign = right ? 'right' : 'left';
        const x = m.x + (right ? -11 : 11) * u; g.strokeText(m.label, x, m.z); g.fillStyle = '#fff4dc'; g.fillText(m.label, x, m.z);
      }
    }
  }
}
