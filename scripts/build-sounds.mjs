// Builds the game's sound files in client/public/audio from free sources.
// Downloads every source (CC0, public domain, CC BY, CC BY-SA; see
// client/public/audio/CREDITS.md), cuts seamless loops, levels them and
// encodes MP3, which every browser can decode.
//
//   npm run sounds:build        (needs ffmpeg with libmp3lame, curl and unzip)
//
// Sources are cached in $SOUND_CACHE (default: the system temp folder).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'client/public/audio');
const cache = process.env.SOUND_CACHE || path.join(os.tmpdir(), 'cityzen-sound-sources');
fs.mkdirSync(cache, { recursive: true });

const OGA = 'https://opengameart.org/sites/default/files/';
const COMMONS = 'https://commons.wikimedia.org/wiki/Special:FilePath/';
const SOURCES = {
  interface: { url: OGA + 'kenney_interfaceSounds.zip', zip: true },
  impact: { url: 'https://codeload.github.com/Boyquotes/kenney-impact-sounds-for-godot/zip/HEAD', zip: true },
  pleasantCreek: { url: OGA + 'Pleasant%20Creek%20Pack.zip', zip: true },
  beautifulCity: { url: OGA + 'Beautiful%20City.mp3' },
  street: { url: COMMONS + encodeURIComponent('Sunday in the city street noise1.ogg') },
  construction: { url: COMMONS + encodeURIComponent('Construction.ogg') },
  birds: { url: COMMONS + encodeURIComponent('Bourne Woods 2020-04-26 0815a.mp3') },
  waves: { url: COMMONS + encodeURIComponent('Sea waves.wav') },
  siren: { url: COMMONS + encodeURIComponent('American police siren i.ogg') },
  horn: { url: COMMONS + encodeURIComponent('Car Horn.wav') },
};
// Helicopter: aquinn's collection; one clip is a steady close rotor.
SOURCES.helicopter = { url: OGA + 'helicopter.mp3' };
// Engine loops by domasx2, from low to high revs.
const ENGINE_LOOPS = ['loop_0', 'loop_1_0', 'loop_2_0', 'loop_3_0', 'loop_4_0', 'loop_5_0'];
for (const name of ENGINE_LOOPS) SOURCES[name] = { url: OGA + name + '.wav' };

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
}

/** Downloads a source once; returns its file, or its unpacked folder for a zip. */
function source(name) {
  const { url, zip } = SOURCES[name];
  const file = path.join(cache, name + (zip ? '.zip' : path.extname(decodeURIComponent(url))));
  if (!fs.existsSync(file)) {
    console.log('download', name);
    run('curl', ['-sfL', '-A', 'cityzen-build-sounds/1.0', '-o', file, url]);
  }
  if (!zip) return file;
  const dir = file.slice(0, -4);
  if (!fs.existsSync(dir)) run('unzip', ['-qo', file, '-d', dir]);
  return dir;
}

/** Finds one file by name inside an unpacked source. */
function find(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name === name) return path.join(entry.parentPath ?? entry.path, entry.name);
  }
  throw new Error(`${name} not found in ${dir}`);
}

/** Integrated loudness (LUFS) of a stretch of a file. */
function loudness(file, start = 0, length = 0) {
  const args = ['-nostats', '-hide_banner', '-ss', String(start)];
  if (length) args.push('-t', String(length));
  args.push('-i', file, '-af', 'ebur128', '-f', 'null', '-');
  // ffmpeg writes the ebur128 summary to stderr.
  const res = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  const m = [...res.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  if (!m) throw new Error('no loudness for ' + file);
  return Number(m[1]);
}

function encode(input, target, filter, { channels = 1, bitrate = 80, wav = false } = {}) {
  const dest = path.join(out, target);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  run('ffmpeg', ['-y', '-v', 'error', ...input, '-filter_complex', filter,
    '-ac', String(channels), '-ar', '44100', ...(wav ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'libmp3lame', '-b:a', `${bitrate}k`]), dest]);
  console.log('wrote', target, Math.round(fs.statSync(dest).size / 1024) + ' KB');
}

/**
 * A seamless loop of `length` seconds cut from `start`: the stretch just past
 * the end is crossfaded (equal power) into the beginning, so the last sample
 * runs straight into the first. Levelled to `lufs`.
 */
function loop(file, target, { start, length, fade = 2, lufs = -23, channels = 1, wav = false }) {
  const gain = lufs - loudness(file, start, length);
  // The high-pass removes DC offset and rumble: MP3 cannot hold an offset at
  // the very start of a file, which turned the loop seam into a click.
  const f = `[0:a]highpass=f=30,asplit=3[a][b][c];` +
    `[a]atrim=0:${fade},asetpts=PTS-STARTPTS,afade=t=in:d=${fade}:curve=qsin[head];` +
    `[b]atrim=${length}:${length + fade},asetpts=PTS-STARTPTS,afade=t=out:d=${fade}:curve=qsin[tail];` +
    `[c]atrim=${fade}:${length},asetpts=PTS-STARTPTS[body];` +
    `[head][tail]amix=inputs=2:normalize=0[x];[x][body]concat=n=2:v=0:a=1,volume=${gain.toFixed(1)}dB`; // no limiter: its state would differ at the two ends of the loop
  encode(['-ss', String(start), '-t', String(length + fade), '-i', file], target, f, { channels, wav });
}

/** A one-shot clip, levelled to `lufs` (or copied at its own level). */
function clip(file, target, { start = 0, length = 0, lufs = null, fadeOut = 0 } = {}) {
  const input = ['-ss', String(start), ...(length ? ['-t', String(length)] : []), '-i', file];
  const steps = ['[0:a]anull'];
  if (lufs !== null) steps.push(`volume=${(lufs - loudness(file, start, length)).toFixed(1)}dB`);
  if (fadeOut && length) steps.push(`afade=t=out:st=${length - fadeOut}:d=${fadeOut}`);
  steps.push('alimiter=limit=0.95');
  encode(input, target, steps.join(','), { bitrate: 96 });
}

// --- Music: two calm tracks the game crossfades between ---
const creek = find(source('pleasantCreek'), 'Pleasant Creek Loop.wav');
encode(['-i', creek], 'music/pleasant-creek.mp3', `[0:a]volume=${(-18 - loudness(creek)).toFixed(1)}dB,alimiter=limit=0.95`, { channels: 2, bitrate: 112 });
const city = source('beautifulCity');
encode(['-i', city], 'music/beautiful-city.mp3', `[0:a]volume=${(-18 - loudness(city)).toFixed(1)}dB,alimiter=limit=0.95`, { channels: 2, bitrate: 112 });

// --- Ambience loops (start and length picked from a per-second loudness map) ---
loop(source('street'), 'amb/traffic-near.mp3', { start: 236, length: 20 });
loop(source('street'), 'amb/city-hum.mp3', { start: 158, length: 26 });
loop(source('construction'), 'amb/construction.mp3', { start: 34, length: 26 });
loop(source('birds'), 'amb/birds.mp3', { start: 8, length: 24 });
loop(source('waves'), 'amb/waves.mp3', { start: 0, length: 18.5, fade: 2.3 });

// --- One-shots ---
clip(source('siren'), 'sfx/siren.mp3', { start: 10, length: 3.5, lufs: -14, fadeOut: 0.8 });
clip(source('horn'), 'sfx/horn.mp3', { start: 0, length: 3.4, lufs: -18, fadeOut: 0.15 });
const ui = source('interface');
clip(find(ui, 'confirmation_001.ogg'), 'sfx/notify.mp3');
const impact = source('impact');
const kenney = (name, count, target) => {
  for (let i = 0; i < count; i++) clip(find(impact, `${name}_00${i}.ogg`), `sfx/${target}-${i}.mp3`);
};
kenney('impact_plank_medium', 5, 'build');
kenney('impact_mining', 5, 'bulldoze');
kenney('impact_wood_heavy', 5, 'rubble');
kenney('impact_metal_light', 5, 'crash-light');
kenney('impact_metal_heavy', 5, 'crash-heavy');
kenney('impact_glass_heavy', 5, 'glass');
kenney('footstep_concrete', 5, 'step-concrete');
kenney('footstep_grass', 5, 'step-grass');
kenney('footstep_wood', 5, 'step-wood');

// --- Engine: short seamless loops, kept as WAV (MP3 padding would break the
// loop) with one shared gain so higher revs stay louder, as recorded ---
const engineGain = -18 - loudness(source(ENGINE_LOOPS[0]));
ENGINE_LOOPS.forEach((name, i) => {
  encode(['-i', source(name)], `sfx/engine-${i}.wav`, `[0:a]volume=${engineGain.toFixed(1)}dB`, { wav: true });
});

// --- Rotor: 28 periods of the blade chop (103 ms each), so the rhythm
// carries straight across the loop seam ---
loop(source('helicopter'), 'sfx/rotor.wav', { start: 33.1, length: 28 * 0.103, fade: 0.6, lufs: -18, wav: true });
console.log('done');
