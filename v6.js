// Settings, debug, help, spot bars, photos, search, measure, print, auto backup
const box4 = el('div'), add4 = (t, ...k) => box4.append(el('h3', { textContent: t }), ...k);
const pop = (title, ...kids) => { const d = $('#d'); d.replaceChildren(el('h3', { textContent: title }), ...kids, button('Close', () => d.close())); if (!d.open) d.showModal(); };
let online = localStorage.getItem('online') !== 'off', zoom = +(localStorage.getItem('zoom') || 15);
window.mlab.online(online);
packs.forEach(p => p.zoom ||= 15);
keys = function (b) {
  b.zoom ||= zoom; const out = [];
  for (let z = 8; z <= b.zoom; z++) {
    const a = map.project(b.nw, z).divideBy(256).floor(), c = map.project(b.se, z).divideBy(256).floor();
    if ((c.x - a.x + 1) * (c.y - a.y + 1) > 8000) return null;
    for (let x = a.x; x <= c.x; x++) for (let y = a.y; y <= c.y; y++) for (const l in layers) out.push(`${l}/${z}/${y}/${x}`);
  }
  return out;
};
function settings() {
  const net = el('input', { type: 'checkbox', checked: online }), res = el('select', {}, ...[[13, 'Low'], [15, 'Standard'], [16, 'High']].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === zoom })));
  net.onchange = () => { online = net.checked; localStorage.setItem('online', online ? 'on' : 'off'); window.mlab.online(online); };
  res.onchange = () => { zoom = +res.value; localStorage.setItem('zoom', zoom); };
  pop('Settings', el('p', {}, 'Online features ', net), el('p', {}, 'Trip Pack resolution ', res), button('Miles / km', () => { metric = !metric; setScale(); }));
}
async function debug() {
  const out = el('pre', { textContent: 'Checking…' }); out.style.whiteSpace = 'pre-wrap';
  pop('Debug', out, button('Copy report', async () => navigator.clipboard.writeText(out.textContent + '\n\n' + await window.mlab.errors())));
  const dates = ['samples', 'mines', 'claims', 'lands', 'state'].map(k => `${k}: ${localStorage.getItem('date_' + k) || 'never'}`);
  out.textContent = [await window.mlab.status(), 'Data saved:', ...dates].join('\n');
}
// Stacked gold bars for one spot: an evidence score, not odds
function spot() {
  say('Click a spot.');
  map.once('click', e => {
    const f = feats(e.latlng), t = weights.samples + weights.mines + weights.markers || 1, n = Math.round(100 * (f[0] * weights.samples + f[1] * weights.mines + f[2] * weights.markers) / t);
    const bars = ['Strong', 'Good', 'Some', 'Little', 'Very little'].map((name, i) => { const b = el('div', { textContent: name }); b.style.cssText = `margin:3px auto;width:${50 + i * 12}%;text-align:center;font-weight:700;color:#000;background:${n > (4 - i) * 20 ? '#FFD76A' : '#A8936F'}`; return b; });
    const big = el('h1', { textContent: n }); big.style.textAlign = 'center';
    pop('Gold evidence score (not a probability)', big, ...bars);
  });
}
function findPhoto() {
  const g = digs.at(-1); if (!g) return say('Record a dig first.');
  pick('image/*', f => { const r = new FileReader(); r.onload = async () => { g.photo = r.result; await put('digs', digs); say('Photo added to last dig.'); }; r.readAsDataURL(f); });
}
const seePhotos = () => pop('Find photos', ...digs.filter(g => g.photo).flatMap(g => [el('p', { textContent: `${g.day} ${g.what}` }), el('img', { src: g.photo, width: 320 })]));
const search = el('input', { placeholder: 'lat, lon or mine name' });
search.onchange = () => {
  const m = search.value.match(/^\s*(-?[\d.]+)[ ,]+(-?[\d.]+)\s*$/);
  const hit = m ? [+m[1], +m[2]] : data.mines.find(p => p.v.toLowerCase().includes(search.value.toLowerCase()))?.at;
  hit ? map.setView(hit, 14) : say('Not found. Download mines for that area first.');
};
let line = null;
const ruler = L.layerGroup().addTo(map);
function measure() { ruler.clearLayers(); line = line ? null : []; say(line ? 'Click points. Press Measure again to stop.' : ''); }
map.on('click', e => {
  if (!line) return; line.push(e.latlng); L.polyline(line, { color: '#fff' }).addTo(ruler);
  const m = line.slice(1).reduce((s, p, i) => s + map.distance(line[i], p), 0);
  // area of the closed shape, on a flat approximation that suits small sites
  const k = 111320, cos = Math.cos(line[0].lat * Math.PI / 180), xy = line.map(p => [(p.lng - line[0].lng) * k * cos, (p.lat - line[0].lat) * k]);
  const area = Math.abs(xy.reduce((s, [x, y], i) => { const [u, v] = xy[(i + 1) % xy.length]; return s + x * v - u * y; }, 0)) / 2;
  const dist = metric ? `${(m / 1000).toFixed(2)} km` : `${(m / 1609.34).toFixed(2)} miles`;
  say(line.length < 3 ? dist : `${dist}, area ${metric ? (area / 10000).toFixed(2) + ' hectares' : (area / 4046.86).toFixed(2) + ' acres'}`);
});
const HELP = [['Maps', 'Topo, imagery, hillshade and elevation layers. Search by coordinates or mine name.'], ['Trip Packs', 'Trip Pack is our name for an area download. Select area, click two corners. Delete asks twice.'],
  ['Markers', 'Add marker, click the map, type a note.'], ['Data', 'Zoom to your area, then download or import samples, mines and claims. Verify claims with BLM and DNR.'],
  ['Scores', 'Score this view and Check a spot show evidence, not odds. Weights and presets are yours. Learning needs 10 gold and 10 other digs.'], ['Digs', 'Record dig, add a photo, export a trip report, import a GPS track.'],
  ['Photos', 'Add or align old photos, step through years, export a GIF.'], ['Activity', 'Find activity flags lines and right angles. Marking 8 human and 8 Natural spots trains it.'],
  ['Land', 'Starter rules and your own rules. Verify before relying on them.'], ['Phone', 'Save a pack file for USB or offer packs over Wi-Fi.'],
  ['Safekeeping', 'A backup is saved daily on this computer. Debug shows errors and service status.']];
const help = () => pop('Help', ...HELP.map(([a, b]) => el('details', {}, el('summary', { textContent: a }), el('p', { textContent: b }))));
add4('Find', search, button('Check a spot', spot), button('Measure', measure), button('Print map', () => print()));
add4('Finds', button('Photo for last dig', findPhoto), button('See photos', seePhotos));
add4('App', button('Settings', settings), button('Help', help), button('Debug', debug));
$('aside h1').after(box4);
document.head.append(el('style', { textContent: '@media print{aside,.leaflet-control-zoom{display:none}body{height:100vh}}' }));
setTimeout(async () => {
  await window.mlab.autosave(JSON.stringify({ packs, marks, weights, guide: localStorage.getItem('guide'), digs, sites, photos, ...data }));
  if (!localStorage.getItem('welcomed')) { localStorage.setItem('welcomed', 1); pop('Welcome to MLabW', el('p', { textContent: '1. Zoom to your area. 2. Select area to save a Trip Pack. 3. Download gold data. 4. Score the view. Help explains each button.' })); }
}, 4000);
