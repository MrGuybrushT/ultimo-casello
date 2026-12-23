import type { Block } from '../shared/phys';

type Car = { x: number; z: number; vx: number; vz: number };
/** Seconds of warning a bar gets, and the least and most metres that makes. */
const NOTICE = 1.1, NEAR = 14, FAR = 40;
/** To a thief every bar is shut: one this close to him never stands open, or he would hit something that isn't there. */
const THIEF = 32;

/**
 * Which police bars this screen shows standing up. Patrol cars go through them anyway (`Phys.passes`): this is only what
 * it looks like, worked out from what this screen already knows. So a bar can't give away a thief its owner doesn't see.
 */
export function liftedBars(blocks: Block[], cops: Car[], thief: Car | null, thiefsEyes: boolean): Set<number> {
  const up = new Set<number>();
  for (const b of blocks) {
    if (b.kind !== 'posto' || b.open) continue;
    const s = Math.sin(b.h), c = Math.cos(b.h);
    const place = (v: Car) => { const dx = v.x - b.x, dz = v.z - b.z; return { along: dx * s + dz * c, off: Math.abs(-dx * c + dz * s) }; };
    const t = thief && place(thief), inStreet = !!t && t.off < b.half + 4;
    if (thiefsEyes && thief && Math.hypot(thief.x - b.x, thief.z - b.z) < THIEF) continue;
    for (const v of cops) {
      const p = place(v), d = Math.abs(p.along), closing = -(v.vx * s + v.vz * c) * Math.sign(p.along);
      if (p.off > b.half + 4 || d > (closing > 1 ? Math.min(FAR, Math.max(NEAR, closing * NOTICE)) : 5)) continue;
      if (t && inStreet && t.along * p.along > 0 && Math.abs(t.along) < d) continue; // he is in the way: it stays down
      up.add(b.id);
      break;
    }
  }
  return up;
}
