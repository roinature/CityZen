/**
 * The page inside a town cart, which Cart Launcher shows when the cart is played: the map from
 * `map.json`, to pan and zoom, with a card for each town. It has to stand alone, as a cart is
 * served by itself and may load nothing from elsewhere.
 */
export const VIEWER_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>CityZen map</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; height: 100vh; height: 100dvh; overflow: hidden; background: #16221c; color: #e6f0e9; font: 14px/1.45 system-ui, sans-serif; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: grab; }
  aside { position: absolute; left: 12px; top: 12px; width: min(270px, calc(100% - 24px)); max-height: calc(100% - 24px); overflow: auto;
    padding: 14px 16px; background: #1b2a23ee; border: 1px solid #3f5a4b; border-radius: 12px; }
  h1 { margin: 0 0 8px; font-size: 18px; overflow-wrap: anywhere; }
  select { width: 100%; margin-bottom: 8px; padding: 7px; font: inherit; color: inherit; background: #26392f; border: 1px solid #3f5a4b; border-radius: 7px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; margin: 0; }
  dt { color: #9db5a6; } dd { margin: 0; text-align: right; }
  ul { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 10px; margin: 12px 0; padding: 0; list-style: none; font-size: 12px; }
  i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 2px; }
  p { margin: 0; font-size: 12px; color: #9db5a6; }
  @media (max-width: 600px) { aside { top: auto; bottom: 12px; max-height: 45%; } }
</style>
</head>
<body>
<canvas id="map" aria-label="Town map"></canvas>
<aside>
  <h1 id="title">Loading…</h1>
  <select id="pick" aria-label="Town" hidden></select>
  <dl id="facts"></dl>
  <ul id="legend"></ul>
  <p>To play here, open CityZen, choose Import Cart in the menu or on the globe, and pick this file.</p>
</aside>
<script>
(async () => {
  const $ = id => document.getElementById(id);
  const canvas = $('map'), ctx = canvas.getContext('2d');
  let map;
  try { map = await (await fetch('map.json')).json(); }
  catch (e) { $('title').textContent = 'Could not read the map'; return; }
  const rgb = Object.fromEntries(Object.entries(map.legend).map(([k, v]) => [k, [1, 3, 5].map(i => parseInt(v.color.slice(i, i + 2), 16))]));

  // One pixel a cell, lit from the north-west.
  const pictures = map.towns.map(town => {
    const size = town.cells.length, pic = document.createElement('canvas');
    pic.width = pic.height = size;
    const c = pic.getContext('2d'), img = c.createImageData(size, size), h = town.elevations;
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
      const letter = town.cells[z][x], i = z * size + x;
      let light = 1;
      if (h && letter !== '~') {
        const at = (a, b) => h[Math.min(size - 1, Math.max(0, b)) * size + Math.min(size - 1, Math.max(0, a))];
        light = Math.min(1.25, Math.max(.6, 1 + (at(x + 1, z) - at(x - 1, z) + at(x, z + 1) - at(x, z - 1)) / map.cellMetres * .5));
      }
      rgb[letter].forEach((v, k) => { img.data[i * 4 + k] = v * light; });
      img.data[i * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    return pic;
  });

  let chosen = 0, view = { x: 32, z: 32, scale: 8 };
  // Towns around the same place are drawn together, where they lie.
  const place = t => t.site ? t.site.id : '';
  const shown = () => map.towns.map((t, i) => i).filter(i => i === chosen || (place(map.towns[i]) && place(map.towns[i]) === place(map.towns[chosen])));
  const origin = i => ({ x: map.towns[i].tile.tx * 64, z: map.towns[i].tile.tz * 64 });

  function draw() {
    const ratio = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    const several = shown().length > 1;
    for (const i of shown()) {
      const o = origin(i), s = 64 * view.scale;
      const x = (o.x - view.x) * view.scale + w / 2, y = (o.z - view.z) * view.scale + h / 2;
      ctx.drawImage(pictures[i], x, y, s, s);
      if (!several) continue;
      ctx.strokeStyle = i === chosen ? '#ffffff' : '#16221c88';
      ctx.lineWidth = i === chosen ? 2 : 1;
      ctx.strokeRect(x, y, s, s);
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = '#16221c';
      ctx.strokeText(map.towns[i].name, x + s / 2, y + 18); ctx.fillStyle = '#fff';
      ctx.fillText(map.towns[i].name, x + s / 2, y + 18);
    }
  }

  function choose(i, move) {
    chosen = i;
    const t = map.towns[i], o = origin(i);
    $('title').textContent = document.title = t.name;
    $('pick').value = i;
    const facts = [['Residents', t.population.toLocaleString()], ['Happiness', t.happiness + '%'], ['Buildings', t.buildings.toLocaleString()]];
    if (t.site) facts.unshift(['Site', t.site.name + ', ' + t.site.country]);
    if (t.elevations) facts.push(['Highest point', Math.max(...t.elevations) + ' m']);
    $('facts').replaceChildren(...facts.flatMap(([k, v]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = k; dd.textContent = v;
      return [dt, dd];
    }));
    if (move) {
      const w = canvas.clientWidth, h = canvas.clientHeight, narrow = w <= 600;
      // The card covers the left side, or the bottom of a narrow screen: centre the town in the rest.
      const side = narrow ? 0 : 290, foot = narrow ? h * .4 : 0, scale = Math.max(1, Math.min(w - side, h - foot) / 68);
      view = { x: o.x + 32 - side / 2 / scale, z: o.z + 32 + foot / 2 / scale, scale };
    }
    draw();
  }

  for (const { label, color } of Object.values(map.legend)) {
    const li = document.createElement('li'), key = document.createElement('i');
    key.style.background = color;
    li.append(key, label);
    $('legend').append(li);
  }
  map.towns.forEach((t, i) => $('pick').add(new Option(t.name, i)));
  $('pick').hidden = map.towns.length < 2;
  $('pick').onchange = () => choose(+$('pick').value, true);

  const zoom = (factor, x, y) => {
    const scale = Math.min(60, Math.max(1, view.scale * factor));
    const dx = x - canvas.clientWidth / 2, dy = y - canvas.clientHeight / 2;
    view.x += dx / view.scale - dx / scale; view.z += dy / view.scale - dy / scale; view.scale = scale;
    draw();
  };
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .002), e.offsetX, e.offsetY); }, { passive: false });
  const fingers = new Map();
  let moved = 0;
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); if (!fingers.size) moved = 0; fingers.set(e.pointerId, [e.offsetX, e.offsetY]); });
  canvas.addEventListener('pointermove', e => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const now = [e.offsetX, e.offsetY], other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    fingers.set(e.pointerId, now);
    moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
    if (other) {
      const far = p => Math.hypot(p[0] - other[0], p[1] - other[1]) || 1;
      zoom(far(now) / far(was), other[0], other[1]);
    } else {
      view.x -= (now[0] - was[0]) / view.scale; view.z -= (now[1] - was[1]) / view.scale;
      draw();
    }
  });
  canvas.addEventListener('pointercancel', e => fingers.delete(e.pointerId));
  canvas.addEventListener('pointerup', e => {
    fingers.delete(e.pointerId);
    if (moved > 6) return;
    const x = (e.offsetX - canvas.clientWidth / 2) / view.scale + view.x, z = (e.offsetY - canvas.clientHeight / 2) / view.scale + view.z;
    const hit = shown().find(i => { const o = origin(i); return x >= o.x && x < o.x + 64 && z >= o.z && z < o.z + 64; });
    if (hit !== undefined) choose(hit, false);
  });
  addEventListener('resize', draw);
  choose(0, true);
})();
</script>
</body>
</html>
`;
