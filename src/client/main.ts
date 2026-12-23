import * as THREE from 'three';
import { TICK_MS } from '../shared/constants';
import { wrapAngle } from '../shared/geom';
import type { Vehicle } from '../shared/phys';
import { FLAG, isRoomCode, type RoomState } from '../shared/protocol';
import { liftedBars } from './bars';
import { GameAudio } from './audio';
import { Chart } from './chart';
import { Debris } from './debris';
import { HudView } from './hud';
import { Controls } from './input';
import { GameClient, type Other } from './net';
import { VehicleMesh } from './render/actors';
import { Stage, UP } from './render/stage';
import { Trail } from './render/trail';
import { goalOf, Guide } from './route';
import { loyal } from '../shared/match';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window: fine */ } } };
const session = { get: (k: string) => { try { return sessionStorage.getItem(k) ?? undefined; } catch { return undefined; } }, set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* same */ } } };

const stage = new Stage($<HTMLCanvasElement>('game')), audio = new GameAudio();
let client: GameClient | null = null, hud: HudView | null = null, chart: Chart | null = null, debris: Debris | null = null, playing = false;
let mine: VehicleMesh | null = null, statsOn = false;
const meshes = new Map<number, { mesh: VehicleMesh; born: number }>(), sirens = new Map<number, boolean>();

// under your own car, because black on asphalt is a camouflage scheme; and over the one everybody is after
const ring = new THREE.Mesh(new THREE.RingGeometry(2.75, 3.1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, depthWrite: false }));
const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.7, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xff3b2f }));
ring.visible = arrow.visible = false;
const guide = new Guide(), arrows = new Trail();
stage.scene.add(ring, arrow, arrows.mesh);

const controls = new Controls((k) => {
  if (k === 'map') hud?.toggleMap();
  if (k === 'mute') hud?.say('avviso', audio.toggleMute() ? 'Audio spento.' : 'Audio acceso.');
  if (k === 'stats') { statsOn = !statsOn; $('stats').hidden = !statsOn; }
  if (k === 'style') { controls.style = controls.style === 'sterzo' ? 'punta' : 'sterzo'; store.set('guida', controls.style); hud?.say('avviso', controls.style === 'sterzo' ? 'Comandi: sterzo classico.' : "Comandi: l'auto va dove punti sullo schermo."); }
}, () => playing);
if (store.get('guida') === 'punta') controls.style = 'punta';

// ---------------------------------------------------------------- doors: menu, lobby, street
function show(what: 'menu' | 'lobby' | 'gioco') {
  $('menu').hidden = what !== 'menu'; $('lobby').hidden = what !== 'lobby'; $('hud').hidden = what !== 'gioco';
  playing = what === 'gioco';
  if (!playing) { $('map').hidden = true; audio.update(null, false); audio.police(0, 0); }
}
const invite = (code: string) => `${location.origin}${location.pathname}?stanza=${code}`;

const OUTCOME = {
  fuga: (n: string) => `${n} ha trovato l'ultimo casello ed è già lontano, a contare banconote.`,
  arresto: (n: string) => `${n} in manette. I complici sostengono di non conoscersi.`,
  rottame: (n: string) => `L'auto di ${n} è diventata un oggetto d'arte contemporanea.`,
  lago: (n: string) => `${n} è finito in acqua. La polizia ha aspettato sul molo, con un asciugamano.`,
  tempo: (n: string) => `Otto minuti: ${n} girava ancora in tondo e i rinforzi sono arrivati.`,
};
function lobby(s: RoomState) {
  session.set(`gettone:${s.code}`, client!.token);
  history.replaceState(null, '', `?stanza=${s.code}`);
  if (s.phase === 'gioco' && client!.me) { show('gioco'); return; }
  show('lobby');
  $('room-code').textContent = s.code;
  const out = $('outcome'), r = s.result, me = s.members.find((m) => m.id === s.you), host = !!me?.host;
  out.hidden = s.phase === 'atrio' && !r && !s.note;
  const mm = r ? `${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, '0')}` : '';
  out.textContent = r ? `${OUTCOME[r.how](s.thief)} ${mm}, ${r.tried} caselli provati, ${r.swaps} ${r.swaps === 1 ? 'auto cambiata' : 'auto cambiate'}.${loyal(r) ? ' Bonus "Non si abbandona una Ranocchia": +2 punti.' : ''}` : s.note;
  if (s.phase === 'classifica' && s.members.length > 1) { const top = [...s.members].sort((a, b) => b.points - a.points)[0]; out.hidden = false; out.textContent = `Fine della serata: vince ${top.name} con ${top.points} punti. ${out.textContent ?? ''}`; }
  $('people').replaceChildren(...[...s.members].sort((a, b) => b.points - a.points).map((m) => {
    const li = document.createElement('li'), b = document.createElement('b'), n = document.createElement('span'), p = document.createElement('em');
    li.className = m.here ? '' : 'away';
    b.textContent = m.name + (m.id === s.you ? ' (tu)' : '');
    n.textContent = !m.here ? 'scollegato' : m.turn === 'fatto' ? 'ha già guidato' : m.host ? 'apre la stanza' : '';
    p.textContent = `${m.points} punti`;
    li.append(b, n, p);
    return li;
  }));
  const go = $<HTMLButtonElement>('go');
  go.hidden = !host || s.phase === 'gioco';
  go.textContent = s.phase === 'atrio' ? (s.members.length === 1 ? 'Parti da solo contro tre bot' : 'Si parte') : s.phase === 'fine' ? (s.round < s.rounds ? 'Prossimo turno' : 'Vedi la classifica') : "Un'altra serata";
  $('solo').hidden = !host || s.phase !== 'atrio';
  $('wait').textContent = s.phase === 'gioco' ? 'Turno in corso: entri al prossimo.' : s.phase === 'fine' ? `Si va avanti da soli tra ${s.nextIn} secondi.` : host ? '' : 'Aspettiamo chi ha aperto la stanza.';
}

async function connect(then: (c: GameClient) => void) {
  audio.start();
  client?.close();
  const c = new GameClient(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  client = c;
  hud = new HudView(c, stage);
  hud.onBeep = (last) => audio.beep(last);
  const mineStill = () => client === c;
  c.onRoom = () => { if (mineStill()) lobby(c.room!); };
  c.onStart = () => { if (mineStill()) begin(c); };
  c.onCar = () => { if (mineStill()) ownCar(c); };
  c.onBlock = (b) => stage.blocks.set(b);
  c.onSay = (k, t) => { hud!.say(k, t); audio.radio(k === 'radio'); };
  c.onTell = (x, z, t) => { hud!.tell(x, z, t); audio.reported(); };
  c.onEvent = (e) => event(c, e);
  c.onError = (code, msg) => {
    if (!mineStill()) return;
    if (code === 'disconnesso' || code === 'ciao') { const s = c.room; client = null; if (s && code === 'disconnesso') return void retry(s.code, 0); show('menu'); }
    $('menu-error').textContent = msg; $('lobby-error').textContent = msg;
    if (code === 'stanza_inesistente') { history.replaceState(null, '', location.pathname); $('create').hidden = false; }
  };
  try { await c.opened(); then(c); } catch { $('menu-error').textContent = 'Il server non risponde.'; }
}
/** The Wi-Fi blinked: the chair is kept warm for twenty seconds. */
async function retry(code: string, n: number) {
  if (n > 6) { show('menu'); $('menu-error').textContent = 'Connessione persa. La stanza forse ti aspetta: riprova con il codice.'; return; }
  hud?.say('avviso', 'Connessione persa, riprovo.');
  await new Promise((r) => setTimeout(r, 700 * (n + 1)));
  if (client) return;
  try {
    const ok = await fetch('/healthz', { cache: 'no-store' });
    if (!ok.ok) throw new Error('down');
    await connect((c) => join(c, code));
  } catch { client = null; void retry(code, n + 1); }
}
const nick = () => $<HTMLInputElement>('name').value.trim();
const join = (c: GameClient, code: string) => c.send({ t: 'entra', code, name: nick(), token: session.get(`gettone:${code}`) });

$('enter').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!nick()) return;
  store.set('nome', nick()); $('menu-error').textContent = '';
  if ($('create').hidden) enter(); else void connect((c) => c.send({ t: 'crea', name: nick() }));
});
function enter() {
  const code = $<HTMLInputElement>('code').value.toUpperCase().trim();
  if (!nick()) { $('menu-error').textContent = 'Serve un nome, anche falso.'; return; }
  if (!isRoomCode(code)) { $('menu-error').textContent = 'Il codice ha sei caratteri.'; return; }
  store.set('nome', nick()); $('menu-error').textContent = '';
  void connect((c) => join(c, code));
}
$('join').addEventListener('click', enter);
$('go').addEventListener('click', () => { const s = client?.room; if (s?.phase === 'atrio') client!.send({ t: 'via', bot: $<HTMLInputElement>('bot-thief').checked }); else client?.send({ t: 'avanti' }); });
$('copy').addEventListener('click', async () => {
  const code = client?.room?.code ?? '', b = $('copy');
  try { await navigator.clipboard.writeText(invite(code)); b.textContent = 'Copiato'; } catch { prompt('Copia il link:', invite(code)); }
  setTimeout(() => { b.textContent = "Copia l'invito"; }, 1500);
});
$<HTMLInputElement>('name').value = store.get('nome') ?? '';
{ const code = new URLSearchParams(location.search).get('stanza')?.toUpperCase(); if (isRoomCode(code)) { $<HTMLInputElement>('code').value = code; $('create').hidden = true; } }

// ---------------------------------------------------------------- the match, as seen from here
function begin(c: GameClient) {
  debris = new Debris(c.city!);
  chart = new Chart(c.city!);
  stage.load(c.city!, debris);
  hud!.reset(); guide.reset();
  hud!.say('avviso', `${c.city!.file.name}, ${c.role === 'ladro' ? 'da cui conviene andarsene' : 'da cui non deve uscire nessuno'}.`);
  for (const m of meshes.values()) stage.scene.remove(m.mesh.root);
  meshes.clear();
}
function ownCar(c: GameClient) {
  if (mine) stage.scene.remove(mine.root);
  mine = new VehicleMesh(c.me!.spec, c.me!.color);
  stage.scene.add(mine.root);
  stage.cut(c.me!.x, c.me!.z);
  show('gioco');
}
const near = (c: GameClient, x: number, z: number) => Math.max(0, 1 - Math.hypot(x - c.me!.x, z - c.me!.z) / 90) ** 1.5;
function event(c: GameClient, e: Parameters<GameClient['onEvent']>[0]) {
  if (!c.me) return;
  if (e[0] === 'urto') { const n = near(c, e[1], e[2]); stage.fx.impact(e[1], e[2], e[3]); audio.crash(e[3] * n); if (Math.hypot(e[1] - c.me.x, e[2] - c.me.z) < 4) stage.bump(e[3]); }
  else if (e[0] === 'oggetto') {
    const p = debris!.props[e[1]];
    if (p && !p.loose && (e[2] || e[3])) { audio.clatter(near(c, p.x, p.z) * 0.6); stage.fx.impact(p.x, p.z, 0.15); }
    debris!.hit(e[1], e[2], e[3]);
  } else if (e[0] === 'danno') {
    const o = c.others.get(e[1]), mesh = e[1] === 0 ? mine : meshes.get(e[1])?.mesh, v = e[1] === 0 ? c.me : o?.v;
    if (mesh && v) for (const part of mesh.dent(e[2], e[3], e[4], e[5], e[6])) stage.fx.shed(part, v.vx, v.vz);
  } else if (e[0] === 'rottame') { stage.fx.explosion(e[2], e[3]); audio.explosion(near(c, e[2], e[3])); if (e[1] === 0) stage.bump(1.4); }
  else if (e[0] === 'tuffo') { stage.fx.splash(e[1], e[2]); audio.splash(); }
  else if (e[0] === 'clacson') audio.honk(near(c, e[1], e[2]), e[3], Math.round(e[1]));
}
function otherMesh(o: Other): VehicleMesh {
  let m = meshes.get(o.alias);
  if (!m) {
    m = { mesh: new VehicleMesh(o.v.spec, o.v.color), born: performance.now() };
    // it was already battered when we met: somewhere plausible
    if (o.v.damage > 0.12) for (let i = 0; i < 4; i++) m.mesh.dent((i % 2 ? 1 : -1) * o.v.spec.halfW, (i < 2 ? 1 : -1) * o.v.spec.halfL * 0.9, i % 2 ? -0.5 : 0.5, i < 2 ? -0.8 : 0.8, Math.min(0.8, o.v.damage));
    stage.scene.add(m.mesh.root); meshes.set(o.alias, m);
  }
  return m.mesh;
}
/** Smoke, skid marks, sparks: what a car leaves behind. */
function trail(id: number, v: Vehicle, dt: number) {
  const fx = Math.sin(v.h), fz = Math.cos(v.h), speed = Math.hypot(v.vx, v.vz), slide = v.drift > 0 && speed > 6;
  for (const s of [-1, 1]) {
    const x = v.x - fx * v.spec.halfL * 0.62 - fz * v.spec.halfW * 0.9 * s, z = v.z - fz * v.spec.halfL * 0.62 + fx * v.spec.halfW * 0.9 * s;
    stage.fx.tyre(id * 2 + (s > 0 ? 1 : 0), x, z, slide || (v.braking && speed > 12));
    if (slide && Math.random() < dt * 24) stage.fx.drift(x, z, v.vx, v.vz);
  }
  if (v.damage > 0.55 && v.wreck === 0 && Math.random() < dt * 14) { const back = v.spec.id === 'notturna' ? -1 : 1; stage.fx.engine(v.x + fx * v.spec.halfL * 0.7 * back, v.z + fz * v.spec.halfL * 0.7 * back, 1, v.damage); }
  if (v.wreck > 0 && Math.random() < dt * 30) stage.fx.flames(v.x, v.z, 0.8, 1.1);
}

let last = performance.now(), acc = 0, clock = 0, frames = 0, fps = 0, fpsAt = 0, pingAt = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; clock += dt; frames++;
  if (now - fpsAt > 1000) { fps = Math.round((frames * 1000) / (now - fpsAt)); frames = 0; fpsAt = now; }
  const c = client;
  if (!c || !playing || !c.me || !debris || !chart || !mine) return;
  if (now - pingAt > 2000) { pingAt = now; c.ping(); }
  acc = Math.min(acc + dt * 1000, 200);
  c.poseAll();
  while (acc >= TICK_MS) { acc -= TICK_MS; c.tick(controls.read(c.me, UP)); }
  c.flush();
  c.poseAll();

  const me = c.me, f = acc / TICK_MS, fade = Math.exp(-9 * dt);
  c.corrX *= fade; c.corrZ *= fade;
  const x = c.prev.x + (me.x - c.prev.x) * f + c.corrX, z = c.prev.z + (me.z - c.prev.z) * f + c.corrZ, h = c.prev.h + wrapAngle(me.h - c.prev.h) * f;
  const chase = c.role === 'polizia' && !!c.hud && c.hud.lock <= 0 && me.wreck === 0;
  mine.update(me, x, z, h, dt, chase ? clock : 0);
  trail(0, me, dt);
  ring.visible = me.sinking === 0 && me.wreck === 0; ring.position.set(x, 0.05, z);

  arrow.visible = false;
  const seen: { x: number; z: number }[] = [{ x, z }];
  let sirenNear = 0, thief: Vehicle | null = c.role === 'ladro' ? me : null;
  const cops: Vehicle[] = c.role === 'polizia' ? [me] : [];
  for (const o of c.others.values()) {
    if (!o.buf.length) continue;
    const mesh = otherMesh(o), siren = !!(o.flags & FLAG.siren), wanted = !!(o.flags & FLAG.wanted), v = o.v;
    if (v.wreck > 0) v.wreck += dt;
    if (v.sinking > 0) v.sinking += dt;
    v.yaw = 0;
    mesh.update(v, v.x, v.z, v.h, dt, siren ? clock + o.alias : 0);
    mesh.root.scale.setScalar(Math.min(1, 0.6 + (now - meshes.get(o.alias)!.born) / 300)); // no popping: a short, dignified arrival
    trail(o.alias, v, dt);
    if (siren) sirenNear = Math.max(sirenNear, near(c, v.x, v.z));
    const honking = !!(o.flags & FLAG.horn);
    if (honking && !sirens.get(o.alias)) audio.honk(near(c, v.x, v.z), 0.4, o.alias);
    sirens.set(o.alias, honking);
    if (v.spec.police) cops.push(v);
    if (wanted) thief = v;
    if (wanted) { arrow.visible = true; arrow.position.set(v.x, 4 + Math.sin(clock * 6) * 0.4, v.z); seen.splice(1, 0, v); } else if (siren) seen.push(v);
  }
  for (const [a, m] of meshes) if (!c.others.has(a)) { stage.scene.remove(m.mesh.root); m.mesh.dispose(); meshes.delete(a); sirens.delete(a); }
  // everybody else in view gets a hole too, nearest first, while there are holes left
  if (seen.length < 10) for (const o of [...c.others.values()].filter((q) => q.buf.length && !(q.flags & (FLAG.siren | FLAG.wanted)) && Math.hypot(q.v.vx, q.v.vz) > 1).sort((p, q) => Math.hypot(p.v.x - x, p.v.z - z) - Math.hypot(q.v.x - x, q.v.z - z)).slice(0, 10 - seen.length)) seen.push(o.v);
  stage.reveal(seen);
  stage.follow(x, z, me.vx, me.vz, h, dt);
  const way = c.role === 'polizia' && c.hud && c.hud.lock <= 0 && !c.hud.out ? guide.update(clock, c.city!, c.phys!.blocks, me, goalOf(c.hud, me)) : [];
  arrows.update(way, me, clock);
  hud!.way = way;
  hud!.update(chart, { style: controls.style, pad: controls.usingPad });

  const speed = Math.hypot(me.vx, me.vz), heard = Math.max(...(c.hud?.sirens ?? []).map(([, l]) => l / 3), 0);
  audio.update(me.wreck > 0 ? null : { speed: Math.min(1, speed / me.spec.maxSpeed), throttle: me.throttle, slide: me.drift > 0 ? Math.min(1, speed / 20) : 0, pitch: me.spec.pitch }, controls.read(me, UP).horn);
  audio.police(Math.max(sirenNear * 0.9, heard * 0.8, chase ? (c.hud?.contact?.live ? 0.45 : 0.16) : 0), clock);
  const bank = c.city!.place('banca');
  audio.alarm(c.hud && c.hud.left > 440 ? Math.max(0, 1 - Math.hypot(bank.x - me.x, bank.z - me.z) / 170) : 0);

  if (statsOn) $('stats').textContent = `${fps} fps\nping ${Math.round(c.rtt)} ms\ncorrezione ${(c.lastCorrection * 100).toFixed(1)} cm\nauto in vista ${c.others.size}\ntriangoli ${stage.renderer.info.render.triangles}`;
  stage.render(debris, c.serverTick(), clock, dt, liftedBars(c.phys!.blocks, cops, thief, c.role === 'ladro'));
  debris.step(dt);
}
requestAnimationFrame(frame);
if (new URLSearchParams(location.search).has('collaudo')) Object.assign(window, { casello: { get client() { return client; }, stage } });
