import { clamp } from './geom';
import type { CityMapFile } from './citymap';
import type { Result, Role } from './match';
import type { BlockKind, Input } from './phys';

/** JSON over one WebSocket. Everything a client is told goes through here and `server/view.ts`. */
export const MAX_PLAYERS = 6, SNAPSHOT_EVERY = 2, HUD_EVERY = 6;

export interface MemberInfo { id: number; name: string; points: number; here: boolean; host: boolean; turn: 'fatto' | 'ora' | 'attesa' }
export type Phase = 'atrio' | 'gioco' | 'fine' | 'classifica';
export interface RoomState { t: 'stanza'; code: string; you: number; phase: Phase; members: MemberInfo[]; round: number; rounds: number; result: Result | null; /** Why there is no result. */ note: string; thief: string; nextIn: number }

export type ClientMsg =
  | { t: 'crea'; name: string }
  | { t: 'entra'; code: string; name: string; token?: string }
  /** Host only. `bot`: a machine plays the thief, everybody here is police. */
  | { t: 'via'; bot?: boolean }
  | { t: 'avanti' }
  /** Batch of inputs: seq of the first one, then one packed integer per tick. */
  | { t: 'in'; s: number; b: number[] }
  | { t: 'ping'; c: number }
  | { t: 'esci' };

export type ErrorCode = 'stanza_inesistente' | 'stanza_piena' | 'server_pieno' | 'troppi_messaggi' | 'richiesta';
/** [x, z, h, half width, half length] */
export type WireRect = [number, number, number, number, number];
export interface WireBlock { id: number; kind: BlockKind; x: number; z: number; h: number; half: number; rects: WireRect[]; open: boolean }
/** [alias, model, colour, damage] */
export type WireNew = [number, number, string, number];
/** [alias, x, z, h, vx, vz, steer, flags] */
export type WireCar = [number, number, number, number, number, number, number, number];
export const FLAG = { brake: 1, horn: 2, wreck: 4, sink: 8, siren: 16, wanted: 32, slide: 64 } as const;
/** Alias 0 is always your own car. */
export type WireEvent =
  | ['urto', number, number, number]
  | ['danno', number, number, number, number, number, number]
  | ['oggetto', number, number, number]
  | ['rottame', number, number, number]
  | ['tuffo', number, number]
  | ['clacson', number, number, number];

export interface Hud {
  /** Seconds left; negative while the thief is still being locked in, then the police. */
  left: number; lock: number; arrest: number;
  exits: { id: string; tried: boolean; open: boolean }[];
  /** Where the police were told to look: x, z, radius, how much of its life is left (1 to 0). The thief gets the same circles. */
  reports: [number, number, number, number][];
  /** Police only. */
  contact?: { x: number; z: number; h: number; age: number; live: boolean } | null;
  mates?: { name: string; x: number; z: number; h: number; out: boolean; me: boolean }[];
  hearsay?: string; known?: boolean; out?: number;
  /** Thief only. */
  sirens?: [number, number][]; hold?: number; swap?: string;
  /** 0: they don't know the car. 1: they know it. 2: one of them is looking at it. */
  heat?: 0 | 1 | 2;
  /** They don't know which car, but the stolen one was this model. */
  model?: boolean;
}
export interface Snapshot {
  t: 's'; k: number; /** Last input used, -1 = none yet. */ a: number;
  me: number[]; /** Your car changed: model, colour, serial number. */ car?: [number, string, number];
  add?: WireNew[]; d?: WireCar[]; rm?: number[]; blk?: WireBlock[]; op?: number[]; ev?: WireEvent[]; hud?: Hud; say?: [string, string][];
  /** Thief only: what gave him away, where. */
  tell?: [number, number, string][];
}
export type ServerMsg =
  | RoomState
  | { t: 'gettone'; token: string }
  | { t: 'inizio'; role: Role; map: CityMapFile; exits: { id: string; name: string; x: number; z: number; h: number; radius: number }[] }
  | Snapshot
  | { t: 'pong'; c: number }
  | { t: 'errore'; code: ErrorCode; msg: string }
  | { t: 'ciao'; reason: string };

// ---------------------------------------------------------------- your own car, in full, so replaying it lands in the same place
export const ME_KEYS = ['x', 'z', 'h', 'vx', 'vz', 'yaw', 'spin', 'steer', 'drift', 'slip', 'damage', 'hit', 'throttle', 'sinking', 'wreck'] as const;

// ---------------------------------------------------------------- inputs: 6 bits of steering, 4 of each pedal, 4 buttons
export function packInput(i: Input): number {
  const s = Math.round(clamp(i.steer, -1, 1) * 31) + 31, t = Math.round(clamp(i.throttle, 0, 1) * 15), b = Math.round(clamp(i.brake, 0, 1) * 15);
  return s | (t << 6) | (b << 10) | (+i.handbrake << 14) | (+i.action << 15) | (+i.horn << 16) | (+i.reset << 17);
}
export function unpackInput(n: number): Input {
  return { steer: clamp(((n & 63) - 31) / 31, -1, 1), throttle: ((n >> 6) & 15) / 15, brake: ((n >> 10) & 15) / 15, handbrake: !!(n & (1 << 14)), action: !!(n & (1 << 15)), horn: !!(n & (1 << 16)), reset: !!(n & (1 << 17)) };
}
export const IDLE = 31;

export const MAX_NAME = 16;
export function sanitizeName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, MAX_NAME) : '';
  return s || 'Senza Nome';
}
export const isRoomCode = (s: unknown): s is string => typeof s === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(s);
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
