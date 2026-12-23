import type { City } from './citymap';
import type { Block, BlockKind } from './phys';
import type { Rect } from './geom';
import { RULES } from './rules';

export interface Exit { id: string; name: string; x: number; z: number; h: number; radius: number; block: Block; /** Armoured vans parked across the way in. */ vans: Block; tried: boolean; revealed: boolean }
export interface Maze { blocks: Block[]; exits: Exit[]; /** Cells no lane goes through any more. */ closed: Set<number> }

const NAMES: Record<string, string> = { casello_dogana: 'Casello Dogana', casello_sud: 'Casello Sud', casello_est: 'Casello Est', casello_ovest: 'Casello Ovest', casello_nord: 'Casello Nord', casello_chiatta: 'Chiatta' };
/** Up to the wall of the houses: the pavement is 2.2 m and a car is 1.9. */
const PAVEMENT = 2.6;
const GAP = 3.7;
/** Share of each kind of closure; the rest are police bars, a wall for the thief and an open door for everybody else. */
const MIX = { lavori: 0.22, incidente: 0.11 };
/** Half the depth of a building site: room for the machines behind the barriers. */
export const WORKS = 1.25;
/** Metres before the gate where the vans stand, and half their width. */
export const VANS = { back: 7, thick: 1.15 };

/** Slab across a street: `h` is where the street goes, `from`..`to` metres sideways from its axis. */
function slab(x: number, z: number, h: number, from: number, to: number, thick: number): Rect {
  const mid = (from + to) / 2, rx = -Math.cos(h), rz = Math.sin(h);
  return { x: x + rx * mid, z: z + rz * mid, h: h + Math.PI / 2, w: thick, l: (to - from) / 2 };
}

/** Cells you can count on when promising there is a way out. */
const sure = (city: City, x: number, y: number) => '#=aw'.includes(city.code(x, y));

/** Steps from a cell to everywhere, walking on tarmac, avoiding `shut`. */
export function flood(city: City, from: [number, number], shut: Set<number>): Int32Array {
  const { width: W, height: H } = city.file, out = new Int32Array(W * H).fill(-1), start = from[1] * W + from[0], queue = [start];
  out[start] = 0;
  for (const i of queue) {
    const x = i % W, y = (i - x) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, j = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || out[j] >= 0 || shut.has(j) || !sure(city, nx, ny)) continue;
      out[j] = out[i] + 1;
      queue.push(j);
    }
  }
  return out;
}

/** Where you are when you can say you've reached a toll: a cell clear of the vans. */
export const DOOR = 18;
/** The cells a closure stands on. */
export function under(city: City, b: Block): number[] {
  const { cell: C, width: W } = city.file, out = new Set<number>();
  for (let d = -b.half + 1; d < b.half; d += 2) out.add(Math.floor((b.z + Math.sin(b.h) * d) / C) * W + Math.floor((b.x - Math.cos(b.h) * d) / C));
  return [...out];
}

export function exitsOf(city: City): Exit[] {
  return city.file.places.filter((p) => p.id.startsWith('casello_')).map((p, i, all) => {
    const q = city.place(p.id), half = q.radius + PAVEMENT, vx = q.x - Math.sin(q.h) * VANS.back, vz = q.z - Math.cos(q.h) * VANS.back;
    return {
      id: p.id, name: NAMES[p.id] ?? p.id, x: q.x, z: q.z, h: q.h, radius: q.radius, tried: false, revealed: false,
      block: { id: i, kind: 'casello', x: q.x, z: q.z, h: q.h, half: q.radius, open: false, rects: [slab(q.x, q.z, q.h, -half, half, 0.45)] },
      vans: { id: all.length + i, kind: 'furgoni', x: vx, z: vz, h: q.h, half: q.radius, open: false, rects: [slab(vx, vz, q.h, -half, half, VANS.thick)] },
    };
  });
}

/**
 * A different labyrinth every time: streets shut at random, one by one, each kept only if every exit can still be
 * reached from the bank. Accidents and police bars count as shut here, so the promise holds for the timid too.
 */
export function makeMaze(city: City, rand: () => number, count: number = RULES.closures.count): Maze {
  const { width: W, height: H, cell: C } = city.file, exits = exitsOf(city), bank = city.place('banca');
  const cellOf = (x: number, z: number): [number, number] => [Math.floor(x / C), Math.floor(z / C)];
  const road = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && city.code(x, y) === '#';
  const run = (x: number, y: number, dx: number, dy: number) => { let n = 0; while (n < 6 && road(x + dx * (n + 1), y + dy * (n + 1))) n++; return n; };
  const home = cellOf(bank.x, bank.z), doors = exits.map((e) => cellOf(e.x - Math.sin(e.h) * DOOR, e.z - Math.cos(e.h) * DOOR));
  const keep = [home, ...doors], shut = new Set(exits.flatMap((e) => under(city, e.vans))), blocks: Block[] = [...exits.map((e) => e.block), ...exits.map((e) => e.vans)];
  const streets: [number, number][] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (road(x, y)) streets.push([x, y]);

  for (let tries = 0, made = 0; tries < count * 8 && made < count; tries++) {
    const [x, y] = streets[Math.floor(rand() * streets.length)];
    const e = run(x, y, 1, 0), w = run(x, y, -1, 0), s = run(x, y, 0, 1), n = run(x, y, 0, -1), wide = e + w + 1, tall = n + s + 1;
    const along = tall <= 2 && wide > 4 && e >= 2 && w >= 2 ? 'x' : wide <= 2 && tall > 4 && n >= 2 && s >= 2 ? 'y' : null; // straight stretches only
    if (!along) continue;
    const cells = along === 'x' ? Array.from({ length: tall }, (_, i) => [x, y - n + i]) : Array.from({ length: wide }, (_, i) => [x - w + i, y]);
    if (keep.some(([kx, ky]) => cells.some(([cx, cy]) => Math.abs(cx - kx) + Math.abs(cy - ky) < RULES.closures.keepClear))) continue;
    const near = blocks.some((b) => Math.hypot(b.x - (x + 0.5) * C, b.z - (y + 0.5) * C) < 32);
    if (near) continue;
    const ids = cells.map(([cx, cy]) => cy * W + cx);
    ids.forEach((i) => shut.add(i));
    const reach = flood(city, home, shut);
    if (!doors.every(([dx, dy]) => reach[dy * W + dx] >= 0)) { ids.forEach((i) => shut.delete(i)); continue; }
    made++;
    const half = (cells.length * C) / 2, cx = along === 'x' ? (x + 0.5) * C : cells[0][0] * C + half, cz = along === 'x' ? cells[0][1] * C + half : (y + 0.5) * C;
    const h = along === 'x' ? Math.PI / 2 : 0, roll = rand(), kind: BlockKind = roll < MIX.lavori ? 'lavori' : roll < MIX.lavori + MIX.incidente ? 'incidente' : 'posto', side = rand() < 0.5 ? 1 : -1;
    const a = -half - PAVEMENT, b = half + PAVEMENT;
    const rects = kind !== 'incidente' ? [slab(cx, cz, h, a, b, kind === 'lavori' ? WORKS + 0.1 : 0.35)]
      : side > 0 ? [slab(cx, cz, h, a, half - GAP, 0.95), slab(cx, cz, h, half, b, 0.5)] : [slab(cx, cz, h, GAP - half, b, 0.95), slab(cx, cz, h, a, -half, 0.5)];
    blocks.push({ id: blocks.length, kind, x: cx, z: cz, h, half, open: false, rects });
  }

  const closed = new Set(shut);
  for (const e of exits) for (let d = -VANS.back - 3; d < 5 * C; d += 4) for (let r = -e.radius + 2; r < e.radius; r += 4) {
    const [cx, cy] = cellOf(e.x + Math.sin(e.h) * d - Math.cos(e.h) * r, e.z + Math.cos(e.h) * d + Math.sin(e.h) * r);
    if (road(cx, cy)) closed.add(cy * W + cx);
  }
  return { blocks, exits, closed };
}
