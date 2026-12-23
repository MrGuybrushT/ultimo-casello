import { describe, expect, it } from 'vitest';
import { cityProblem, generateCity } from '../src/shared/citygen';
import { buildCity } from '../src/shared/citymap';
import { DOOR, exitsOf, flood, makeMaze, under } from '../src/shared/closures';
import { mulberry32 } from '../src/shared/rng';
import { RULES } from '../src/shared/rules';
import { RoadGraph } from '../src/shared/roads';

const seeds = (n: number) => Array.from({ length: n }, (_, i) => (i + 1) * 1000003);

describe('città procedurale', () => {
  it('200 seed: mappa valida, cinque uscite raggiungibili anche a strade chiuse, nessuna corsia nel nulla', () => {
    for (const seed of seeds(200)) {
      const f = generateCity(seed);
      expect(f, `seed ${seed}: venti tentativi a vuoto`).not.toBeNull();
      expect(cityProblem(f!), `seed ${seed}`).toBeNull();
      const city = buildCity(f!), C = f!.cell, W = f!.width, bank = city.place('banca'), m = makeMaze(city, mulberry32(seed)), shut = new Set<number>();
      expect(new Set(exitsOf(city).map((e) => e.name)).size).toBe(5);
      for (const b of m.blocks) if (b.kind !== 'casello') for (const i of under(city, b)) shut.add(i);
      const reach = flood(city, [Math.floor(bank.x / C), Math.floor(bank.z / C)], shut);
      for (const e of m.exits) expect(reach[Math.floor((e.z - Math.cos(e.h) * DOOR) / C) * W + Math.floor((e.x - Math.sin(e.h) * DOOR) / C)], `seed ${seed}, ${e.name}`).toBeGreaterThanOrEqual(0);
      // whichever toll he burns second, another one is far enough for its vans to leave unseen
      for (const a of m.exits) expect(m.exits.filter((q) => Math.hypot(q.x - a.x, q.z - a.z) > RULES.exits.unseen + RULES.exits.trigger).length, `seed ${seed}, ${a.name}`).toBeGreaterThanOrEqual(2);
      const roads = new RoadGraph(city);
      roads.close(m.closed);
      expect(roads.nodes.filter((n) => !n.closed && !n.next.length), `seed ${seed}: vicolo cieco`).toHaveLength(0);
    }
  });
  it('stesso seed stessa città, seed diverso altra città', () => {
    expect(generateCity(42)).toEqual(generateCity(42));
    expect(new Set(seeds(50).map((s) => generateCity(s)!.ground.join(''))).size).toBe(50);
  });
});
