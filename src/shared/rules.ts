/** Every number worth arguing about, in one place. Seconds, metres, metres per second. */
export const RULES = {
  /** Everybody sits still while the alarm rings and the gang jumps in. */
  lock: 3,
  /** Head start for the thief, after the lock. */
  headStart: 10,
  limit: 8 * 60,
  /** How far anybody sees, buildings permitting. */
  sight: 80,
  /** A car stays on screen this long after it slips behind a corner: corners flicker, eyes don't. */
  linger: 0.4,
  arrest: { time: 3, speed: 3, reach: 5.8, decay: 2 },
  swap: { hold: 1.5, speed: 1.5, reach: 5.2, report: 20 },
  /** A stranger's car gives itself away when driven like it's stolen, in front of a cop. */
  suspicion: { reach: 45, speed: 17, time: 1 },
  reports: { delay: 2, radius: 60, jitter: 32, cooldown: 6, last: 16, witness: 45 },
  /** Nobody has seen anything for this long: a pensioner on a balcony picks up the phone. */
  tip: { after: 40, radius: 85 },
  contactEvery: 1,
  /** How long the last known position stays worth something. */
  contactLast: 25,
  sirens: 120,
  /** trigger: how close to the gate the vans notice you. unseen: the ones at the last toll leave only from this far away. */
  exits: { trigger: 26, lift: 34, closedFirst: 2, unseen: 120 },
  closures: { count: 45, keepClear: 6 },
  respawn: 8,
  policeStart: { min: 300, max: 500 },
  resetEvery: 5,
  bots: { police: 3, chase: 27, search: 22, patrol: 14 },
} as const;
