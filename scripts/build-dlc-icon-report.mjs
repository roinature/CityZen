#!/usr/bin/env node
/**
 * Rebuilds the DLC icon report in docs/dlc-icon-parity/ (open its index.html in a browser).
 *
 * Mounts every pack in dlc/ in a private Vite server, asks the game's own toolbar code for each
 * button's icon, renders what the button places, and compares the packed carts with their folders.
 * Writes slots.js and one sprite sheet per DLC; index.html is the page itself and is not generated.
 *
 * wrong-subject.json lists icons judged by eye to show the wrong thing: DLC -> slot -> icon file.
 * An entry stops counting as soon as the slot uses another file. If you redraw an icon at the
 * same path, remove its entry.
 *
 * Usage: npm run dlc:icon-report   (needs Google Chrome)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const R = fileURLToPath(new URL('../', import.meta.url));
const OUT = R + 'docs/dlc-icon-parity/';
const req = createRequire(R + 'package.json');
const { chromium } = req('playwright-core');
const T = await import('three');
const { unzipSync } = createRequire(R + 'client/package.json')('fflate');
const vite = await import(pathToFileURL(req.resolve('vite')).href);
const WRONG = JSON.parse(fs.readFileSync(OUT + 'wrong-subject.json', 'utf8'));

// ── Runs in the browser: every slot in every DLC, through the game's own modules ──
const auditInPage = async () => {
  const src = await (await fetch('/src/world/ServiceModels.ts')).text();
  const u = re => src.match(re)[1];
  const THREE = await import(u(/from "([^"]*three[^"]*)"/));
  const sh = await import(u(/from "([^"]*shared[^"]*)"/));
  const { DLCManager } = await import('/src/cart/dlcManager.ts');
  const reg = await import('/src/cart/cultureRegistry.ts');
  const { getCityStyle } = await import('/src/world/CityStyle.ts');
  const { BuildingFactory } = await import('/src/world/BuildingFactory.ts');
  const { CityBuildings } = await import('/src/world/CityBuildings.ts');
  const sm = await import('/src/world/ServiceModels.ts');
  const imp = await import('/src/world/ImportedBuildings.ts');
  const dm = await import('/src/world/DLCBuildingModels.ts');
  const ct = await import('/src/ui/cultureToolbar.ts');
  const ti = await import('/src/ui/ToolbarIcons.ts');
  const mi = await import('/src/ui/modernToolbarIcons.ts');
  const aq = await import('/src/world/Aqueduct.ts');
  const { GLTFLoader } = await import(
    /* same dep */ (await (await fetch('/src/world/DLCBuildingModels.ts')).text()).match(
      /import\("([^"]*GLTFLoader[^"]*)"\)/,
    )[1]
  );
  const mgr = new DLCManager();
  const man = await (await fetch('/__dev_dlc/manifest.json')).json();
  const packs = {};
  for (const d of man) {
    await mgr.mount(d);
    packs[d.base.split('/')[2]] = await (await fetch(d.base + 'pack.json')).json();
  }
  const BT = sh.BuildingType,
    types = Object.values(BT).filter(t => !/^road_roundabout_/.test(t));
  const W = 144,
    cv = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(W, W, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const shot = o => {
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xffffff, 0x9a8f80, 2.2));
    const k = new THREE.DirectionalLight(0xffffff, 3);
    k.position.set(3, 6, 5);
    s.add(k);
    s.add(o);
    o.updateMatrixWorld(true);
    const bx = new THREE.Box3().setFromObject(o);
    if (bx.isEmpty()) return null;
    const c = bx.getCenter(new THREE.Vector3()),
      z = bx.getSize(new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 1e5);
    const L = z.length();
    cam.position.copy(c).add(new THREE.Vector3(1, 0.8, 1.25).normalize().multiplyScalar(L * 2));
    cam.lookAt(c);
    cam.updateMatrixWorld();
    let mx = 0;
    const v = new THREE.Vector3(),
      inv = cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    let x0 = 1e9,
      x1 = -1e9,
      y0 = 1e9,
      y1 = -1e9;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? bx.max.x : bx.min.x, i & 2 ? bx.max.y : bx.min.y, i & 4 ? bx.max.z : bx.min.z).applyMatrix4(inv);
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
    const h = (Math.max(x1 - x0, y1 - y0) / 2) * 1.04,
      cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2;
    cam.left = cx - h;
    cam.right = cx + h;
    cam.top = cy + h;
    cam.bottom = cy - h;
    cam.near = 0.001;
    cam.far = L * 6;
    cam.updateProjectionMatrix();
    r.render(s, cam);
    s.remove(o);
    return cv.toDataURL('image/webp', 0.8);
  };
  const f = new BuildingFactory();
  const ld = new GLTFLoader();
  const wait = ms => new Promise(z => setTimeout(z, ms));
  const res = {
    shotW: W,
    types: types.map(t => ({ t, label: sh.BUILDING_DEFS[t]?.label, size: sh.BUILDING_DEFS[t]?.size })),
    cult: {},
    errors: [],
    infra: sh.INFRA_CATEGORIES.map(c => [c.id, c.label, c.types]),
    lineTools: ti.TOOL_ICONS,
    dens: Object.values(sh.ZoneDensity).map(d => [d, ti.getDensityIcon(d), mi.MODERN_DENSITY_ICONS[d]]),
    farms: Object.entries(sh.FARM_USES).map(([k, v]) => [k, v.label, v.icon, mi.MODERN_FARM_ICONS[k]]),
  };
  const DEF = [
    ['Roads', sh.ROAD_TYPES],
    ['Rail', sh.RAIL_CATALOG_TYPES],
    ['Zones', sh.ZONE_TYPES],
    ['Parks', [BT.PARK, BT.PARKING, BT.AUTO_GARAGE, BT.GAS_STATION]],
    ['Stunts', types.filter(t => t.startsWith('stunt_'))],
    ['Waterfront', sh.INFRA_WATERFRONT_TYPES],
    ['Services', []],
  ].map(([label, types]) => ({ label, types }));
  for (const [dir, c] of [['modern', null], ...Object.entries(packs).map(([d, p]) => [d, p.cultures[0]])]) {
    const id = c ? sh.normalizeCultureId(c.id) : 'modern';
    const cu = reg.setActiveCulture(id);
    const C = c ? cu : null;
    if (cu.id !== id) throw Error('culture ' + id);
    const st = getCityStyle(cu.styleId ?? 'classic');
    await aq.loadAqueductKit(id).catch(() => {});
    const o = (res.cult[dir] = {
      id,
      name: cu.name,
      styleId: cu.styleId,
      rules: cu.rules,
      cells: {},
      tools: Object.fromEntries(['pointer', 'bulldoze', 'terrain'].map(k => [k, ct.getCultureToolIcon(k, C)])),
      cats: ct.buildCategories(DEF, C),
      svcs: ct.serviceCategories(C),
    });
    for (const t of types) {
      const allowed = sh.isBuildingAllowedInCulture(t, C);
      const cell = (o.cells[t] = { on: allowed });
      if (!allowed) continue;
      cell.label = sh.getCultureBuildingLabel(t, sh.BUILDING_DEFS[t].label, C);
      cell.icon = ct.getCultureBuildingIcon(t, C);
      cell.photo = cell.icon ? null : BuildingFactory.getBuildingIcon(t);
      try {
        if (sh.isZone(t)) {
          cell.src = 'zone';
          continue;
        }
        const sp = dm.getActiveDLCBuildingModel(t, id);
        await imp.loadBuildingModel(t, id);
        if (sp) {
          cell.src = 'dlc';
          cell.model = sp.id;
          cell.url = sp.url;
          cell.loaded = dm.hasLoadedDLCBuildingModel(t, id);
        } else if (t === BT.WATER_PUMP_STATION && cu.rules?.waterWheels) cell.src = 'rule';
        else if ([BT.WATER_TOWER, BT.WATER_TREATMENT].includes(t) && cu.rules?.aqueducts) cell.src = 'rule';
        else if (/^utility_water/.test(t) && cu.rules?.aqueducts) cell.src = 'rule';
        else cell.src = 'base';
        let ob;
        if (sm.hasServiceModel(t, id) && !sh.isUtilityConduit(t))
          ob = sm.buildServiceModelMesh(t, st, undefined, undefined, undefined, 0, false, true, cu.rules, id);
        else ob = f.createGalleryModel(t, st);
        for (let i = 0; i < 4; i++) await wait(0);
        cell.shot = shot(ob);
      } catch (e) {
        cell.err = String(e);
        res.errors.push([dir, t, cell.err]);
      }
    }
    // zone GLBs
    o.zones = {};
    for (const b of c?.buildings ?? []) {
      if (b.kind === 'building') continue;
      const z = b.zoneType || 'residential';
      try {
        const g = await ld.loadAsync('/__dev_dlc/' + dir + '/' + b.file);
        (o.zones[z] ??= []).push({ id: b.id, name: b.name, dens: b.densities, shot: shot(g.scene) });
      } catch (e) {
        res.errors.push([dir, b.id, String(e)]);
      }
    }
  }
  return res;
};

// ── Runs in the browser: one 12-column sheet of 144 px tiles ──
const drawSheet = async T => {
  const N = 12,
    Z = 144,
    c = document.createElement('canvas');
  c.width = N * Z;
  c.height = Math.ceil(T.length / N) * Z;
  const x = c.getContext('2d');
  for (let i = 0; i < T.length; i++) {
    const [s, k] = T[i],
      im = new Image();
    im.src = s;
    await im.decode();
    const X = (i % N) * Z,
      Y = ((i / N) | 0) * Z;
    if (k === 'svg') {
      x.fillStyle = '#2b3140';
      x.fillRect(X, Y, Z, Z);
      x.drawImage(im, X + 30, Y + 30, 84, 84);
    } else {
      const q = Math.min(im.width, im.height);
      x.drawImage(im, (im.width - q) / 2, (im.height - q) / 2, q, q, X, Y, Z, Z);
    }
  }
  return c.toDataURL('image/webp', 0.86);
};

// ── Runs in the browser: median corner colours of a set of icons ──
const cornerColours = async L => {
  const A = [[], []];
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const x = c.getContext('2d');
  for (const s of L) {
    const i = new Image();
    i.src = s;
    await i.decode();
    x.drawImage(i, 0, 0, 160, 160);
    [
      [2, 2],
      [142, 142],
    ].forEach(([X, Y], k) => {
      const q = x.getImageData(X, Y, 16, 16).data;
      let r = [0, 0, 0];
      for (let j = 0; j < q.length; j += 4) for (let z = 0; z < 3; z++) r[z] += q[j + z] / 256;
      A[k].push(r);
    });
  }
  const med = a =>
    '#' +
    [0, 1, 2]
      .map(z =>
        Math.round(a.map(r => r[z]).sort((m, n) => m - n)[a.length >> 1])
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  return A.map(med);
};

const md5b = b => crypto.createHash('md5').update(b).digest('hex');

/** Files in a DLC folder that its packed cart lacks or holds in another version. */
function staleCartFiles(d) {
  const dir = R + 'dlc/' + d;
  const cart = fs.readdirSync(dir).find(f => f.endsWith('.cart.png'));
  if (!cart) return ['no packed cart'];
  const png = fs.readFileSync(`${dir}/${cart}`);
  const parts = [];
  for (let i = 8; i < png.length; ) {
    const n = png.readUInt32BE(i);
    if (png.toString('latin1', i + 4, i + 8) === 'caRt') parts.push(png.subarray(i + 8, i + 8 + n));
    i += 12 + n;
  }
  const data = Buffer.concat(parts);
  const at = data.indexOf(Buffer.from([0x50, 0x4b, 3, 4]));
  if (at < 0) return ['the cart holds no files'];
  const packed = unzipSync(new Uint8Array(data.subarray(at)));
  const culture = b => JSON.stringify(JSON.parse(Buffer.from(b).toString()).cultures[0]);
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap(f => {
    const full = path.join(f.parentPath, f.name),
      rel = path.relative(dir, full).replaceAll('\\', '/');
    if (!f.isFile() || rel.split('/').some(p => p.startsWith('.')) || /\.cart\.png$|^README|^cover\.png$/.test(rel))
      return [];
    const source = fs.readFileSync(full);
    if (!packed[rel]) return [rel];
    return (rel === 'pack.json' ? culture(source) === culture(packed[rel]) : md5b(source) === md5b(packed[rel]))
      ? []
      : [rel];
  });
}

const cacheDir = path.join(os.tmpdir(), 'cityzen-icon-report-vite');
// Its own port and cache, so a running `npm run dev` is left alone.
const server = await vite.createServer({
  root: R + 'client',
  configFile: R + 'client/vite.config.ts',
  cacheDir,
  logLevel: 'error',
  server: { port: 5399, hmr: false, watch: null, fs: { allow: [R, cacheDir, fs.realpathSync(os.tmpdir())] } },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.warn('Page error:', e.message));
  await page.route('**/__audit', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  await page.goto(server.resolvedUrls.local[0] + '__audit');
  console.log('Rendering every slot…');
  const o = await page.evaluate(auditInPage);
  if (o.errors.length) throw new Error('Some slots failed to render:\n' + o.errors.map(e => e.join(' ')).join('\n'));

  // ── Classify ──
  const carts = Object.fromEntries(
    Object.keys(o.cult)
      .filter(d => d !== 'modern')
      .map(d => [d, { diff: staleCartFiles(d), miss: [] }]),
  );
  const loc = u => (u.startsWith('/__dev_dlc/') ? 'dlc/' + u.slice(11) : 'client/public' + u);
  const uri = f =>
    `data:image/${f.endsWith('svg') ? 'svg+xml' : 'webp'};base64,` + fs.readFileSync(R + f).toString('base64');
  const svgU = s =>
    'data:image/svg+xml;base64,' +
    Buffer.from(
      s
        .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
        .replace(/xmlns="[^"]*" (.*?)xmlns="[^"]*"/, 'xmlns="http://www.w3.org/2000/svg" $1')
        .replace(/currentColor/g, '#fff')
        .replace(/width="\d+"/, 'width="96"')
        .replace(/height="\d+"/, 'height="96"'),
    ).toString('base64');
  const md5 = f => md5b(fs.readFileSync(R + f));
  const GROUPS = [
    ['Roads', /^road/],
    ['Rail', /^rail/],
    ['Zones', /^zone/],
    ['Parks & cars', /^(park|parking|auto_garage|gas_station)$/],
    ['Stunts', /^stunt/],
    ['Waterfront', /^waterfront/],
    ['Energy', /^(energy|utility_power)/],
    ['Water', /^(water_(tower|pump|treat)|utility_water)/],
    ['Sewage', /^(sewage|water_sewage|utility_sewage)/],
    ['Police', /^police/],
    ['Fire', /^fire/],
    ['Health', /^health/],
    ['Education', /^edu/],
    ['Government', /^gov/],
    ['Tourism', /^tour/],
    ['Transport', /^trans/],
    ['Art & culture', /^art/],
  ];
  const missing = new Set();
  const out = { dlcs: [], rows: [] },
    sheets = {};
  const rows = [
    ...['pointer', 'bulldoze', 'terrain'].map(k => [
      'Tools',
      k,
      { pointer: 'Pointer', bulldoze: 'Bulldoze', terrain: 'Terrain' }[k],
    ]),
    ...['Roads', 'Rail', 'Zones', 'Parks', 'Stunts', 'Waterfront', 'Services'].map(k => ['Main groups', k, k]),
    ...GROUPS.flatMap(([g, r]) => o.types.filter(t => r.test(t.t)).map(t => [g, t.t, t.label])),
  ];
  if (rows.length - 10 !== o.types.length) throw Error('row mismatch ' + rows.length + ' ' + o.types.length);
  out.rows = rows;
  for (const [d, c] of Object.entries(o.cult)) {
    const pack = d === 'modern' ? null : JSON.parse(fs.readFileSync(R + `dlc/${d}/pack.json`)).cultures[0];
    const tiles = [],
      idx = {};
    const tile = (k, s, kind) => {
      if (!(k in idx)) {
        idx[k] = tiles.length;
        tiles.push([s, kind]);
      }
      return idx[k];
    };
    const rawIcon = k =>
      pack &&
      (pack.buildingOverrides?.[k]?.icon ??
        (['Roads', 'Rail', 'Zones', 'Parks', 'Stunts', 'Waterfront', 'Services'].includes(k)
          ? pack.toolbar?.categories?.[k]?.icon
          : undefined));
    const mk = (ic, raw, ph) => {
      if (!ic) {
        return ph ? { i: tile(ph, uri(loc(ph)), 'photo'), f: loc(ph), k: 'photo' } : { k: 'swatch' };
      }
      if (ic.startsWith('<svg'))
        return raw && /\.svg$/.test(raw)
          ? { i: tile(raw, svgU(ic), 'svg'), f: `dlc/${d}/${raw}`, k: 'flat' }
          : { i: tile(ic, svgU(ic), 'svg'), f: 'client/src/ui/ToolbarIcons.ts', k: 'line' };
      // The pack names a file that is not there: report it rather than stop.
      if (!fs.existsSync(R + loc(ic))) {
        missing.add(loc(ic));
        return { f: loc(ic), k: 'missing' };
      }
      return { i: tile(ic, uri(loc(ic)), 'img'), f: loc(ic), k: 'own' };
    };
    const cells = {};
    const use = {},
      glb = {},
      wr = Object.entries(WRONG[d] || {});
    for (const [k, ic] of Object.entries(c.tools)) cells[k] = mk(ic);
    for (const g of c.cats) {
      if (g.id === 'Services' ? !c.svcs.length : !g.types.length) continue;
      cells[g.id] = { ...mk(g.icon, rawIcon(g.id)), l: g.label };
    }
    for (const [t, x] of Object.entries(c.cells)) {
      if (!x.on) continue;
      const e = (cells[t] = { ...mk(x.icon, rawIcon(t), x.photo), l: x.label, b: 1 });
      if (x.src === 'zone') {
        const z = t.slice(5),
          l = c.zones[z] || [];
        e.m = pack ? (l.length ? 'dlc' : z === 'agriculture' ? 'fixed' : 'base') : 'modern';
        e.s = l.map(q => tile('z' + q.id, q.shot, 'shot'));
        e.mn = l.map(q => q.name || q.id).join(', ');
      } else {
        e.s = [tile('s' + t, x.shot, 'shot')];
        if (x.src === 'dlc') {
          e.m = 'dlc';
          e.mf = loc(x.url);
          const spec = pack.buildings.find(b => x.model.endsWith(':' + b.id));
          e.mn = spec?.name || x.model.split(':')[1];
          (glb[md5(e.mf)] ??= []).push(t);
        } else
          e.m = !pack
            ? 'modern'
            : x.src === 'rule'
              ? 'rule'
              : /^(road|rail_(track|elec|cross)|stunt|utility)/.test(t)
                ? 'fixed'
                : 'base';
      }
      if (e.k === 'own' || e.k === 'flat') (use[e.f] ??= []).push(t);
    }
    for (const v of Object.values(glb)) if (v.length > 1) for (const t of v) cells[t].g = v.filter(q => q !== t);
    if (pack)
      for (const [t, e] of Object.entries(cells)) {
        if (wr.some(([q, f]) => q === t && e.f === `dlc/${d}/${f}`)) {
          e.w = 1;
          if (e.k === 'own') e.k = 'wrong';
        }
        const u = (use[e.f] || []).filter(q => q !== t);
        if (e.b && u.length) {
          e.u = u;
          if (e.k === 'own') e.k = 'shared';
        }
      }
    const svc =
      d === 'modern'
        ? []
        : c.svcs.map(g => {
            const rs = pack.toolbar?.services?.find(q => q.id === g.id)?.icon;
            return { ...mk(g.icon, rs), l: g.label, n: g.types.length };
          });
    const shops = ['clothes', 'barber', 'laundry', 'tattoo', 'cars', 'guns'].map(k => {
      const v = pack?.shopOverrides?.[k];
      return v?.enabled === false ? null : [v?.icon, v?.name];
    });
    const used = new Set();
    JSON.stringify(pack || {}, (k, v) => {
      if (typeof v === 'string' && v.startsWith('icons/')) used.add(v);
      return v;
    });
    const unused = pack
      ? fs.readdirSync(R + `dlc/${d}/icons`).filter(f => !f.startsWith('.') && !used.has('icons/' + f))
      : [];
    const n = {},
      B = Object.values(cells).filter(e => e.b);
    for (const e of B) n[e.k] = (n[e.k] || 0) + 1;
    out.dlcs.push({
      id: d,
      name: c.name,
      cells,
      svc,
      shops,
      unused,
      n,
      total: B.length,
      base: B.filter(e => e.m === 'base').length,
      files: pack ? fs.readdirSync(R + `dlc/${d}/icons`).filter(f => !f.startsWith('.')).length : 0,
      cart: pack ? carts[d].diff.concat(carts[d].miss) : [],
    });
    sheets[d] = tiles;
  }

  // ── Measure models, for the Bob prompts ──
  const scripts = fs
    .readdirSync(R + 'scripts')
    .filter(f => /^build-.*models\.mjs$|^build-egypt-carts/.test(f))
    .map(f => [f, fs.readFileSync(R + 'scripts/' + f, 'utf8')]);
  const DS = {
    'age-of-pyramids': 'egypt',
    'ancient-greece': 'greece',
    'roman-times': 'roman',
    'ww2-times': 'ww2',
    'edo-japan': 'edo',
    'tibetan-plateau': 'tibet',
    'medieval-europe': 'medieval',
    'viking-norse': 'viking',
    'wild-west': 'wild-west',
    'polynesian-island': 'polynesian',
    'abyssal-reef': 'abyssal',
    'cyberpunk-2099': 'cyberpunk',
    'art-deco-1920s': 'art-deco',
  };
  const stat = f => {
    const b = fs.readFileSync(R + f),
      j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
    const bx = new T.Box3();
    let tri = 0;
    const DIV = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
    const go = (i, m) => {
      const n = j.nodes[i],
        l = new T.Matrix4();
      if (n.matrix) l.fromArray(n.matrix);
      else
        l.compose(
          new T.Vector3(...(n.translation || [0, 0, 0])),
          new T.Quaternion(...(n.rotation || [0, 0, 0, 1])),
          new T.Vector3(...(n.scale || [1, 1, 1])),
        );
      const w = m.clone().multiply(l);
      if (n.mesh != null)
        for (const p of j.meshes[n.mesh].primitives) {
          const a = j.accessors[p.attributes.POSITION],
            q = a.normalized ? DIV[a.componentType] : 1;
          tri += (p.indices != null ? j.accessors[p.indices].count : a.count) / 3;
          bx.union(
            new T.Box3(new T.Vector3(...a.min).divideScalar(q), new T.Vector3(...a.max).divideScalar(q)).applyMatrix4(
              w,
            ),
          );
        }
      for (const c of n.children || []) go(c, w);
    };
    for (const i of j.scenes[j.scene || 0].nodes) go(i, new T.Matrix4());
    const z = bx.getSize(new T.Vector3());
    const u = a => [...new Set((a || []).map(x => x.name).filter(Boolean))];
    return {
      z: [z.x, z.y, z.z].map(v => +v.toFixed(3)),
      t: Math.round(tri),
      m: u(j.materials),
      n: u(j.nodes),
      a: u(j.animations),
    };
  };
  const models = {};
  for (const d of out.dlcs.slice(1)) {
    const c = JSON.parse(fs.readFileSync(R + `dlc/${d.id}/pack.json`)).cultures[0];
    const add = (f, name, desc) => {
      const p = `dlc/${d.id}/${f}`;
      if (!models[p]) {
        const base = f.split('/').pop().replace('.glb', '');
        const sc = scripts
          .filter(([n, s]) => n.startsWith('build-' + DS[d.id]) && new RegExp(`['"\`/]${base}(\\.glb)?['"\`]`).test(s))
          .map(x => 'scripts/' + x[0]);
        models[p] = { name, desc: desc || '', sc, pipe: fs.existsSync(R + p.replace('.glb', '.pipe')), ...stat(p) };
      }
      return p;
    };
    for (const [t, e] of Object.entries(d.cells)) {
      if (e.m !== 'dlc') continue;
      if (t.startsWith('zone_'))
        e.mfs = c.buildings
          .filter(b => b.kind !== 'building' && (b.zoneType || 'residential') === t.slice(5))
          .map(b => add(b.file, b.name || b.id, b.description));
      else {
        const b = c.buildings.find(
          b => b.kind === 'building' && b.buildingType === t && `dlc/${d.id}/${b.file}` === e.mf,
        );
        e.mfs = [add(e.mf.split('/').slice(2).join('/'), b?.name || e.l, b?.description)];
      }
    }
  }

  out.models = models;
  const bg = {};
  for (const d of out.dlcs) {
    const dir = R + (d.id === 'modern' ? 'client/public/toolbar/modern/' : `dlc/${d.id}/icons/`);
    bg[d.id] = await page.evaluate(
      cornerColours,
      fs
        .readdirSync(dir)
        .filter(f => f.endsWith('.webp'))
        .map(f => 'data:image/webp;base64,' + fs.readFileSync(dir + f).toString('base64')),
    );
  }
  for (const d of out.dlcs) {
    d.bg = bg[d.id];
    d.icons = d.id === 'modern' ? [] : fs.readdirSync(R + `dlc/${d.id}/icons`).filter(f => /\.(webp|svg)$/.test(f));
    if (d.id !== 'modern') {
      const v = JSON.parse(fs.readFileSync(R + `dlc/${d.id}/pack.json`)).cultures[0].buildingOverrides || {};
      for (const [t, e] of Object.entries(d.cells)) if (v[t]?.description) e.d = v[t].description;
    }
  }

  const now = new Date();
  out.date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  for (const d of out.dlcs) {
    const url = await page.evaluate(drawSheet, sheets[d.id]);
    d.tiles = sheets[d.id].length;
    fs.writeFileSync(`${OUT}${d.id}.webp`, Buffer.from(url.split(',')[1], 'base64'));
  }
  fs.writeFileSync(OUT + 'slots.js', 'window.AUDIT=' + JSON.stringify(out).replace(/</g, '\\u003c') + ';\n');

  const none = d => (d.n.line || 0) + (d.n.photo || 0) + (d.n.swatch || 0) + (d.n.missing || 0);
  console.log(`${'DLC'.padEnd(20)} Buttons  No era icon  Wrong subject  Modern building  Stale in cart`);
  for (const d of out.dlcs.slice(1))
    console.log(
      `${d.id.padEnd(20)} ${String(d.total).padStart(7)} ${String(none(d)).padStart(12)} ${String(d.n.wrong || 0).padStart(14)} ${String(d.base).padStart(16)} ${String(d.cart.length).padStart(14)}`,
    );
  if (missing.size)
    console.warn(`\n${missing.size} icon files are named in a pack but do not exist:\n  ${[...missing].join('\n  ')}\n`);
  console.log('Report: docs/dlc-icon-parity/index.html');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  // Vite can hang while closing with a page still attached; everything is written by now.
  setTimeout(() => process.exit(), 3000).unref();
  await browser?.close();
  await server.close();
  process.exit();
}
