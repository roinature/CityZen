/**
 * Runs the partisan mission over the game: its page, input, HUD and loop. The game underneath
 * gets neither keys nor frames meanwhile, though its simulation keeps ticking.
 */
import * as THREE from 'three';
import { buildTown, cellX, cellZ, prepareLand, type Point } from './map.js';
import { Mission, NAMES, newMission, type Input, type MissionEvent } from './mission.js';
import { OVERLAY } from './overlay.js';
import { loadGround, MissionScene } from './scene.js';
import { MissionSound } from './sound.js';

/** The game's own frames wait in here while the mission runs. */
function holdFrames(): () => void {
  const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
  const waiting = new Map<number, FrameRequestCallback>();
  let id = -1;
  window.requestAnimationFrame = callback => { waiting.set(--id, callback); return id; };
  window.cancelAnimationFrame = handle => { if (!waiting.delete(handle)) cancel.call(window, handle); };
  return () => {
    window.requestAnimationFrame = request; window.cancelAnimationFrame = cancel;
    for (const callback of waiting.values()) request.call(window, callback);
  };
}

/** Opens the mission; resolves to a function that closes it. `asset` finds a file of this DLC. */
export async function openMission(asset: (file: string) => string, onClose: () => void): Promise<() => void> {
const host = document.createElement('div');
host.id = 'occupied-europe';
const root = host.attachShadow({ mode: 'open' });
root.innerHTML = OVERLAY;
document.body.append(host);
const nextFrame = window.requestAnimationFrame.bind(window);
const releaseFrames = holdFrames();
const listening = new AbortController();
const $ = <T extends HTMLElement = HTMLElement>(id: string) => root.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
$('card').innerHTML = '<h1>The Rudniki line</h1><p>Growing the forest…</p>';
let open = true;
function close(): void {
  if (!open) return;
  open = false;
  if (document.pointerLockElement) document.exitPointerLock();
  listening.abort(); sound.stop(); scene?.dispose(); host.remove(); releaseFrames(); onClose();
}
/** Hears an event before the game does, and keeps it from the game. */
function on<K extends keyof WindowEventMap>(type: K, act: (e: WindowEventMap[K]) => void): void {
  window.addEventListener(type, e => { e.stopImmediatePropagation(); act(e); }, { capture: true, signal: listening.signal });
}
const sound = new MissionSound();
let scene: MissionScene | undefined;
try {
  await loadGround();
  const town = buildTown();
  prepareLand(town);
  scene = new MissionScene(canvas, town, asset);
  await scene.load();
} catch (error) {
  close();
  throw error;
}
const view3d = scene;
let mission = new Mission();
let mode: 'menu' | 'play' | 'pause' | 'failed' | 'done' = 'menu';
const held = new Set<string>();
const pressed = new Set<string>();
const view = { yaw: Math.PI, pitch: -0.06, aim: false, moving: false };
let locked = false;
let crouch = false, dragging = false, hurt = 0, lineLeft = 0;
const lines: { who: string; text: string }[] = [];

const KEYS = `<div class="keys">
  <kbd>W A S D</kbd><span>Move</span><kbd>Mouse</kbd><span>Look</span>
  <kbd>Shift</kbd><span>Run (loud)</span><kbd>C</kbd><span>Crouch (quiet, harder to see)</span>
  <kbd>E</kbd><span>Use, help, take down from behind</span><kbd>Q</kbd><span>Others wait or follow</span>
  <kbd>G</kbd><span>Throw a stone to distract</span><kbd>R</kbd><span>Reload</span>
  <kbd>Right mouse</kbd><span>Aim</span><kbd>Left mouse / F</kbd><span>Shoot (very loud)</span>
  <kbd>M</kbd><span>Sound on or off</span><kbd>Esc</kbd><span>Pause</span></div>`;

function show(html: string, button: string, act: () => void): void {
  $('card').innerHTML = html;
  const b = document.createElement('button');
  b.textContent = button;
  b.onclick = act;
  const leave = document.createElement('button');
  leave.textContent = 'Back to CityZen'; leave.className = 'quiet'; leave.onclick = close;
  $('card').append(b, leave);
  $('screen').hidden = false;
  b.focus();
}
function play(): void {
  mode = 'play';
  $('screen').hidden = true; $('hud').hidden = false;
  held.clear(); pressed.clear();
  sound.start();
  grabPointer();
}
/** Where the pointer can't be locked, dragging looks around instead and F shoots. */
function grabPointer(): void {
  try { void Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch { /* drag instead */ }
}
function stop(next: typeof mode): void {
  mode = next;
  view.aim = false; dragging = false; held.clear();
  if (document.pointerLockElement) document.exitPointerLock();
}
function pause(): void {
  if (mode !== 'play') return;
  stop('pause');
  show(`<h1>Paused</h1>${KEYS}`, 'Continue', play);
}
function menu(): void {
  show(`<h1>The Rudniki line</h1>
    <p>Rudniki forest, near Vilna, autumn 1943. You and two others have escaped the ghetto and joined the Jewish partisans. Tonight a German supply train is due on the line through the forest.</p>
    <p>Get to the railway unseen, stop the train, and bring everyone home.</p>${KEYS}
    <p class="note">Contains wartime violence. The setting is historical. This mission, Mira and Dovid are invented.</p>`, 'Start', play);
}
function finish(): void {
  stop('done');
  $('hud').hidden = true;
  show(`<h1>Everyone came home</h1>
    <p>The line is cut, and Mira and Dovid are back by the fire.</p>
    <p>This mission is invented, but the fighters it is based on were real. After the Vilna ghetto was destroyed in September 1943, Jewish partisans led by Abba Kovner fought from the Rudniki forest. The United States Holocaust Memorial Museum credits them with destroying more than 180 miles of railway track and five bridges.</p>
    <p>Earlier, from inside the ghetto, Vitka Kempner smuggled out a bomb used against a railway line.</p>
    <p class="note">Read more: <a href="https://encyclopedia.ushmm.org/content/en/article/abba-kovner" target="_blank" rel="noopener">Abba Kovner</a>, <a href="https://encyclopedia.ushmm.org/content/en/article/vitka-kempner" target="_blank" rel="noopener">Vitka Kempner</a>, <a href="https://yadvashem.org/vilna/during/partisans/rudniki-forest.html" target="_blank" rel="noopener">the Rudniki forest</a>.</p>`,
  'Play again', () => { mission = new Mission(newMission()); view.yaw = Math.PI; crouch = false; lines.length = 0; lineLeft = 0; play(); });
}

on('keydown', e => {
  if (mode !== 'play') return;
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape') { pause(); return; }
  if (e.repeat) return;
  held.add(e.code); pressed.add(e.code);
  if (e.code === 'KeyC') crouch = !crouch;
  if (e.code === 'KeyM') sound.toggle();
});
on('keyup', e => { held.delete(e.code); });
// Buttons losing focus pass through here too; only the window itself pauses.
on('blur', e => { if (e.target === window) pause(); });
document.addEventListener('pointerlockchange', () => {
  // Esc lets go of the pointer without a keydown.
  if (document.pointerLockElement) locked = true;
  else if (locked) { locked = false; pause(); }
}, { signal: listening.signal });
canvas.addEventListener('mousedown', e => {
  if (mode !== 'play') return;
  if (e.button === 2) view.aim = true;
  else if (e.button === 0) {
    if (locked) pressed.add('Fire');
    // The browser refuses the pointer for a moment after Esc: ask again, and look by dragging meanwhile.
    else { dragging = true; grabPointer(); }
  }
});
on('mouseup', e => { if (e.button === 2) view.aim = false; else dragging = false; });
on('contextmenu', e => e.preventDefault());
on('mousemove', e => {
  if (mode !== 'play' || !(locked || dragging)) return;
  const rate = view.aim ? 0.0012 : 0.0023;
  view.yaw -= e.movementX * rate;
  view.pitch = THREE.MathUtils.clamp(view.pitch - e.movementY * rate, -0.85, 0.7);
});

function readInput(): Input {
  const key = (...codes: string[]) => codes.some(c => held.has(c));
  const forward = Number(key('KeyW', 'ArrowUp')) - Number(key('KeyS', 'ArrowDown'));
  const right = Number(key('KeyD', 'ArrowRight')) - Number(key('KeyA', 'ArrowLeft'));
  const run = key('ShiftLeft', 'ShiftRight') && !view.aim;
  if (run && (forward || right)) crouch = false;
  view.moving = Boolean(forward || right);
  let yaw = view.yaw;
  if (view.aim || (pressed.has('Fire') || pressed.has('KeyF')) || pressed.has('KeyG')) {
    // The camera is beside the shoulder: turn towards what it points at.
    const to = view3d.aimPoint(28), p = mission.state.player;
    yaw = Math.atan2(to.x - p.x, to.z - p.z);
  }
  const input: Input = {
    forward, right, yaw, run, crouch, aim: view.aim, use: key('KeyE'),
    fire: (pressed.has('Fire') || pressed.has('KeyF')), stone: pressed.has('KeyG'), command: pressed.has('KeyQ'), reload: pressed.has('KeyR'),
  };
  pressed.clear();
  return input;
}

const away = (p: Point) => Math.hypot(p.x - mission.state.player.x, p.z - mission.state.player.z);
function handle(e: MissionEvent): void {
  view3d.handle(e);
  switch (e.type) {
    case 'say': lines.push(e); break;
    case 'step': sound.step(e.loud); break;
    case 'shot': sound.shot(away(e.from)); break;
    case 'explosion': sound.explosion(); break;
    case 'spotted': sound.spotted(); break;
    case 'hurt': hurt = 1; sound.hurt(); break;
    case 'empty': sound.click(); break;
    case 'reload': sound.reload(); break;
    case 'takedown': case 'stone': sound.thud(); break;
    case 'collected': case 'laid': case 'helped': sound.click(); break;
    case 'failed': {
      stop('failed');
      // Long enough to see what happened.
      setTimeout(() => show(`<h1>Mission failed</h1><p>${e.reason}</p>`, 'Try again from the last checkpoint', () => {
        mission.retry(); lines.length = 0; lineLeft = 0; crouch = false; play();
      }), 1600);
      break;
    }
    case 'stage': if (e.stage === 'done') setTimeout(finish, 1500); break;
  }
}

const projected = new THREE.Vector3();
function drawHud(dt: number): void {
  const s = mission.state, p = s.player, objective = mission.objective();
  $('objective').innerHTML = `${objective.text}${objective.at ? `<small>${Math.round(away(objective.at))} m</small>` : ''}`;
  $('friends').innerHTML = s.companions.map(c => {
    const what = c.downFor !== null ? `hit, ${Math.ceil(c.downFor)} s` : s.stage === 'camp' ? 'ready' : s.holding ? 'waiting' : 'with you';
    return `<div class="${c.downFor !== null ? 'bad' : ''}">${NAMES[c.id]}: ${what}</div>`;
  }).join('');
  const marker = $('marker');
  marker.hidden = !objective.at;
  if (objective.at) {
    projected.copy(view3d.at(objective.at, 2.2)).project(view3d.camera);
    const behind = projected.z > 1;
    let x = behind ? -projected.x : projected.x, y = behind ? -0.8 : projected.y;
    if (behind && Math.abs(x) < 0.9) x = x < 0 ? -0.9 : 0.9;
    x = THREE.MathUtils.clamp(x, -0.92, 0.92); y = THREE.MathUtils.clamp(y, -0.7, 0.7);
    marker.style.transform = `translate(${(x + 1) / 2 * innerWidth}px, ${(1 - y) / 2 * innerHeight}px) translate(-50%, -50%)`;
  }
  const threat = mission.threat(), arc = $('threat');
  arc.hidden = !threat.guard || threat.level < 0.05;
  if (threat.guard) {
    const at = Math.atan2(threat.guard.x - p.x, threat.guard.z - p.z);
    arc.style.transform = `rotate(${view.yaw - at}rad)`;
    arc.className = threat.guard.mode === 'alert' ? 'sure' : '';
    (arc.querySelector('b') as HTMLElement).style.width = `${threat.level * 100}%`;
  }
  $('cross').className = view.aim ? 'aim' : '';
  const action = mission.action();
  $('prompt').hidden = !action;
  if (action) {
    $('prompt').querySelector('span')!.innerHTML = `<kbd>E</kbd> ${action.seconds > 0.5 ? 'Hold: ' : ''}${action.label}`;
    $('bar').style.visibility = s.use > 0 ? 'visible' : 'hidden';
    ($('bar').firstElementChild as HTMLElement).style.width = `${s.use * 100}%`;
  }
  lineLeft -= dt;
  if (lineLeft <= 0) {
    const next = lines.shift();
    $('line').innerHTML = next ? `<b>${next.who}:</b> ${next.text}` : '';
    lineLeft = next ? 2.2 + next.text.length * 0.035 : 0;
  }
  const how = p.hidden ? 'Hidden' : p.crouch ? 'Crouching' : 'Standing';
  $('state').innerHTML = `<strong>${how}</strong><br>${p.health > 75 ? 'Unhurt' : p.health > 35 ? 'Wounded' : 'Badly wounded'}`;
  $('ammo').innerHTML = `<strong>${p.reload > 0 ? 'Reloading' : `${p.rounds} / ${p.spare}`}</strong><br>Stones: ${p.stones}`;
  hurt = Math.max(0, hurt - dt * 1.2);
  $('hurt').style.opacity = String(Math.max(hurt, (1 - p.health / 100) * 0.55));
}

let last = performance.now(), spare = 0;
const STEP = 1 / 60;
function advance(dt: number): void {
  if (mode === 'play') {
    spare = Math.min(0.1, spare + dt);
    while (spare >= STEP && mode === 'play') {
      spare -= STEP;
      mission.step(STEP, readInput());
      for (const e of mission.drain()) handle(e);
    }
    drawHud(dt);
  }
  const t = mission.state.train;
  sound.train(t && t.speed > 0.5 && mode === 'play' ? Math.max(0, 1 - Math.max(0, Math.hypot(t.front - t.length / 2 - mission.state.player.x, -90 - mission.state.player.z) - 40) / 170) : 0);
  view3d.draw(mission.state, mode === 'pause' ? 0 : dt, view);
}
function frame(now: number): void {
  if (!open) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  advance(dt);
  nextFrame(frame);
}
// For checking the mission from the console or an automated browser.
Object.assign(host, { partisans: { get mission() { return mission; }, view, scene: view3d, get mode() { return mode; } } });
menu();
nextFrame(frame);
return close;
}
