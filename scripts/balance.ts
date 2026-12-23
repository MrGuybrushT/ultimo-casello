/** Bots against bots. Measures balance, not fun: that one is judged by people. `npm run balance -- [partite] [poliziotti] [primo seed] [disegnata]`. Senza l'ultima parola, ogni partita ha la sua città. */
import { readFileSync } from 'node:fs';
import { generateCity } from '../src/shared/citygen';
import { buildCity } from '../src/shared/citymap';
import { parseMap } from '../src/shared/mapfile';
import { Match } from '../src/shared/match';

const [games = 40, cops = 3, first = 1] = process.argv.slice(2, 5).map(Number), drawn = process.argv[5] === 'disegnata';
const fixed = buildCity(parseMap(JSON.parse(readFileSync('content/maps/ultimo-casello.json', 'utf8'))));
const how: Record<string, number> = {}, length: number[] = [], tried: number[] = [];
const good: number[] = [];
let swaps = 0, wins = 0, ticks = 0, seen = 0;
const t0 = performance.now();
for (let g = 0; g < games; g++) {
  const map = drawn ? null : generateCity((first + g) * 1000003), m = new Match(map ? buildCity(map) : fixed, Array.from({ length: cops + 1 }, (_, i) => ({ id: i, name: `Bot ${i}`, bot: true, role: i ? ('polizia' as const) : ('ladro' as const) })), first + g);
  while (!m.result) { m.step(); ticks++; if (m.contact?.live) seen++; }
  const r = m.result;
  how[r.how] = (how[r.how] ?? 0) + 1; length.push(r.seconds); tried.push(r.tried); swaps += r.swaps;
  if (r.winner === 'ladro') { wins++; good.push(r.seconds); }
}
const ms = performance.now() - t0, q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)];
console.log(JSON.stringify({ partite: games, poliziotti: cops, ladro: `${Math.round((wins / games) * 100)}%`, esiti: how, durata: { p10: q(length, 0.1), mediana: q(length, 0.5), p90: q(length, 0.9) }, fughe: good.length ? { mediana: q(good, 0.5), max: Math.max(...good) } : null, caselliProvati: q(tried, 0.5), cambiAuto: +(swaps / games).toFixed(1), inVista: `${Math.round((seen / ticks) * 100)}%`, msPerTick: +(ms / ticks).toFixed(3) }));
