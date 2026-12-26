// Downloads, offline elevation shading, starter land rules, phone sync receiver
const box2 = el('div'), add = (t, ...k) => box2.append(el('h3', { textContent: t }), ...k);
const bbox = () => map.getBounds().toBBoxString(); // west,south,east,north
async function claims() {
  say('Downloading BLM claims…');
  try {
    const u = 'https://gis.blm.gov/nlsdb/rest/services/HUB/BLM_Natl_MLRS_Mining_Claims_Not_Closed/FeatureServer/0/query?f=geojson&where=1%3D1&outFields=CSE_NAME&inSR=4326&outSR=4326&geometryType=esriGeometryEnvelope&geometry=' + bbox();
    const g = JSON.parse(await window.mlab.fetch(u)); if (!g.features) throw new Error();
    await put('lands', g); drawLand(g); say(`${g.features.length} federal claims${g.features.length >= 2000 ? ' (limit reached, zoom in)' : ''}. State claims are not included.`);
  } catch { say('Claim download failed.'); }
}
async function mines() {
  say('Downloading USGS mine records…');
  try {
    const base = 'https://mrdata.usgs.gov/services/ardf?service=WFS&version=1.0.0&request=';
    const xml = s => new DOMParser().parseFromString(s, 'text/xml');
    const type = xml(await window.mlab.fetch(base + 'GetCapabilities')).querySelector('FeatureType > Name').textContent;
    const doc = xml(await window.mlab.fetch(`${base}GetFeature&typeName=${type}&maxFeatures=2000&bbox=${bbox()}`));
    data.mines = [...doc.getElementsByTagName('gml:featureMember')].map(m => {
      const c = m.getElementsByTagName('gml:Point')[0]?.textContent.trim().split(/[ ,]+/).map(Number);
      const v = [...m.getElementsByTagName('*')].filter(n => !n.children.length && !n.tagName.startsWith('gml:')).map(n => n.textContent).join(', ').slice(0, 160);
      return c && { at: [c[1], c[0]], v };
    }).filter(Boolean);
    await put('mines', data.mines); paint(); say(`${data.mines.length} mine records.`);
  } catch { say('Mine download failed. Use Import mines instead.'); }
}
layers.lidar = L.tileLayer('tiles://t/lidar/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 18, attribution: 'USGS 3DEP' });
show('topo');
const RULES = [
  'Alaska State Parks: detecting allowed, subject to park rules and closures. Do not remove rocks, fossils or historical items. dnr.alaska.gov/parks/faq.htm (checked Dec 2026)',
  'National parks: metal detectors are prohibited. 36 CFR 2.1 (verify before relying)',
  'Private land: get the owner’s permission, in writing.'];
function rules() {
  const d = $('#d');
  d.replaceChildren(el('h3', { textContent: 'Starter land rules' }), ...RULES.map(t => el('p', { textContent: t })), button('Close', () => d.close()));
  d.showModal();
}
async function sync() {
  const info = await window.mlab.sync();
  say(`Sync is on. Address ${info.address}, code ${info.code}. Closes when MLabW closes.`);
}
window.mlab.onDigs(async list => { digs.push(...list); await put('digs', digs); redraw(); say(`${list.length} digs received.`); });
add('Downloads (this view)', button('BLM claims', claims), button('USGS mines', mines));
add('Offline elevation', button('Elevation map', () => show('lidar')));
add('Rules and sync', button('Starter rules', rules), button('Turn on phone sync', sync));
$('#links').previousElementSibling.before(box2);
