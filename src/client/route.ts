import type { City } from '../shared/citymap';
import { under } from '../shared/closures';
import type { Block } from '../shared/phys';
import type { Hud } from '../shared/protocol';
import { RULES } from '../shared/rules';

export interface Spot { x: number; z: number }
/** A point of the way there, and where the street goes from it. */
export interface Step extends Spot { h: number }

/** Costs, in tenths of a cell. A crash can be squeezed past, slowly; a U-turn is worth going round the block for. */
const STEP = 10, KEPT = 7, PLAZA = 35, CRASH = 60, TURN = 9, BACK = 70;
const DX = [0, 1, 0, -1], DY = [1, 0, -1, 0]; // same order as headings: 0, 90, 180, 270

/**
 * Where a patrol car should be going, from what its driver has been told and nothing else: the freshest between the last
 * contact and the last phone call. Null when there is no news, or when the thief is right there and looking up is better.
 */
export function goalOf(hud: Hud, me: Spot): Spot | null {
  const c = hud.contact, r = hud.reports.at(-1), called = r ? (1 - r[3]) * RULES.reports.last : Infinity;
  const goal = c && (c.live || c.age <= called) ? c : r ? { x: r[0], z: r[1] } : null;
  if (!goal || Math.hypot(goal.x - me.x, goal.z - me.z) < (c?.live && goal === c ? 45 : 20)) return null;
  return { x: goal.x, z: goal.z };
}

/** Shortest way for a police car: bars open, building sites and armoured vans don't. `kept`: cells of the way it was already on. */
export function findRoute(city: City, blocks: Block[], from: Spot & { h: number }, to: Spot, kept?: Set<number>): Step[] | null {
  const { width: W, height: H, cell: C } = city.file, cost = new Uint8Array(W * H);
  for (let i = 0; i < cost.length; i++) { const c = city.code(i % W, Math.floor(i / W)); cost[i] = c === '#' || c === 'w' ? (kept?.has(i) ? KEPT : STEP) : c === '=' || c === 'a' ? PLAZA : 0; }
  for (const b of blocks) if (!b.open && b.kind !== 'posto' && b.kind !== 'casello') for (const i of under(city, b)) cost[i] = b.kind === 'incidente' ? CRASH : 0;
  const start = snap(cost, W, H, from.x / C, from.z / C), goal = snap(cost, W, H, to.x / C, to.z / C);
  if (start < 0 || goal < 0) return null;

  // states are cell and direction, so that turning can cost something; small whole costs, so buckets instead of a heap
  const best = new Int32Array(W * H * 4).fill(1e9), prev = new Int32Array(W * H * 4).fill(-1), buckets: number[][] = [];
  const reach = (s: number, d: number, p: number) => { if (d >= best[s]) return; best[s] = d; prev[s] = p; (buckets[d] ??= []).push(s); };
  const ahead = (Math.round(from.h / (Math.PI / 2)) % 4 + 4) % 4;
  reach(start * 4 + ahead, 0, -1);
  let end = -1;
  for (let d = 0; d < buckets.length && end < 0; d++) for (const s of buckets[d] ?? []) {
    if (best[s] !== d) continue;
    const cell = s >> 2, dir = s & 3, x = cell % W, y = (cell - x) / W;
    if (cell === goal) { end = s; break; }
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k], ny = y + DY[k], n = ny * W + nx, turn = (k - dir + 4) % 4;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || !cost[n]) continue;
      reach(n * 4 + k, d + cost[n] + (turn === 0 ? 0 : turn === 2 ? BACK : TURN), s);
    }
  }
  if (end < 0) return null;
  const states: number[] = [];
  for (let s = end; s >= 0; s = prev[s]) states.push(s);
  states.reverse();

  // down the middle of the street, whichever of its lanes the search happened to pick
  const road = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && city.code(x, y) === '#';
  return states.map((s, i) => {
    const cell = s >> 2, x = cell % W, y = (cell - x) / W, dir = (states[i + 1] ?? s) & 3, sx = DY[dir] ? 1 : 0, sy = 1 - sx;
    let a = 0, b = 0;
    while (a < 5 && road(x + sx * (a + 1), y + sy * (a + 1))) a++;
    while (b < 5 && road(x - sx * (b + 1), y - sy * (b + 1))) b++;
    const off = a + b < 5 ? (a - b) / 2 : NaN; // a crossing: decided below
    return { x: (x + 0.5) * C, z: (y + 0.5) * C, h: (dir * Math.PI) / 2, off, sx, sy, dir };
  }).map((p, i, all) => {
    let off = p.off;
    for (let k = 1; Number.isNaN(off) && k < 6; k++) for (const q of [all[i - k], all[i + k]]) if (q && q.dir === p.dir && !Number.isNaN(q.off)) { off = q.off; break; }
    if (Number.isNaN(off) || !cost[Math.floor((p.z + p.sy * off * C) / C) * W + Math.floor((p.x + p.sx * off * C) / C)]) off = 0;
    return { x: p.x + p.sx * off * C, z: p.z + p.sy * off * C, h: p.h };
  });
}
/** Nearest cell a car can stand on. */
function snap(cost: Uint8Array, W: number, H: number, fx: number, fy: number): number {
  let best = -1, bd = Infinity;
  const cx = Math.floor(fx), cy = Math.floor(fy);
  for (let r = 0; r < 14 && best < 0; r++) for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) {
    if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r || !cost[y * W + x]) continue;
    const d = (x + 0.5 - fx) ** 2 + (y + 0.5 - fy) ** 2;
    if (d < bd) { bd = d; best = y * W + x; }
  }
  return best;
}

/** Remembers the way between one look and the next: it changes when the news does, not when the car wobbles. */
export class Guide {
  way: Step[] = [];
  private goal = -1;
  private asked = -Infinity;
  private shut = -1;
  reset() { this.way = []; this.goal = -1; this.asked = -Infinity; }
  /** `now` in seconds. */
  update(now: number, city: City, blocks: Block[], me: Spot & { h: number }, goal: Spot | null): Step[] {
    if (!goal) { this.reset(); return this.way; }
    const { cell: C, width: W } = city.file, id = Math.floor(goal.z / (2 * C)) * W + Math.floor(goal.x / (2 * C)), shut = blocks.filter((b) => !b.open).length;
    let near = 0, nd = Infinity;
    this.way.forEach((p, i) => { const d = Math.hypot(p.x - me.x, p.z - me.z); if (d < nd) { nd = d; near = i; } });
    if (near > 0) this.way = this.way.slice(near);
    if (now - this.asked > 0.6 && (id !== this.goal || shut !== this.shut || nd > 1.8 * C)) {
      this.asked = now; this.goal = id; this.shut = shut;
      const kept = new Set<number>();
      for (const p of this.way) for (const [ox, oz] of [[0, 0], [C / 2, 0], [-C / 2, 0], [0, C / 2], [0, -C / 2]]) kept.add(Math.floor((p.z + oz) / C) * W + Math.floor((p.x + ox) / C));
      this.way = findRoute(city, blocks, me, goal, kept) ?? [];
    }
    return this.way;
  }
}
