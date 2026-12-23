import { readFileSync } from 'node:fs';
import { buildCity } from '../src/shared/citymap';
import { parseMap } from '../src/shared/mapfile';
import type { Role, SeatInit } from '../src/shared/match';

export const map = parseMap(JSON.parse(readFileSync('content/maps/ultimo-casello.json', 'utf8')));
export const city = buildCity(map);
/** One thief and `cops` police, all human unless told otherwise. */
export const crew = (cops: number, bots = false): SeatInit[] => Array.from({ length: cops + 1 }, (_, i) => ({ id: i + 1, name: `P${i}`, bot: bots, role: (i ? 'polizia' : 'ladro') as Role }));
