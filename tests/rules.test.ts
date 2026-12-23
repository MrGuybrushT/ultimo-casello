import { describe, expect, it } from 'vitest';
import { LIMIT, LOCK, Match, points, RELEASE, type Result } from '../src/shared/match';
import { NO_INPUT, type Vehicle } from '../src/shared/phys';
import { city, crew } from './city';

const quiet = (cops = 1, seed = 5) => new Match(city, crew(cops), seed, { traffic: false });
const run = (m: Match, ticks: number, each?: () => void) => { for (let i = 0; i < ticks && !m.result; i++) { each?.(); m.step(); } };
const put = (v: Vehicle, x: number, z: number, h = 0) => Object.assign(v, { x, z, h, vx: 0, vz: 0, yaw: 0, spin: 0 });
/** Somewhere quiet, far from the bank. */
const spot = (m: Match) => { const n = m.roads.nodes.find((q) => !q.closed && Math.hypot(q.x - m.thief.v.x, q.z - m.thief.v.z) > 300 && m.exits.every((e) => Math.hypot(q.x - e.x, q.z - e.z) > 80))!; return n; };
const front = (m: Match, i: number, back: number) => { const e = m.exits[i]; put(m.thief.v, e.x - Math.sin(e.h) * back, e.z - Math.cos(e.h) * back, e.h); };

describe('come finisce', () => {
  it('fuga: i primi due caselli sono chiusi, il terzo lo dice la radio e si apre', () => {
    const m = quiet();
    run(m, RELEASE + 1);
    expect(m.exits.every((e) => !e.vans.open)).toBe(true);
    front(m, 0, 14); run(m, 5);
    expect(m.exits[0].tried).toBe(true);
    expect(m.exits.some((e) => e.revealed)).toBe(false);
    front(m, 3, 14); run(m, 5);
    const last = m.exits.findIndex((e) => e.revealed);
    expect([1, 2, 4]).toContain(last);
    expect(m.exits[last].block.open).toBe(false);
    // the vans left there, and only there, too far away for him to watch
    expect(m.exits.map((e) => e.vans.open)).toEqual(m.exits.map((_, i) => i === last));
    expect(Math.hypot(m.exits[last].x - m.thief.v.x, m.exits[last].z - m.thief.v.z)).toBeGreaterThan(120);
    front(m, last, 25);
    m.thief.input = { ...NO_INPUT, throttle: 1 };
    run(m, 60 * 6);
    expect(m.result).toMatchObject({ winner: 'ladro', how: 'fuga', tried: 2, swaps: 0 });
  });
  it('punti: due in più a chi scappa con l\'auto di partenza, niente se l\'ha cambiata o non è scappato', () => {
    const r: Result = { winner: 'ladro', how: 'fuga', by: -1, seconds: 100, tried: 2, swaps: 0 };
    expect(points(r, 'ladro', false)).toBe(7);
    expect(points({ ...r, swaps: 1 }, 'ladro', false)).toBe(5);
    expect(points(r, 'polizia', false)).toBe(0);
    const caught: Result = { ...r, winner: 'polizia', how: 'arresto' };
    expect([points(caught, 'ladro', false), points(caught, 'polizia', true), points(caught, 'polizia', false)]).toEqual([2, 3, 2]);
    expect(points({ ...caught, how: 'tempo' }, 'polizia', false)).toBe(1);
  });
  it('un casello chiuso resta chiuso anche a tutta velocità', () => {
    const m = quiet();
    run(m, RELEASE);
    front(m, 0, 60);
    m.thief.input = { ...NO_INPUT, throttle: 1 };
    run(m, 60 * 5);
    expect(m.result?.how).not.toBe('fuga');
    expect(Match.at(m.exits[0], m.thief.v.x, m.thief.v.z).past).toBeLessThan(0);
  });
  it('arresto: fermo per 3 secondi con una volante accanto, e chi si muove la scampa', () => {
    const m = quiet(), n = spot(m);
    run(m, RELEASE + 1);
    put(m.thief.v, n.x, n.z); put(m.cops[0].v, n.x + 3, n.z);
    run(m, 90);
    expect(m.arrest).toBeGreaterThan(0.3);
    expect(m.result).toBeNull();
    put(m.cops[0].v, m.exits[0].x - 200, n.z); run(m, 60);
    expect(m.arrest).toBe(0);
    put(m.cops[0].v, n.x + 3, n.z); run(m, 200);
    expect(m.result).toMatchObject({ winner: 'polizia', how: 'arresto', by: 2 });
  });
  it('rottame', () => {
    const m = quiet();
    run(m, RELEASE);
    m.phys.hurt(m.thief.v, 2); run(m, 1);
    expect(m.result).toMatchObject({ winner: 'polizia', how: 'rottame' });
  });
  it('lago', () => {
    const m = quiet();
    run(m, RELEASE);
    put(m.thief.v, 80 * 8, 105 * 8); run(m, 60);
    expect(m.result).toMatchObject({ winner: 'polizia', how: 'lago' });
  });
  it('tempo: dopo otto minuti vince la polizia', () => {
    const m = quiet();
    run(m, LIMIT + 5);
    expect(m.result).toMatchObject({ winner: 'polizia', how: 'tempo', seconds: 480 });
  });
});

describe('le altre regole', () => {
  it('vantaggio: il ladro parte prima, la polizia comincia lontano', () => {
    const m = quiet(5), at = m.cops.map((c) => [c.v.x, c.v.z]);
    for (const c of m.cops) expect(Math.hypot(c.v.x - m.thief.v.x, c.v.z - m.thief.v.z)).toBeGreaterThan(249);
    for (const s of m.seats) s.input = { ...NO_INPUT, throttle: 1 };
    const x = m.thief.v.x;
    run(m, LOCK + 120);
    expect(Math.abs(m.thief.v.x - x)).toBeGreaterThan(10);
    m.cops.forEach((c, i) => expect(Math.hypot(c.v.x - at[i][0], c.v.z - at[i][1])).toBeLessThan(0.5));
  });
  it('cambio auto senza testimoni: la descrizione non vale più, il furto arriva dopo 20 secondi', () => {
    const m = quiet(), n = spot(m);
    run(m, RELEASE);
    const old = m.thief.v, other = m.vehicles.find((v) => v.spec.id === 'berlina')!;
    put(old, n.x, n.z); m.activate(other, n.x + 3, n.z, 0);
    m.thief.input = { ...NO_INPUT, action: true };
    run(m, 100);
    expect(m.thief.v).toBe(other);
    expect(m.wanted).toBe(old.id); // still looking for the old one
    m.thief.input = { ...NO_INPUT };
    run(m, 60 * 24);
    expect(m.wanted).toBe(-1);
    expect(m.hearsay).toBe(other.spec.name);
    // and an unrecognised car can't be arrested
    put(m.cops[0].v, other.x, other.z + 5.5); run(m, 240);
    expect(m.result).toBeNull();
  });
  it('il ladro sa che cosa lo ha tradito e dove: il furto, poi il pensionato', () => {
    const m = quiet(), n = spot(m), told: string[] = [];
    const listen = () => { for (const t of m.tells) { told.push(t.text); expect(Math.hypot(t.x - m.thief.v.x, t.z - m.thief.v.z)).toBeLessThan(8); } };
    run(m, RELEASE);
    const other = m.vehicles.find((v) => v.spec.id === 'berlina')!;
    put(m.thief.v, n.x, n.z); m.activate(other, n.x + 3, n.z, 0);
    m.thief.input = { ...NO_INPUT, action: true };
    for (let i = 0; i < 100; i++) { m.step(); listen(); }
    m.thief.input = { ...NO_INPUT };
    expect(told).toEqual([]); // nobody saw, nobody called, yet
    for (let i = 0; i < 60 * 20; i++) { m.step(); listen(); }
    expect(told).toEqual([`Furto segnalato: cercano una ${other.spec.name}`]);
    for (let i = 0; i < 60 * 45; i++) { m.step(); listen(); }
    expect(told).toContain('Pensionato al balcone');
  });
  it('cambio auto davanti a un poliziotto: inutile', () => {
    const m = quiet(), n = spot(m);
    run(m, RELEASE);
    const other = m.vehicles.find((v) => v.spec.id === 'berlina')!;
    put(m.thief.v, n.x, n.z); m.activate(other, n.x + 3, n.z, 0); put(m.cops[0].v, n.x, n.z + 12);
    m.thief.input = { ...NO_INPUT, action: true };
    const told: string[] = [];
    run(m, 100, () => told.push(...m.tells.map((t) => t.text)));
    expect(m.wanted).toBe(other.id);
    expect(told).toEqual(['Cambio visto dalla polizia']);
  });
  it('posto di blocco: si sfonda veloce, costa carrozzeria; la volante passa, i lavori no', () => {
    const find = (kind: string) => { for (let s = 1; ; s++) { const m = quiet(1, s), b = m.phys.blocks.find((q) => q.kind === kind); if (b) return { m, b }; } };
    const charge = (m: Match, b: { x: number; z: number; h: number }, v: Vehicle) => { put(v, b.x - Math.sin(b.h) * 14, b.z - Math.cos(b.h) * 14, b.h); v.vx = Math.sin(b.h) * 20; v.vz = Math.cos(b.h) * 20; run(m, 60, () => told.push(...m.tells.map((t) => t.text))); return (v.x - b.x) * Math.sin(b.h) + (v.z - b.z) * Math.cos(b.h); };
    const told: string[] = [];
    const a = find('posto'); run(a.m, RELEASE);
    expect(charge(a.m, a.b, a.m.cops[0].v)).toBeGreaterThan(0);
    expect(a.b.open).toBe(false);
    expect(charge(a.m, a.b, a.m.thief.v)).toBeGreaterThan(0);
    expect(a.b.open).toBe(true);
    expect(told).toEqual(['Posto di blocco sfondato']);
    expect(a.m.thief.v.damage).toBeGreaterThan(0.05);
    const c = find('lavori'); run(c.m, RELEASE);
    expect(charge(c.m, c.b, c.m.thief.v)).toBeLessThan(0);
  });
  it('una volante guidata da una persona passa da ogni posto di blocco senza un graffio, dai due lati e a ogni velocità', () => {
    const m = new Match(city, crew(1), 5, { traffic: false }), c = m.cops[0];
    run(m, RELEASE + 5);
    let passed = 0;
    for (const b of m.phys.blocks.filter((q) => q.kind === 'posto')) for (const back of [0, Math.PI]) for (const v of [3, 12, 24, 35]) for (const side of [-0.4, 0, 0.4]) {
      const h = b.h + back, s = Math.sin(h), k = Math.cos(h);
      put(c.v, b.x - s * 6 - k * side * b.half, b.z - k * 6 + s * side * b.half, h);
      Object.assign(c.v, { vx: s * v, vz: k * v, damage: 0 });
      c.input = { ...NO_INPUT, throttle: 1 };
      for (let i = 0; i < 200 && (c.v.x - b.x) * s + (c.v.z - b.z) * k < 5; i++) m.step();
      expect((c.v.x - b.x) * s + (c.v.z - b.z) * k).toBeGreaterThanOrEqual(5);
      expect(c.v.damage).toBe(0); expect(b.open).toBe(false); passed++;
    }
    expect(passed).toBeGreaterThan(100);
  });
  it('volante distrutta: torna dopo 8 secondi, intera', () => {
    const m = quiet(), c = m.cops[0];
    run(m, RELEASE);
    m.phys.hurt(c.v, 2); run(m, 2);
    expect(c.out).toBeGreaterThan(7.9);
    run(m, 60 * 8 + 5);
    expect(c.out).toBe(0);
    expect(c.v).toMatchObject({ damage: 0, wreck: 0, driven: true });
  });
  it('stesso seed, stessa partita', () => {
    const play = () => { const m = new Match(city, crew(3, true), 77); run(m, 60 * 40); return m.live.map((v) => `${v.id}:${v.x},${v.z},${v.h}`).join(); };
    expect(play()).toBe(play());
  });
});
