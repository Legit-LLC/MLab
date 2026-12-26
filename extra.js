// Gold data, scoring, old photos, land boundaries, landowner guide, units, backup
const db = new Promise(ok => { const r = indexedDB.open('mlabw', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); });
const get = async k => { const d = await db; return new Promise(ok => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); }); };
const put = async (k, v) => localStorage.setItem('date_' + k, new Date().toLocaleDateString()) || (await db).transaction('kv', 'readwrite').objectStore('kv').put(v, k);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const data = { samples: [], mines: [], claims: [], lands: [] };
const dots = L.layerGroup().addTo(map), heat = L.layerGroup().addTo(map), land = L.layerGroup().addTo(map), say = t => $('#status').textContent = t;
const DEF = { samples: 70, mines: 50, markers: 30 };
let weights = { ...DEF, ...JSON.parse(localStorage.getItem('weights') || '{}') };

function rows(text) {
  text = text.replace(/^\uFEFF/, '');
  const out = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); out.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
function pick(accept, done) { const i = el('input', { type: 'file', accept }); i.onchange = () => i.files[0] && done(i.files[0]); i.click(); }

// Imports only the points inside the current view, so big statewide files stay usable
function importCsv(kind) {
  pick('.csv,.txt', async f => {
    say('Reading file…');
    const [head, ...body] = rows(await f.text()), d = $('#d');
    const sel = guess => { const s = el('select', {}, ...head.map((h, i) => el('option', { value: i, textContent: h }))); const n = head.findIndex(h => guess.test(h)); s.value = Math.max(0, n); return s; };
    const lat = sel(/^lat/i), lon = sel(/^(lon|lng)/i), val = sel(kind === 'samples' ? /^au(_|$)/i : /name|site/i);
    d.replaceChildren(el('h3', { textContent: 'Which columns?' }), 'Latitude ', lat, el('br'), 'Longitude ', lon, el('br'), kind === 'samples' ? 'Gold value ' : 'Name ', val, el('br'),
      button('Import', async () => {
        d.close(); const view = map.getBounds();
        const got = body.map(r => ({ at: [+r[lat.value], +r[lon.value]], v: r[val.value] || '' }))
          .filter(p => p.at[0] && p.at[1] && view.contains(p.at) && (kind !== 'samples' || +p.v > 0)).slice(0, 5000);
        data[kind] = got; await put(kind, got); paint(); say(`Imported ${got.length} points in this view.`);
      }), button('Cancel', () => d.close()));
    d.showModal();
  });
}
function paint() {
  dots.clearLayers();
  for (const [kind, color] of [['samples', '#FFD76A'], ['mines', '#000'], ['claims', '#8E2B1F']])
    for (const p of data[kind]) L.circleMarker(p.at, { radius: 5, color, fillOpacity: .9 }).bindTooltip(el('span', { textContent: `${kind}: ${p.v} (saved ${localStorage.getItem('date_' + kind) || 'unknown'})` })).addTo(dots);
}

// Gold-likely shading: a weighted rule of what lies within half a mile of each cell. Not a probability.
function score() {
  heat.clearLayers();
  const s = map.getSize(), step = 36, sets = { samples: data.samples, mines: data.mines, markers: marks };
  const total = weights.samples + weights.mines + weights.markers;
  if (!total || !Object.values(sets).some(a => a.length)) return say('Import samples or mines first.');
  const near = Object.fromEntries(Object.entries(sets).map(([k, a]) => [k, a.filter(p => map.getBounds().pad(.1).contains(p.at))]));
  for (let x = 0; x < s.x; x += step) for (let y = 0; y < s.y; y += step) {
    const b = L.latLngBounds(map.containerPointToLatLng([x, y]), map.containerPointToLatLng([x + step, y + step])), c = b.getCenter();
    let v = 0;
    for (const k in near) v += weights[k] * Math.min(1, near[k].filter(p => map.distance(c, p.at) < 805).length / 3);
    v /= total;
    if (v > 0) L.rectangle(b, { stroke: false, fillColor: '#FFD76A', fillOpacity: .15 + v * .55, interactive: false }).addTo(heat);
  }
  say('Brighter means more evidence nearby. Unshaded means little data, not no gold.');
}

function importLand() {
  pick('.geojson,.json', async f => {
    try { const g = JSON.parse(await f.text()); await put('lands', g); drawLand(g); say('Boundaries imported.'); }
    catch { say('That file is not valid GeoJSON.'); }
  });
}
function drawLand(g) { land.clearLayers(); L.geoJSON(g, { onEachFeature: (ft, l) => l.bindTooltip(el('span', { textContent: `Boundary or federal claim ${ft.properties?.CSE_NAME || ft.properties?.CLAIM_NAME || ''} (saved ${localStorage.getItem('date_lands') || 'unknown'})` })), style: { color: '#fff', weight: 2, fillOpacity: .05 } }).addTo(land); }

// Old photos: placed by hand on the current view, so alignment is rough
let photos = [], shown;
function showPhoto(i) { if (shown) map.removeLayer(shown); const p = photos[i]; if (!p) return; shown = L.imageOverlay(p.url, p.b, { opacity: +$('#fade').value }).addTo(map); say('Photo year ' + p.year + ' (rough placement)'); }
function addPhoto() {
  pick('image/*', f => ask('Year of this photo', async year => {
    const r = new FileReader();
    r.onload = async () => { const b = map.getBounds(); photos.push({ year, url: r.result, b: [b.getSouthWest(), b.getNorthEast()].map(p => [p.lat, p.lng]) }); photos.sort((a, c) => a.year.localeCompare(c.year)); await put('photos', photos); showPhoto(photos.findIndex(p => p.url === r.result)); };
    r.readAsDataURL(f);
  }));
}

function guide() {
  const d = $('#d'), t = el('textarea', { rows: 8, value: localStorage.getItem('guide') || '' });
  t.oninput = () => localStorage.setItem('guide', t.value);
  d.replaceChildren(el('h3', { textContent: 'My own approach' }), t, el('h3', { textContent: 'Starter guide' }),
    el('p', { textContent: '“I metal detect as a hobby. Would you be open to me searching part of your property? I fill every hole and follow your boundaries. If you’ve lost something, describe it and I’ll look for it. If I find it, it’s yours. I keep the other finds.”' }),
    el('p', { textContent: 'Get it in writing: areas, dates, digging method, who keeps what, lost items, mineral rights, and that the owner can end it.' }), button('Close', () => d.close()));
  d.showModal();
}
function backup() {
  const out = { photos, digs, sites, packs, marks, weights, guide: localStorage.getItem('guide'), ...data };
  el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out)])), download: 'MLabW-backup.json' }).click();
}

const presets = () => JSON.parse(localStorage.getItem('presets') || '{}');
function loadPreset() {
  const d = $('#d');
  d.replaceChildren(el('h3', { textContent: 'Saved presets' }), ...Object.entries(presets()).map(([n, w]) => button(n, () => { localStorage.setItem('weights', JSON.stringify(w)); location.reload(); })), button('Close', () => d.close()));
  d.showModal();
}

const box = el('div'), group = (title, ...kids) => box.append(el('h3', { textContent: title }), ...kids);
group('Gold data', button('Import samples', () => importCsv('samples')), button('Import mines', () => importCsv('mines')), button('Import claims', () => importCsv('claims')), button('Import boundaries', importLand));
group('Gold score', ...Object.keys(DEF).map(k => { const i = el('input', { type: 'range', value: weights[k] }); i.oninput = () => { weights[k] = +i.value; localStorage.setItem('weights', JSON.stringify(weights)); }; return el('label', {}, 'Weight: ' + k, i); }),
  button('Score this view', score), button('Clear', () => heat.clearLayers()),
  button('Save preset', () => ask('Preset name', n => { const p = presets(); p[n] = weights; localStorage.setItem('presets', JSON.stringify(p)); say('Preset saved.'); })),
  button('Load preset', loadPreset),
  button('Reset', () => { localStorage.removeItem('weights'); location.reload(); }));
const fade = el('input', { type: 'range', id: 'fade', min: 0, max: 1, step: .05, value: .7 }); fade.oninput = () => shown && shown.setOpacity(+fade.value);
let at = 0;
group('Then and now', button('Add old photo', addPhoto), button('Next year', () => photos.length && showPhoto(at = (at + 1) % photos.length)), button('Hide', () => shown && map.removeLayer(shown)), fade);
let metric = false, scale;
document.querySelector('.leaflet-control-scale')?.remove();
const setScale = () => { if (scale) scale.remove(); scale = L.control.scale({ metric, imperial: !metric }).addTo(map); };
group('Tools', button('Landowner guide', guide), button('Back up', backup), button('Miles / km', () => { metric = !metric; setScale(); }));
$('#links').previousElementSibling.before(box); setScale();
(async () => { for (const k of ['samples', 'mines', 'claims']) data[k] = await get(k) || []; photos = await get('photos') || []; const g = await get('lands'); if (g) drawLand(g); paint(); })();
