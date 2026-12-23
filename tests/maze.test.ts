import { describe, expect, it } from 'vitest';
import { DOOR, flood, makeMaze, under } from '../src/shared/closures';
import { mulberry32 } from '../src/shared/rng';
import { RoadGraph } from '../src/shared/roads';
import { city } from './city';

const C = city.file.cell, W = city.file.width, bank = city.place('banca');
const cell = (x: number, z: number): [number, number] => [Math.floor(x / C), Math.floor(z / C)];

describe('labirinto', () => {
  it('con 200 seed diversi si arriva sempre a tutti e cinque i caselli', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const m = makeMaze(city, mulberry32(seed)), shut = new Set<number>();
      // every cell a closure touches counts as shut, bars and accidents included
      for (const b of m.blocks) if (b.kind !== 'casello') for (const i of under(city, b)) shut.add(i);
      const reach = flood(city, cell(bank.x, bank.z), shut);
      expect(m.exits).toHaveLength(5);
      for (const e of m.exits) { const [x, y] = cell(e.x - Math.sin(e.h) * DOOR, e.z - Math.cos(e.h) * DOOR); expect(reach[y * W + x], `seed ${seed}, ${e.name}`).toBeGreaterThanOrEqual(0); }
      expect(m.blocks.length, `seed ${seed}`).toBeGreaterThan(10 + 30);
    }
  });
  it('due partite non hanno le stesse strade chiuse', () => {
    const sig = (s: number) => makeMaze(city, mulberry32(s)).blocks.slice(10).map((b) => `${b.x},${b.z}`).join();
    expect(sig(1)).not.toBe(sig(2));
    expect(sig(7)).toBe(sig(7));
  });
  it('nessuna corsia porta dentro una chiusura e nessuna finisce nel nulla', () => {
    for (const seed of [1, 2, 3]) {
      const roads = new RoadGraph(city);
      roads.close(makeMaze(city, mulberry32(seed)).closed);
      const open = roads.nodes.filter((n) => !n.closed);
      expect(open.some((n) => n.next.some((l) => roads.nodes[l.to].closed))).toBe(false);
      expect(open.filter((n) => !n.next.length)).toHaveLength(0);
    }
  });
});
