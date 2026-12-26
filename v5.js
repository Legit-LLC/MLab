// Gold samples, state claims, Trip Pack sending, human activity finder
const box3 = el('div'), add3 = (t, ...k) => box3.append(el('h3', { textContent: t }), ...k);
async function samples() {
  say('Downloading USGS gold samples…');
  try {
    const u = 'https://mrdata.usgs.gov/services/wfs/agdb2?service=WFS&version=1.0.0&request=', xml = s => new DOMParser().parseFromString(s, 'text/xml');
    const types = [...xml(await window.mlab.fetch(u + 'GetCapabilities')).querySelectorAll('FeatureType > Name')].map(n => n.textContent), got = [];
    for (const t of types) {
      const doc = xml(await window.mlab.fetch(`${u}GetFeature&typeName=${t}&maxFeatures=2000&bbox=${bbox()}`));
      for (const m of doc.getElementsByTagName('gml:featureMember')) {
        const au = [...m.getElementsByTagName('*')].find(n => /(^|:)au(_|$)/i.test(n.tagName) && +n.textContent > 0);
        const c = m.getElementsByTagName('gml:Point')[0]?.textContent.trim().split(/[ ,]+/).map(Number);
        if (au && c) got.push({ at: [c[1], c[0]], v: `${au.tagName} ${au.textContent}` });
      }
    }
    data.samples = got; await put('samples', got); paint(); say(`${got.length} samples with gold (USGS data through 2009).`);
  } catch { say('Sample download failed. Use Import samples instead.'); }
}
const stateLayer = L.layerGroup().addTo(map);
const drawState = g => { stateLayer.clearLayers(); L.geoJSON(g, { onEachFeature: (ft, l) => l.bindTooltip(el('span', { textContent: `State claim ${ft.properties?.CSE_NAME || ft.properties?.CLAIM_NAME || ''} (saved ${localStorage.getItem('date_state') || 'unknown'})` })), style: { color: '#87CEEB', weight: 2, fillOpacity: .05 } }).addTo(stateLayer); };
async function stateClaims() {
  say('Downloading state claims…');
  try {
    const g = JSON.parse(await window.mlab.fetch('https://arcgis.dnr.alaska.gov/arcgis/rest/services/OpenData/NaturalResource_StateMiningClaim/MapServer/0/query?f=geojson&where=1%3D1&outFields=CLAIM_NAME&inSR=4326&outSR=4326&geometryType=esriGeometryEnvelope&geometry=' + bbox()));
    if (!g.features) throw new Error();
    await put('state', g); drawState(g); say(`${g.features.length} active state claims${g.features.length >= 2000 ? ' (limit reached, zoom in)' : ''}.`);
  } catch { say('State claim download failed.'); }
}
const offer = () => window.mlab.offer(packs.map(p => ({ ...p, keys: keys(p) })));
async function sendPack() {
  if (!packs.length) return say('Save a Trip Pack first.');
  const d = $('#d');
  d.replaceChildren(el('h3', { textContent: 'Send to phone' }), el('p', { textContent: 'Save a pack file to copy over USB:' }),
    ...packs.map(p => button(p.name, async () => { d.close(); say(await window.mlab.exportPack({ ...p, keys: keys(p) }) ? 'Pack file saved. Copy it to your phone.' : 'Not saved.'); })),
    button('Offer all over Wi-Fi', async () => { d.close(); await offer(); await sync(); }), button('Close', () => d.close()));
  d.showModal();
}
// Human activity: edge-direction patterns. Man-made ground tends to have straight lines and right angles.
async function patches() {
  const z = 15, b = map.getBounds(), a = map.project(b.getNorthWest(), z).divideBy(256).floor(), c = map.project(b.getSouthEast(), z).divideBy(256).floor(), out = [];
  if ((c.x - a.x + 1) * (c.y - a.y + 1) > 80) return null;
  for (let x = a.x; x <= c.x; x++) for (let y = a.y; y <= c.y; y++) {
    const img = await createImageBitmap(new Blob([await window.mlab.tile(`lidar/${z}/${y}/${x}`)])).catch(() => null);
    if (!img) continue;
    const g = new OffscreenCanvas(256, 256).getContext('2d'); g.drawImage(img, 0, 0);
    for (let px = 0; px < 4; px++) for (let py = 0; py < 4; py++) {
      const p = g.getImageData(px * 64, py * 64, 64, 64).data, v = (i, j) => p[(j * 64 + i) * 4], h = Array(8).fill(0); let sum = 0;
      for (let i = 1; i < 63; i++) for (let j = 1; j < 63; j++) {
        const dx = v(i + 1, j) - v(i - 1, j), dy = v(i, j + 1) - v(i, j - 1), m = Math.hypot(dx, dy);
        h[Math.floor((Math.atan2(dy, dx) + Math.PI) / Math.PI * 8) % 8] += m; sum += m;
      }
      if (!sum) continue;
      const top = h.indexOf(Math.max(...h)), f = h.map((_, i) => h[(i + top) % 8] / sum);
      const box = L.latLngBounds(map.unproject([(x + px / 4) * 256, (y + py / 4) * 256], z), map.unproject([(x + (px + 1) / 4) * 256, (y + (py + 1) / 4) * 256], z));
      out.push({ box, f: [1, ...f, sum / 1e6] });
    }
  }
  return out;
}
const human = L.layerGroup().addTo(map);
async function findActivity() {
  say('Scanning elevation…'); human.clearLayers();
  const list = await patches();
  if (!list) return say('Zoom in further to scan.');
  const at = s => list.find(p => p.box.contains(s.at))?.f;
  let pos = sites.filter(s => !/^(Natural|Other|Detect:)/.test(s.text)).map(at).filter(Boolean);
  let neg = sites.filter(s => s.text === 'Natural').map(at).filter(Boolean);
  const kept = JSON.parse(localStorage.getItem('train') || '{"p":[],"n":[]}');
  const merge = (a, b) => [...new Map([...a, ...b].map(f => [f.join(), f])).values()].slice(-500);
  pos = merge(kept.p, pos); neg = merge(kept.n, neg); localStorage.setItem('train', JSON.stringify({ p: pos, n: neg }));
  let score = f => f[1] + f[3], how = 'Straight-line finder (untrained)';
  if (pos.length >= 8 && neg.length >= 8) {
    const w = Array(10).fill(0), p = f => 1 / (1 + Math.exp(-f.reduce((s, v, i) => s + v * w[i], 0)));
    for (let n = 0; n < 800; n++) for (const [f, y] of [...pos.map(f => [f, 1]), ...neg.map(f => [f, 0])]) { const e = y - p(f); f.forEach((v, i) => w[i] += .3 * e * v); }
    score = p; how = 'Trained on your saved marks';
  }
  list.map(c => ({ ...c, s: score(c.f) })).sort((m, n) => n.s - m.s).slice(0, Math.ceil(list.length / 20))
    .forEach(c => L.rectangle(c.box, { color: '#ff7b6b', weight: 2, fill: false }).addTo(human));
  say(`${how}. Red boxes are places to check, not proof.`);
}
add3('More downloads', button('USGS gold samples', samples), button('State claims', stateClaims));
add3('Phone', button('Send Trip Packs', sendPack));
add3('Human activity', button('Find activity', findActivity), button('Clear', () => human.clearLayers()));
$('#links').previousElementSibling.before(box3);
(async () => { const g = await get('state'); if (g) drawState(g); })();
