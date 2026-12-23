import { describe, expect, it } from 'vitest';
import { findRoute, goalOf, Guide } from '../src/client/route';
import { makeMaze, under } from '../src/shared/closures';
import type { Hud } from '../src/shared/protocol';
import { mulberry32 } from '../src/shared/rng';
import { city } from './city';

const C = city.file.cell, W = city.file.width, bank = city.place('banca');
const cell = (p: { x: number; z: number }) => Math.floor(p.z / C) * W + Math.floor(p.x / C);
const hud = (h: Partial<Hud>): Hud => ({ left: 400, lock: 0, arrest: 0, exits: [], reports: [], contact: null, ...h });

describe('percorso consigliato alla polizia', () => {
  it('arriva davvero, un passo alla volta, senza cantieri né furgoni', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const m = makeMaze(city, mulberry32(seed)), shut = new Set(m.blocks.filter((b) => b.kind === 'lavori' || b.kind === 'furgoni').flatMap((b) => under(city, b)));
      for (const e of m.exits) {
        const to = { x: e.x - Math.sin(e.h) * 30, z: e.z - Math.cos(e.h) * 30 }, way = findRoute(city, m.blocks, bank, to)!;
        expect(way, `seed ${seed}, ${e.name}`).not.toBeNull();
        const last = way.at(-1)!;
        expect(Math.hypot(last.x - to.x, last.z - to.z)).toBeLessThan(25);
        way.forEach((p, i) => { expect(shut.has(cell(p)), `seed ${seed}, ${e.name}, passo ${i}`).toBe(false); if (i) expect(Math.hypot(p.x - way[i - 1].x, p.z - way[i - 1].z)).toBeLessThan(30); });
      }
    }
  });
  it('va verso la notizia più fresca, e tace senza notizie o quando il ladro è lì davanti', () => {
    const me = { x: 0, z: 0 }, old = { x: 300, z: 0, h: 0, age: 12, live: false };
    expect(goalOf(hud({}), me)).toBeNull();
    expect(goalOf(hud({ contact: old }), me)).toEqual({ x: 300, z: 0 });
    expect(goalOf(hud({ contact: old, reports: [[0, 200, 60, 0.9]] }), me)).toEqual({ x: 0, z: 200 });
    expect(goalOf(hud({ contact: { ...old, live: true, age: 0.5 }, reports: [[0, 200, 60, 0.99]] }), me)).toEqual({ x: 300, z: 0 });
    expect(goalOf(hud({ contact: { ...old, x: 30, live: true, age: 0 } }), me)).toBeNull();
  });
  it('non balla: stessa notizia stessa via, e una notizia un po\' spostata non la ribalta', () => {
    const m = makeMaze(city, mulberry32(3)), e = m.exits[0], g = new Guide(), to = { x: e.x - Math.sin(e.h) * 60, z: e.z - Math.cos(e.h) * 60 };
    let now = 0, flips = 0, me = { ...bank };
    let way = g.update(now, city, m.blocks, me, to), ahead = way.slice(0, 12);
    expect(way.length).toBeGreaterThan(20);
    for (let i = 0; i < 400 && way.length > 14; i++) {
      now += 0.1;
      const p = way[Math.min(1, way.length - 1)], d = Math.hypot(p.x - me.x, p.z - me.z) || 1, k = Math.min(1, 2.2 / d);
      me = { ...me, x: me.x + (p.x - me.x) * k, z: me.z + (p.z - me.z) * k, h: p.h };
      way = g.update(now, city, m.blocks, me, { x: to.x + Math.sin(i / 7) * 25, z: to.z + Math.cos(i / 5) * 25 });
      const known = new Set(way.map(cell));
      if (ahead.slice(3, 9).some((q) => !known.has(cell(q)) && !way.some((w) => Math.hypot(w.x - q.x, w.z - q.z) < 12))) flips++;
      ahead = way.slice(0, 12);
    }
    expect(flips).toBeLessThanOrEqual(1);
  });
});
