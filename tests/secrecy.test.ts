import { describe, expect, it } from 'vitest';
import { View } from '../src/server/view';
import { Match } from '../src/shared/match';
import type { Snapshot } from '../src/shared/protocol';
import { city, crew } from './city';

/** Every pair of neighbouring numbers in a message, with the way to get there. */
function pairs(o: unknown, path = '', out: [string, number, number][] = []) {
  if (Array.isArray(o)) o.forEach((v, i) => { if (typeof v === 'number' && typeof o[i + 1] === 'number') out.push([path, v, o[i + 1] as number]); else pairs(v, `${path}[]`, out); });
  else if (o && typeof o === 'object') {
    const q = o as Record<string, unknown>;
    if (typeof q.x === 'number' && typeof q.z === 'number') out.push([path, q.x, q.z]);
    for (const [k, v] of Object.entries(q)) pairs(v, `${path}.${k}`, out);
  }
  return out;
}

describe('quello che la polizia non deve sapere', () => {
  // seeds where he is seen for a while and hidden for a while: the two counters at the end refuse a match that proves nothing
  for (const seed of [11, 12, 13, 15]) it(`partita ${seed}: nessun messaggio dice dov'è il ladro a chi non lo vede`, () => {
    const m = new Match(city, crew(3, true), seed), views = m.cops.map((s) => new View(m, s));
    let hidden = 0, shown = 0, told = 0;
    const known = m.cops.map(() => new Map<number, true>());
    while (!m.result && m.tick < 60 * 200) {
      m.step();
      views.forEach((v) => v.watch());
      const t = m.thief.v, seers = m.cops.filter((c) => c.sees.has(t.id));
      if (seers.length) told = m.tick;
      if (m.tick % 2) continue;
      views.forEach((view, i) => {
        const s: Snapshot = view.snapshot(0), text = JSON.stringify(s), sees = view.seat.sees.has(t.id);
        for (const a of s.rm ?? []) known[i].delete(a);
        for (const [a] of s.add ?? []) known[i].set(a, true);
        for (const [a] of s.d ?? []) expect(known[i].has(a), 'auto mai presentata').toBe(true);
        // who is who, asked to the server's own books: every car sent must be one this seat sees right now, where it really is
        const owner = new Map([...(view as unknown as { alias: Map<number, number> }).alias].map(([id, a]) => [a, id]));
        for (const [a, x, z] of s.d ?? []) {
          const id = owner.get(a)!, o = m.vehicles[id];
          expect(view.seat.sees.has(id), 'auto fuori vista').toBe(true);
          expect(sees || id !== t.id, 'il ladro, a chi non lo vede').toBe(true);
          expect(Math.hypot(o.x - x, o.z - z), 'posizione di qualcun altro').toBeLessThan(0.05);
        }
        expect(known[i].size).toBeLessThanOrEqual(view.seat.sees.size);
        expect(text).not.toMatch(/ladro|sirens|"hold"|"swap"|"heat"|"model"|"tell"/);
        for (const e of s.hud?.exits ?? []) expect(e.open && !m.exits.find((q) => q.id === e.id)!.block.open, 'ultimo casello rivelato').toBe(false);
        // a mate hidden by the same corner may legitimately be bumper to bumper with him: his own place on the map is not a leak
        const near = pairs(s).filter(([p, x, z]) => Math.hypot(x - t.x, z - t.z) < 3 && !p.startsWith('.me') && !p.startsWith('.hud.mates'));
        if (sees) { shown++; return; }
        hidden++;
        for (const [p] of near) {
          if (p === '.hud.contact') expect(m.tick - told, 'contatto senza che nessuno guardi').toBeLessThan(60 * 26);
          else if (p === '.hud.reports[]') continue; // deliberately wrong by up to 60 m, may be right by luck
          else if (p === '.blk[]' || p === '.blk[].rects[]') continue; // roadblocks are public knowledge
          else if (p === '.d[]') continue; // checked by identity above: an innocent car can be bumper to bumper with him
          else if (p === '.ev[]') expect(m.seesPoint(view.seat, t.x, t.z) || Math.hypot(view.seat.v.x - t.x, view.seat.v.z - t.z) < 90).toBe(true);
          else throw new Error(`tick ${m.tick}: posizione del ladro in ${p}`);
        }
      });
    }
    expect(hidden).toBeGreaterThan(1000);
    expect(shown).toBeGreaterThan(20);
  });

  it('il ladro non riceve strade chiuse che non ha visto, né volanti fuori vista', () => {
    const m = new Match(city, crew(3, true), 21), v = new View(m, m.thief), got = new Set<number>();
    for (let i = 0; i < 60 * 60 && !m.result; i++) {
      m.step(); v.watch();
      const s = v.snapshot(0);
      for (const b of s.blk ?? []) { got.add(b.id); expect(b.kind === 'casello' || b.kind === 'furgoni' || Math.hypot(b.x - m.thief.v.x, b.z - m.thief.v.z) < 95).toBe(true); }
      expect(s.hud?.mates).toBeUndefined(); expect(s.hud?.contact).toBeUndefined();
    }
    expect(got.size).toBeLessThan(m.phys.blocks.length);
  });

  it('il ladro riceve gli stessi cerchi della polizia e il proprio livello', () => {
    const heat = new Set<number>();
    let circles = 0, tells = 0;
    for (const seed of [21, 22, 23, 24]) for (let i = 0, m = new Match(city, crew(3, true), seed), v = new View(m, m.thief), w = new View(m, m.cops[0]); i < 60 * 120 && !m.result; i++) {
      m.step(); v.watch(); w.watch();
      const s = v.snapshot(0), q = w.snapshot(0);
      tells += s.tell?.length ?? 0;
      if (!s.hud) continue;
      expect(s.hud.reports).toEqual(q.hud!.reports);
      for (const [, , , life] of s.hud.reports) { circles++; expect(life).toBeGreaterThanOrEqual(0); expect(life).toBeLessThanOrEqual(1); }
      if (s.hud.heat === 2) expect(m.cops.some((c) => c.sees.has(m.thief.v.id))).toBe(true);
      heat.add(s.hud.heat!);
    }
    expect(circles).toBeGreaterThan(0); expect(tells).toBeGreaterThan(0); expect(heat.has(1) && heat.has(2)).toBe(true);
  });

  it('chi non passa di lì non sa che i furgoni dell\'ultimo casello sono partiti', () => {
    const m = new Match(city, crew(1), 5, { traffic: false }), c = m.cops[0];
    for (const i of [0, 3]) { const e = m.exits[i]; while (m.tick < 900) m.step(); Object.assign(m.thief.v, { x: e.x - Math.sin(e.h) * 14, z: e.z - Math.cos(e.h) * 14, h: e.h, vx: 0, vz: 0 }); for (let k = 0; k < 5; k++) m.step(); }
    const last = m.exits.find((e) => e.revealed)!, id = last.vans.id;
    expect(last.vans.open).toBe(true);
    Object.assign(c.v, { x: m.exits[0].x - Math.sin(m.exits[0].h) * 40, z: m.exits[0].z - Math.cos(m.exits[0].h) * 40 }); m.step();
    const v = new View(m, c), first = v.snapshot(0); // even somebody who has just come back in
    expect(first.blk!.filter((b) => b.kind === 'furgoni').map((b) => b.open)).toEqual([false, false, false, false, false]);
    m.step(); expect(v.snapshot(0).op ?? []).not.toContain(id);
    Object.assign(c.v, { x: last.x - Math.sin(last.h) * 30, z: last.z - Math.cos(last.h) * 30 }); m.step();
    expect(v.snapshot(0).op).toContain(id);
    expect(new View(m, m.thief).snapshot(0).blk!.find((b) => b.id === id)!.open).toBe(true);
  });

  it('il numero di un\'auto cambia a ogni avvistamento', () => {
    const m = new Match(city, crew(1), 3, { traffic: false }), c = m.cops[0], v = new View(m, c), t = m.thief.v, names = new Set<number>();
    for (let k = 0; k < 6; k++) {
      Object.assign(c.v, k % 2 ? { x: 100, z: 100 } : { x: t.x, z: t.z + 12 });
      for (let i = 0; i < 60; i++) m.step();
      for (const [a] of v.snapshot(0).add ?? []) names.add(a);
    }
    expect(names.size).toBe(3);
  });
});
