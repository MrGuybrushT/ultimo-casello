import { inspectMap, type CellRect, type CityMapFile, type District, type DistrictStyle, type LotOverride, type Place } from './citymap';
import { MAP_FORMAT } from './constants';
import { mulberry32 } from './rng';

/**
 * A town nobody has driven through before, in the same format as the hand-drawn one: a lake, a river with bridges,
 * avenues, streets that always lead somewhere, a bank and five ways out. Drawn with the lake to the south, then
 * mirrored at random, so knowing the last town by heart is worth nothing.
 *
 * Nothing here is trusted: `generateCity` hands out only what passes the same validator as the drawn maps.
 */
const W = 128, H = 112, TOP = 8, LEFT = 4, RIGHT = 123;
const EXTRA = 8; // tallest step of the shore

interface Sides { l: boolean; r: boolean; t: boolean; b: boolean }
type Rand = () => number;

class Draft {
  g: string[][] = Array.from({ length: H }, () => new Array<string>(W).fill('B'));
  districts: District[] = [];
  places: Place[] = [];
  styles: { r: CellRect; s: DistrictStyle }[] = [];
  constructor(readonly rnd: Rand) {}
  int(a: number, b: number) { return a + Math.floor(this.rnd() * (b - a + 1)); }
  at(x: number, y: number) { return this.g[y]?.[x] ?? 'f'; }
  rect(x0: number, y0: number, x1: number, y1: number, c: string) { for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) this.g[y][x] = c; }
  styleAt(x: number, y: number): DistrictStyle { return this.districts.findLast((d) => x >= d.x && y >= d.y && x < d.x + d.w && y < d.y + d.h)?.style ?? 'centro'; }
}

/** Cuts `total` cells in pieces with these weights, none smaller than `min`. */
function cuts(total: number, weights: number[], min: number): number[] {
  const sum = weights.reduce((a, b) => a + b, 0), out = weights.map((w) => Math.max(min, Math.round((w / sum) * total)));
  for (let d = total - out.reduce((a, b) => a + b, 0); d !== 0; d -= Math.sign(d)) out[out.indexOf(d > 0 ? Math.min(...out) : Math.max(...out))] += Math.sign(d);
  return out;
}

function draw(seed: number): CityMapFile | null {
  const rnd = mulberry32(seed), d = new Draft(rnd), { int } = { int: d.int.bind(d) };
  const grain = 0.85 + rnd() * 0.4;

  // ------------------------------------------------ the skeleton: avenues, shore, river
  const cols = rnd() < 0.35 ? 4 : 5, rows = rnd() < 0.3 ? 3 : 4, river = int(1, cols - 2);
  const wide = cuts(RIGHT - LEFT - 1 - 2 * (cols - 1), Array.from({ length: cols }, (_, i) => (i === river ? 1.45 : 0.75 + rnd() * 0.5)), 14);
  const c0: number[] = [], c1: number[] = []; // first and last cell of each column of blocks
  for (let i = 0, x = LEFT + 1; i < cols; i++) { c0.push(x); c1.push(x + wide[i] - 1); x += wide[i] + 2; }
  const shore = [int(83, 89)];
  for (let i = 1; i < cols; i++) { const step = rnd() < 0.35 ? 0 : (rnd() < 0.5 ? 1 : -1) * int(3, EXTRA - 3); shore.push(Math.max(82, Math.min(90, shore[i - 1] + step))); if (Math.abs(shore[i] - shore[i - 1]) < 3) shore[i] = shore[i - 1]; }
  const tall = cuts(Math.min(...shore) - TOP - 1 - 2 * (rows - 1), Array.from({ length: rows }, () => 0.8 + rnd() * 0.4), 13);
  const r0: number[] = [], r1: number[] = [];
  for (let i = 0, y = TOP + 1; i < rows; i++) { r0.push(y); r1.push(y + tall[i] - 1); y += tall[i] + 2; }
  const bottom = (c: number) => shore[c] - 1;

  // water and promenade
  for (let c = 0; c < cols; c++) {
    const a = c ? c0[c] - 2 : 0, b = c < cols - 1 ? c1[c] + 2 : W - 1;
    d.rect(a, shore[c] + 2, b, shore[c] + 3, '=');
    d.rect(a, shore[c] + 4, b, H - 1, '~');
  }
  // woods around the edge, with ragged gardens
  const last = (x: number) => shore[x < W / 2 ? 0 : cols - 1] + 1;
  for (const [a, b] of [[0, LEFT - 1], [RIGHT + 1, W - 1]]) { d.rect(a, last(a) + 1, b, H - 1, '~'); }
  for (let y = 0; y <= Math.max(...shore) + 1; y++) for (const x of [0, 1, 2, W - 3, W - 2, W - 1]) if (y <= last(x) && (x === 0 || x === W - 1 || x === 1 || x === W - 2 || Math.floor(y / 5) % 3 === 0)) d.g[y][x] = 'f';
  for (let x = 0; x < W; x++) for (let y = 0; y < 3; y++) if (y < 2 || x % 5 < 2) d.g[y][x] = 'f';

  // river: three cells of water, a strip of grass on each side, at most one change of mind
  const mid = (c0[river] + c1[river]) >> 1, span = (wide[river] - 3) / 2 - 8;
  const x1 = mid - 1 + Math.round((rnd() - 0.5) * 2 * Math.min(3, span)), jog = rnd() < 0.7 ? int(0, rows - 1) : -1;
  const x2 = jog < 0 ? x1 : Math.max(c0[river] + 8, Math.min(c1[river] - 10, x1 + (rnd() < 0.5 ? 1 : -1) * int(5, 9)));
  const turn = jog < 0 ? H : (r0[jog] + r1[jog]) >> 1, mouth = shore[river] + 4;
  const water = (x: number, y: number) => (y < turn ? x >= x1 && x < x1 + 3 : y < turn + 3 ? x >= Math.min(x1, x2) && x < Math.max(x1, x2) + 3 : x >= x2 && x < x2 + 3);
  for (let y = 0; y < mouth; y++) for (let x = c0[river]; x <= c1[river]; x++) {
    if (water(x, y)) d.g[y][x] = '~';
    else if (d.g[y][x] === 'B') { let bank = false; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (y + dy >= 0 && water(x + dx, y + dy)) bank = true; if (bank) d.g[y][x] = 'p'; }
  }

  // roads on top of everything: where they meet water, that's a bridge
  d.rect(LEFT, TOP, RIGHT, TOP, '#');
  d.rect(LEFT, TOP, LEFT, shore[0] + 1, '#');
  d.rect(RIGHT, TOP, RIGHT, shore[cols - 1] + 1, '#');
  for (let i = 0; i < rows - 1; i++) d.rect(LEFT, r1[i] + 1, RIGHT, r1[i] + 2, '#');
  for (let c = 0; c < cols - 1; c++) { const low = Math.max(shore[c], shore[c + 1]) + 1; d.rect(c1[c] + 1, TOP, c1[c] + 2, low, '#'); d.rect(c1[c] + 1, low + 1, c1[c] + 2, low + 2, '='); }
  for (let c = 0; c < cols; c++) d.rect(c ? c0[c] - 2 : LEFT, shore[c], c < cols - 1 ? c1[c] + 2 : RIGHT, shore[c] + 1, '#');

  // ------------------------------------------------ districts
  const zone = (id: string, name: string, style: DistrictStyle, x0: number, y0: number, xe: number, ye: number) => d.districts.push({ id, name, style, x: x0, y: y0, w: xe - x0 + 1, h: ye - y0 + 1 });
  zone('centro', 'Centro', 'centro', 0, 0, W - 1, H - 1);
  const north = r1[rows === 4 ? 1 : 0] + 1;
  zone('ville', 'Ville Alte', 'ville', 0, 0, c1[Math.max(0, river - 1 - int(0, 1))] + 1, r1[0] + 1);
  if (rnd() < 0.6) zone('ville_ovest', 'Ville Alte', 'ville', 0, r1[0] + 1, c1[0], r1[rows - 2] + 1);
  zone('depositi', 'Depositi', 'depositi', c0[river + 1] - 1, 0, W - 1, north);
  zone('dogana', 'Dogana', 'dogana', c0[river + 1] - 1, north + 1, W - 1, H - 1);
  const south = r1[rows - 2] + 3;
  zone('lungolago', 'Lungolago', 'lungolago', 0, south + int(0, 4), c1[river] + 1, H - 1);

  // ------------------------------------------------ blocks: streets go from street to street, never into a wall
  const size = (x: number, y: number) => Math.round(({ centro: 8, ville: 11, depositi: 12, lungolago: 9, dogana: 10, cimitero: 9 } as const)[d.styleAt(x, y)] * grain);
  const crooked = (sx: number, sy: number, dx: number, dy: number) => { // is there a junction almost, but not quite, opposite?
    let x = sx + dx, y = sy + dy, n = 0;
    while (d.at(x, y) === '#' && n++ < 3) { x += dx; y += dy; }
    if (d.at(x, y) === '#') return 0;
    return [1, 2, -1, -2].filter((k) => d.at(x + (dx ? 0 : k), y + (dx ? k : 0)) === '#').length;
  };
  const blocks: CellRect[] = [];
  const split = (x: number, y: number, w: number, h: number, s: Sides) => {
    const max = size(x, y), v = s.t && s.b && w >= 11 && w > max, o = s.l && s.r && h >= 11 && h > max;
    if (!v && !o) { blocks.push({ x, y, w, h }); return; }
    const vertical = v && (!o || w + (rnd() - 0.5) * 6 > h), n = vertical ? w : h;
    let best = 0, bad = 99;
    for (let i = 0; i < 12; i++) {
      const p = 5 + Math.floor(((rnd() + rnd()) / 2) * (n - 10)), q = vertical ? crooked(x + p, y, 0, -1) + crooked(x + p, y + h - 1, 0, 1) : crooked(x, y + p, -1, 0) + crooked(x + w - 1, y + p, 1, 0);
      if (q < bad) { bad = q; best = p; }
    }
    if (vertical) {
      d.rect(x + best, y, x + best, y + h - 1, '#');
      split(x, y, best, h, { ...s, r: true }); split(x + best + 1, y, w - best - 1, h, { ...s, l: true });
    } else {
      d.rect(x, y + best, x + w - 1, y + best, '#');
      split(x, y, w, best, { ...s, b: true }); split(x, y + best + 1, w, h - best - 1, { ...s, t: true });
    }
  };
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const top = r0[r], end = r === rows - 1 ? bottom(c) : r1[r], all = { l: true, r: true, t: true, b: true };
    if (c !== river) { split(c0[c], top, wide[c], end - top + 1, all); continue; }
    // one more bridge halfway, unless the river is busy turning there
    const bands = r !== jog && end - top + 1 >= 15 && rnd() < 0.65 ? (() => { const m = top + 6 + int(0, end - top - 12); d.rect(c0[c], m, c1[c], m, '#'); return [[top, m - 1], [m + 1, end]]; })() : [[top, end]];
    for (const [a, b] of bands) {
      const wl = (r === jog ? Math.min(x1, x2) : a < turn ? x1 : x2) - 1, wr = (r === jog ? Math.max(x1, x2) : a < turn ? x1 : x2) + 4;
      split(c0[c], a, wl - c0[c], b - a + 1, { ...all, r: false });
      split(wr, a, c1[c] - wr + 1, b - a + 1, { ...all, l: false });
    }
  }
  // what stands on them
  for (const b of blocks) {
    const s = d.styleAt(b.x, b.y), area = b.w * b.h, roll = rnd(), X = b.x + b.w - 1, Y = b.y + b.h - 1;
    const patch = (c: string) => { const w = int(3, Math.max(3, b.w - 3)), h = int(2, Math.max(2, b.h - 3)), x = b.x + int(0, Math.max(0, b.w - w)), y = b.y + int(0, Math.max(0, b.h - h)); d.rect(x, y, Math.min(X, x + w - 1), Math.min(Y, y + h - 1), c); };
    if (s === 'depositi' || s === 'dogana') { if (roll < 0.12) d.rect(b.x, b.y, X, Y, 'a'); else if (roll < 0.36) patch('a'); else if (roll < 0.43) d.rect(b.x, b.y, X, Y, 'p'); }
    else if (roll < 0.09) d.rect(b.x, b.y, X, Y, 'p');
    else if (roll < 0.15 && area < 80) d.rect(b.x, b.y, X, Y, 'o');
    else if (roll < (s === 'ville' ? 0.55 : 0.28)) patch('p');
  }

  // ------------------------------------------------ the lake side: an island, some piers, the ferry
  const wet: [number, number][] = [[x2 - 3, x2 + 6]]; // stretches of shore already spoken for
  const spot = (w: number, gap: number): { x: number; y: number } | null => {
    for (let i = 0; i < 40; i++) {
      const c = int(0, cols - 1), x = int(c0[c] + 1, c1[c] - w);
      if (wet.every(([a, b]) => x + w + gap <= a || x - gap >= b)) { wet.push([x, x + w]); return { x, y: shore[c] + 4 }; }
    }
    return null;
  };
  if (rnd() < 0.6) {
    const c = int(0, cols - 1), w = int(15, 21), x = Math.max(3, Math.min(W - 4 - w, int(c0[c], c1[c] - 1) - (w >> 1))), y0 = Math.max(...shore) + 9, y1 = H - 4;
    const cx = Math.max(c0[c] + 1, Math.min(c1[c] - 2, x + (w >> 1))), X = x + w - 1;
    if (y1 - y0 >= 8 && cx > x && cx < X && !(cx + 2 >= x2 - 1 && cx <= x2 + 3)) {
      d.rect(cx, shore[c] + 2, cx + 1, y0, '#');
      d.rect(x, y0, X, y1, 'p'); for (const [a, b, e, f] of [[x, y0, X, y0], [x, y1, X, y1], [x, y0, x, y1], [X, y0, X, y1]]) d.rect(a, b, e, f, '#');
      wet.push([x - 1, X + 2]);
      const quiet = rnd() < 0.6;
      if (quiet) {
        for (let y = y0 + 3; y < y1 - 1; y += 4) for (let q = x + 3; q + 4 < X - 1; q += 6) d.rect(q, y, q + 3, y, 'B');
        zone('isola', 'Isola dei Quieti', 'cimitero', x - 1, y0 - 1, w + x, H - 1);
      } else { d.rect(x + 2, y0 + 2, X - 2, y1 - 2, 'B'); d.rect(cx, y0 + 1, cx + 1, y1 - 1, 'o'); zone('isola', 'Isola dei Rumorosi', 'ville', x - 1, y0 - 1, w + x, H - 1); }
    }
  }
  const ferry = spot(3, 6);
  if (!ferry) return null;
  d.rect(ferry.x, ferry.y, ferry.x + 2, Math.min(H - 2, ferry.y + 8), 'w');
  d.places.push({ id: 'chiatta', x: ferry.x + 1.5, y: ferry.y + 1, heading: 0, radius: 12 });
  for (let n = int(2, 4); n > 0; n--) {
    const p = spot(2, 5);
    if (!p) continue;
    const len = int(4, 10); d.rect(p.x, p.y, p.x + 1, Math.min(H - 3, p.y + len), 'w');
    if (len > 7 && p.x > 4) d.rect(p.x - 2, Math.min(H - 3, p.y + len) - 1, p.x + 3, Math.min(H - 3, p.y + len), 'w');
  }

  // ------------------------------------------------ four roads out of town
  const doors: Place[] = [];
  const west = r1.slice(0, -1).map((y) => y + 2), up = c1.slice(0, -1).map((x) => x + 2);
  const gate = (side: 'w' | 'e' | 'n', p: number) => {
    if (side === 'w') { d.rect(0, p - 1, LEFT, p, '#'); doors.push({ id: side, x: 2.6, y: p, heading: 270, radius: 8 }); }
    else if (side === 'e') { d.rect(RIGHT, p - 1, W - 1, p, '#'); doors.push({ id: side, x: W - 2.6, y: p, heading: 90, radius: 8 }); }
    else { d.rect(p - 1, 0, p, TOP, '#'); doors.push({ id: side, x: p, y: 3, heading: 180, radius: 8 }); }
  };
  const take = (a: number[]) => a.splice(Math.floor(rnd() * a.length), 1)[0];
  const ww = [...west], ee = [...west], nn = [...up];
  gate('w', take(ww)); gate('e', take(ee)); gate('n', take(nn));
  const more = (['w', 'e', 'n'] as const).filter((s) => ({ w: ww, e: ee, n: nn })[s].length);
  const extra = more[Math.floor(rnd() * more.length)];
  gate(extra, take({ w: ww, e: ee, n: nn }[extra]));
  d.places.push(...doors);

  // ------------------------------------------------ mirrors
  const fx = rnd() < 0.5, fy = rnd() < 0.5;
  if (fx) for (const row of d.g) row.reverse();
  if (fy) d.g.reverse();
  for (const z of d.districts) { if (fx) z.x = W - z.x - z.w; if (fy) z.y = H - z.y - z.h; }
  for (const p of d.places) { let h = p.heading!; if (fx) { p.x = W - p.x; h = (360 - h) % 360; } if (fy) { p.y = H - p.y; h = (540 - h) % 360; } p.heading = h; }
  const used = new Set<string>();
  for (const p of d.places) { // named after where they ended up; the second one on a side gets the customs men
    const id = p.id === 'chiatta' ? 'casello_chiatta' : { 0: 'casello_sud', 90: 'casello_est', 180: 'casello_nord', 270: 'casello_ovest' }[p.heading!]!;
    p.id = used.has(id) ? 'casello_dogana' : id; used.add(p.id);
  }

  // ------------------------------------------------ the bank, and the neighbours
  const lots: LotOverride[] = [], full = new Set<number>();
  const place = (lot: Omit<LotOverride, 'x' | 'y'>, style: DistrictStyle[] | null, ok: (x: number, y: number) => boolean = () => true): LotOverride | null => {
    const found: [number, number][] = [];
    for (let y = 3; y < H - lot.h - 3; y++) scan: for (let x = 3; x < W - lot.w - 3; x++) {
      if (style && !style.includes(d.styleAt(x, y))) continue;
      for (let j = 0; j < lot.h; j++) for (let i = 0; i < lot.w; i++) if (d.g[y + j][x + i] !== 'B' || full.has((y + j) * W + x + i)) continue scan;
      let front = 0; for (let i = 0; i < lot.w; i++) if (d.at(x + i, y + lot.h) === '#' || d.at(x + i, y - 1) === '#') front++;
      if (front === lot.w && ok(x, y)) found.push([x, y]);
    }
    if (!found.length) return null;
    const [x, y] = found[Math.floor(rnd() * found.length)], out = { ...lot, x, y };
    for (let j = 0; j < lot.h; j++) for (let i = 0; i < lot.w; i++) full.add((y + j) * W + x + i);
    lots.push(out);
    return out;
  };
  const quietStreet = (w: number, h: number) => (x: number, y: number) => {
    for (let i = -2; i < w + 4; i++) if (d.at(x + i, y + h) !== '#') return false;
    for (let i = 0; i < w; i++) if (d.at(x + i, y + h + 1) === '#') return false;
    return d.places.every((p) => Math.hypot(p.x - x, p.y - y) > 34);
  };
  const bankLot = { id: 'bank', w: 5, h: 4, height: 12, roof: 'piano', wall: '#7f95a3', roofColor: '#cfd9dc', sign: 'BANK' } as const;
  const bank = place(bankLot, ['centro'], quietStreet(5, 4)) ?? place(bankLot, null, quietStreet(5, 4));
  if (!bank) return null;
  d.places.unshift({ id: 'banca', x: bank.x + 2.5, y: bank.y + 4.72, heading: 90, radius: 6 });
  const S = (id: string, sign: string, w: number, h: number, height: number, wall: string, roofColor: string, style: DistrictStyle[]) => place({ id, sign, w, h, height, roof: 'piano', wall, roofColor }, style);
  place({ id: 'municipio', w: 6, h: 3, height: 15, roof: 'tetto', wall: '#f7e3c3', roofColor: '#3f8f7a' }, ['centro']);
  place({ id: 'chiesa', w: 3, h: 5, height: 19, roof: 'tetto', wall: '#fbf0da', roofColor: '#6d5a5e' }, ['centro', 'lungolago']);
  S('ospedale_civile', 'OSPEDALE', 6, 4, 12, '#f2efe9', '#e8e4d8', ['centro', 'lungolago']);
  S('onoranze_requie', 'REQUIE', 5, 3, 8, '#5b4a63', '#d9cfe0', ['centro', 'ville']);
  S('commissariato', 'POLIZIA', 4, 4, 10, '#f4ecd8', '#d9cfe0', ['centro']);
  S('hotel_umido', 'HOTEL UMIDO', 6, 5, 20, '#f3b8a4', '#f7ead2', ['lungolago']);
  S('bagno_mimosa', 'BAGNO MIMOSA', 7, 4, 8, '#f7d774', '#fbeec6', ['lungolago']);
  S('fondente', 'FONDENTE', 7, 5, 11, '#6b3f2a', '#c9a27c', ['depositi']);
  S('salumi_torvo', 'SALUMI TORVO', 7, 5, 9, '#c47b4e', '#e3d6c0', ['depositi', 'dogana']);
  S('ghiaccio', 'GHIACCIO', 6, 5, 9, '#8fb8c4', '#d5e6ea', ['depositi']);
  S('dogana_centrale', 'DOGANA', 7, 5, 13, '#a8a08c', '#d6d0be', ['dogana']);
  S('archivio', 'ARCHIVIO', 6, 5, 9, '#8d9478', '#cfd2bd', ['dogana', 'centro']);
  S('bar_ultimo', 'BAR ULTIMO', 6, 3, 5, '#d98e6a', '#f3e2bd', ['dogana', 'lungolago']);

  return { format: MAP_FORMAT, id: `citta-${seed}`, name: baptise(rnd), cell: 8, width: W, height: H, seed, level: 0, ground: d.g.map((r) => r.join('')), districts: d.districts, lots, places: d.places, playerStart: 'banca', vehicles: [] };
}

const HEAD = ['Torbo', 'Umido', 'Fosca', 'Tetro', 'Mesto', 'Bruma', 'Gelo', 'Muffa', 'Ruggi', 'Cupo', 'Caligo', 'Piove', 'Sbadi'];
const TAIL = ['secca', 'riva', 'ponte', 'sponda', 'borgo', 'porto', 'chiusa', 'valle', 'molo', 'fosso'];
const baptise = (rnd: Rand) => HEAD[Math.floor(rnd() * HEAD.length)] + TAIL[Math.floor(rnd() * TAIL.length)];

/** Steps on tarmac from the bank to each toll: a way out next door would make for a short evening. */
function exitSteps(f: CityMapFile): number[] {
  const out = new Int32Array(W * H).fill(-1), bank = f.places.find((p) => p.id === 'banca')!, from = Math.floor(bank.y) * W + Math.floor(bank.x), queue = [from];
  out[from] = 0;
  for (const i of queue) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = (i % W) + dx, y = Math.floor(i / W) + dy, j = y * W + x;
    if (x < 0 || y < 0 || x >= W || y >= H || out[j] >= 0 || !'#=aw'.includes(f.ground[y][x])) continue;
    out[j] = out[i] + 1; queue.push(j);
  }
  return f.places.filter((p) => p.id.startsWith('casello_')).map((p) => { const h = (p.heading! * Math.PI) / 180; return out[Math.floor(p.y - Math.cos(h) * 1.5) * W + Math.floor(p.x - Math.sin(h) * 1.5)]; });
}
export const cityProblem = (f: CityMapFile): string | null => {
  const bad = inspectMap(f).find((p) => p.level === 'errore');
  if (bad) return bad.text;
  const steps = exitSteps(f);
  if (steps.length !== 5) return `${steps.length} uscite invece di 5`;
  if (new Set(f.places.map((p) => p.id)).size !== f.places.length) return 'due uscite con lo stesso nome';
  if (steps.some((s) => s < 0)) return 'una uscita non si raggiunge';
  return Math.min(...steps) < 38 ? 'una uscita è dietro l\'angolo della banca' : null;
};

/** First town that holds water, starting from this seed. `null` after twenty: someone else's town will do. */
export function generateCity(seed: number, onReject: (seed: number, why: string) => void = () => {}): CityMapFile | null {
  for (let i = 0; i < 20; i++) {
    const s = (seed + i * 7919) >>> 0, f = draw(s), why = f ? cityProblem(f) : 'non ci sta la banca o la chiatta';
    if (!why) return f;
    onReject(s, why);
  }
  return null;
}
