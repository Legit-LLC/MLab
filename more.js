// Dig log, trip report, covered ground, box flags, two scores, learning, rules, activity, alignment, GIF, restore
let digs = [], sites = [], tool = '';
const extra = L.layerGroup().addTo(map), odds = L.layerGroup().addTo(map), covered = L.layerGroup().addTo(map);
const form = (title, fields, done) => {
  const d = $('#d'), inputs = fields.map(([n, v]) => Array.isArray(v) ? el('select', {}, ...v.map(t => el('option', { textContent: t }))) : el('input', { value: v }));
  d.replaceChildren(el('h3', { textContent: title }), ...fields.flatMap(([n], i) => [el('div', { textContent: n }), inputs[i]]),
    button('Save', () => { d.close(); done(inputs.map(i => i.value)); }), button('Cancel', () => d.close()));
  d.showModal();
};
const today = () => new Date().toISOString().slice(0, 10);

function redraw() {
  extra.clearLayers();
  for (const g of digs) L.circleMarker(g.at, { radius: 6, color: '#fff', fillColor: g.what === 'Gold' ? '#FFD76A' : '#47331D', fillOpacity: 1 }).bindTooltip(el('span', { textContent: `${g.what}, ID ${g.tid}, ${g.depth} in` })).addTo(extra);
  for (const s of sites) L.circleMarker(s.at, { radius: 7, color: '#87CEEB' }).bindTooltip(el('span', { textContent: s.text })).addTo(extra);
  // Box flag: four or more logged hits within 10 feet of one of them
  for (const g of digs) if (digs.filter(o => map.distance(g.at, o.at) < 3.05).length >= 4) L.circle(g.at, { radius: 4, color: '#ff7b6b' }).bindTooltip('Cluster: possible box').addTo(extra);
}
map.on('click', e => {
  const at = [e.latlng.lat, e.latlng.lng], t = tool; tool = '';
  if (t === 'dig') form('Record dig', [['Found', ['Gold','Silver','Coin','Jewelry','Pull tab','Bullet or casing','Iron or nail','Other','Empty hole','Not dug']], ['Target ID', ''], ['Depth (inches)', '']],
    async ([what, tid, depth]) => { digs.push({ at, what, tid, depth, day: today() }); await put('digs', digs); redraw(); });
  if (t === 'activity') form('Human activity', [['Type', ['Old homestead','Old road','Trail','Mine working','Tailings','Natural','Other']]], async ([text]) => { sites.push({ at, text }); await put('sites', sites); redraw(); });
  if (t === 'rule') form('Land rule here', [['May detect', ['Unknown','Yes','No','With permission']], ['May keep', ['Unknown','Yes','No','By agreement']], ['Official source', ''], ['Date checked', today()]],
    async ([a, b, c, dd]) => { sites.push({ at, text: `Detect: ${a}. Keep: ${b}. ${c} (${dd})` }); await put('sites', sites); redraw(); });
});
const arm = (t, msg) => { tool = t; say(msg); };

function report() {
  const lines = digs.map(g => `${g.day}  ${g.what}  ID ${g.tid}  ${g.depth} in  ${g.at[0].toFixed(5)}, ${g.at[1].toFixed(5)}`);
  el('a', { href: URL.createObjectURL(new Blob([`MLab trip report\n${digs.length} digs\n\n${lines.join('\n')}`])), download: 'MLabW-trip-report.txt' }).click();
}
function track() {
  pick('.gpx', async f => {
    const x = new DOMParser().parseFromString(await f.text(), 'text/xml'), pts = [...x.querySelectorAll('trkpt')].map(p => [+p.getAttribute('lat'), +p.getAttribute('lon')]);
    L.polyline(pts, { color: shade.value, weight: 16, opacity: .45 }).addTo(covered); say(pts.length ? 'Covered ground shaded.' : 'No track points found.');
  });
}
const shade = el('select', {}, el('option', { value: '#000', textContent: 'Dark shade' }), el('option', { value: '#C4621C', textContent: 'Burnt orange' }));

// Two scores per cell. Likely: nearby evidence. Detectable: placer mines and your own gold digs.
const feats = c => [data.samples, data.mines, marks].map(a => Math.min(1, a.filter(p => map.distance(c, p.at) < 805).length / 3));
let model = JSON.parse(localStorage.getItem('model') || 'null');
function train() {
  const set = digs.filter(g => g.what !== 'Not dug').map(g => [[1, ...feats(g.at)], g.what === 'Gold' ? 1 : 0]);
  const gold = set.filter(s => s[1]).length;
  if (gold < 10 || set.length - gold < 10) return say(`Learning needs 10 gold and 10 other digs. You have ${gold} and ${set.length - gold}.`);
  const w = [0, 0, 0, 0];
  for (let n = 0; n < 500; n++) for (const [x, y] of set) { const p = 1 / (1 + Math.exp(-x.reduce((s, v, i) => s + v * w[i], 0))); x.forEach((v, i) => w[i] += .05 * (y - p) * v); }
  model = w; localStorage.setItem('model', JSON.stringify(w)); say('Learned from your digs. Score shown uses it.');
}
function two(kind) {
  odds.clearLayers(); const s = map.getSize();
  for (let x = 0; x < s.x; x += 36) for (let y = 0; y < s.y; y += 36) {
    const b = L.latLngBounds(map.containerPointToLatLng([x, y]), map.containerPointToLatLng([x + 36, y + 36])), c = b.getCenter(), f = feats(c);
    let v;
    if (kind === 'learned') { if (!model) return say('Train first.'); v = f.some(Boolean) ? 1 / (1 + Math.exp(-[1, ...f].reduce((a, k, i) => a + k * model[i], 0))) : 0; }
    else v = Math.min(1, (data.mines.filter(p => /placer/i.test(p.v) && map.distance(c, p.at) < 805).length + digs.filter(g => g.what === 'Gold' && map.distance(c, g.at) < 805).length) / 3);
    if (v) L.rectangle(b, { stroke: false, fillColor: kind === 'learned' ? '#87CEEB' : '#C4621C', fillOpacity: .15 + v * .5, interactive: false }).addTo(odds);
  }
}

// Alignment: match 3 points on the photo to the same 3 points on the map
function align() {
  pick('image/*', f => {
    const img = new Image(); img.onload = () => {
      const src = [], dst = [], d = $('#d'); img.style.width = '320px';
      const next = () => { d.replaceChildren(el('p', { textContent: `Click landmark ${src.length + 1} of 3 on the photo` }), img); d.showModal(); };
      img.onclick = e => { const k = img.naturalWidth / img.width; src.push([e.offsetX * k, e.offsetY * k]); d.close(); say('Now click the same landmark on the map.');
        map.once('click', m => { dst.push(m.latlng); if (dst.length < 3) next(); else warp(img, src, dst); }); };
      next();
    }; img.src = URL.createObjectURL(f);
  });
}
function warp(img, src, dst) {
  const z = 17, pts = dst.map(p => map.project(p, z));
  const det = (a, b, c) => a[0] * (b[1] - c[1]) - a[1] * (b[0] - c[0]) + b[0] * c[1] - c[0] * b[1];
  const D = det(...src); if (Math.abs(D) < 1) return say('Those points are in a line. Try again.');
  const solve = v => [(v[0] * (src[1][1] - src[2][1]) + v[1] * (src[2][1] - src[0][1]) + v[2] * (src[0][1] - src[1][1])) / D,
    (v[0] * (src[2][0] - src[1][0]) + v[1] * (src[0][0] - src[2][0]) + v[2] * (src[1][0] - src[0][0])) / D,
    (v[0] * (src[1][0] * src[2][1] - src[2][0] * src[1][1]) + v[1] * (src[2][0] * src[0][1] - src[0][0] * src[2][1]) + v[2] * (src[0][0] * src[1][1] - src[1][0] * src[0][1])) / D];
  const [a, c, e] = solve(pts.map(p => p.x)), [b, dd, f] = solve(pts.map(p => p.y));
  const corners = [[0, 0], [img.naturalWidth, 0], [0, img.naturalHeight], [img.naturalWidth, img.naturalHeight]].map(([x, y]) => [a * x + c * y + e, b * x + dd * y + f]);
  const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, k = Math.min(1, 2000 / Math.max(w, h));
  const cv = el('canvas', { width: w * k, height: h * k }), g = cv.getContext('2d');
  g.setTransform(a * k, b * k, c * k, dd * k, (e - x0) * k, (f - y0) * k); g.drawImage(img, 0, 0);
  const bounds = [map.unproject([x0, y0 + h], z), map.unproject([x0 + w, y0], z)].map(p => [p.lat, p.lng]);
  ask('Year of this photo', async year => { photos.push({ year, url: cv.toDataURL(), b: bounds }); photos.sort((m, n) => m.year.localeCompare(n.year)); await put('photos', photos); showPhoto(photos.findIndex(p => p.b === bounds)); });
}
// GIF of the saved years, drawn over the current view
async function gif() {
  if (photos.length < 2) return say('Add at least two years first.');
  const s = map.getSize(), k = Math.min(1, 800 / s.x), cv = el('canvas', { width: Math.round(s.x * k), height: Math.round(s.y * k) }), g = cv.getContext('2d'), frames = [];
  for (const p of photos) {
    const img = new Image(); img.src = p.url; await img.decode();
    const a = map.latLngToContainerPoint([p.b[1][0], p.b[0][1]]), b = map.latLngToContainerPoint([p.b[0][0], p.b[1][1]]);
    g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, a.x * k, a.y * k, (b.x - a.x) * k, (b.y - a.y) * k);
    g.fillStyle = '#FFD76A'; g.font = '32px system-ui'; g.fillText(p.year, 12, 40);
    frames.push(g.getImageData(0, 0, cv.width, cv.height).data);
  }
  say(await window.mlab.gif(frames, cv.width, cv.height) ? 'GIF saved.' : 'GIF not saved.');
}
function restore() {
  pick('.json', async f => {
    const o = JSON.parse(await f.text());
    if (!confirm('Replace current data with this backup?')) return;
    for (const k of ['samples', 'mines', 'claims', 'digs', 'sites', 'photos']) await put(k, o[k] || []);
    store('packs', o.packs || []); store('marks', o.marks || []); localStorage.setItem('guide', o.guide || ''); localStorage.setItem('weights', JSON.stringify(o.weights || {})); location.reload();
  });
}

const more = el('div'), part = (title, ...kids) => more.append(el('h3', { textContent: title }), ...kids);
part('Field log', button('Record dig', () => arm('dig', 'Click where you dug.')), button('Trip report', report), button('Import GPS track', track), shade);
part('Gold scores', button('Detectable', () => two('detect')), button('Learn from digs', train), button('Show learned', () => two('learned')), button('Clear scores', () => odds.clearLayers()));
part('Places', button('Add human activity', () => arm('activity', 'Click the spot.')), button('Add land rule', () => arm('rule', 'Click the land.')), button('Elevation shading', () => show('lidar')));
part('Photo tools', button('Align photo (3 points)', align), button('Export GIF', gif));
more.append(button('Restore backup', restore));
$('#links').previousElementSibling.before(more);
(async () => { digs = await get('digs') || []; sites = await get('sites') || []; redraw(); })();
