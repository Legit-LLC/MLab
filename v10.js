// Tone reader, gold odds and current position
const box10 = el('div'), add10 = (t, ...k) => box10.append(el('h3', { textContent: t }), ...k);
let cal = JSON.parse(localStorage.getItem('cal') || '[]'), hz = 0, tid = null, audio, timer;

// Strongest tone between 100 and 2000 Hz, refined between bins. Returns 0 when quiet.
function peakHz(db, binHz) {
  let k = -1;
  for (let i = Math.ceil(100 / binHz); i < 2000 / binHz; i++) if (k < 0 || db[i] > db[k]) k = i;
  if (db[k] < -60) return 0;
  const a = db[k - 1], b = db[k], c = db[k + 1], d = a - 2 * b + c;
  return (k + (d ? .5 * (a - c) / d : 0)) * binHz;
}
// Target ID from your own calibration points. No guessing outside them.
function tidFrom(f, points) {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < p.length; i++) if (f >= p[i - 1][0] && f <= p[i][0]) return Math.round(p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (f - p[i - 1][0]) / (p[i][0] - p[i - 1][0] || 1));
  return null;
}
// Odds from your own digs near this ID when there are enough; otherwise a stated rule of thumb
function goldOdds(id, site, log) {
  const near = log.filter(g => g.tid !== '' && g.what !== 'Not dug' && Math.abs(+g.tid - id) <= 4);
  if (near.length >= 10) return { n: Math.round(100 * (near.filter(g => g.what === 'Gold').length + 1) / (near.length + 2)), basis: `From ${near.length} of your digs near this ID.` };
  const tone = id <= 0 ? .1 : id >= 18 && id <= 72 ? 1 : id < 18 ? .7 : .3;
  return { n: Math.max(1, Math.round(tone * (4 + 26 * site))), basis: 'Rough rule of thumb, not measured. Your digs will replace it.' };
}

const readout = el('p', { textContent: 'Not listening.' }), oddsBox = el('div');
function showOdds(at) {
  if (tid === null || Number.isNaN(tid)) return say('Read a tone or type a Target ID first.');
  const f = feats(at || map.getCenter()), total = weights.samples + weights.mines + weights.markers || 1;
  const o = goldOdds(tid, (f[0] * weights.samples + f[1] * weights.mines + f[2] * weights.markers) / total, digs);
  const big = el('div', { textContent: o.n + '%' }); big.style.cssText = 'font-size:64px;font-weight:900;color:#FFD76A;text-align:center';
  const bars = ['Strong', 'Likely', 'Possible', 'Unlikely', 'Very unlikely'].map((name, i) => { const b = el('div', { textContent: name }); b.style.cssText = `margin:3px auto;width:${50 + i * 12}%;text-align:center;font-weight:700;color:#000;background:${o.n >= (4 - i) * 20 ? '#FFD76A' : '#A8936F'}`; return b; });
  oddsBox.replaceChildren(big, ...bars, el('p', { textContent: `Target ID ${tid}. ${o.basis}` }));
}
async function listen(file) {
  stop();
  try {
    audio = new AudioContext();
    const an = audio.createAnalyser(); an.fftSize = 16384; an.smoothingTimeConstant = 0;
    if (file) { const s = audio.createBufferSource(); s.buffer = await audio.decodeAudioData(await file.arrayBuffer()); s.connect(an); s.connect(audio.destination); s.onended = stop; s.start(); }
    else audio.createMediaStreamSource(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })).connect(an);
    const db = new Float32Array(an.frequencyBinCount);
    timer = setInterval(() => {
      an.getFloatFrequencyData(db);
      const f = peakHz(db, audio.sampleRate / an.fftSize); if (!f) return;
      hz = f; const id = tidFrom(f, cal); if (id !== null) { tid = id; typed.value = id; showOdds(); }
      readout.textContent = `${f.toFixed(1)} Hz. ${id === null ? 'Outside calibration.' : 'Target ID about ' + id}`;
    }, 200);
  } catch (e) { say('Could not open that audio.'); window.mlab.log('Audio: ' + e.message); }
}
function stop() { clearInterval(timer); if (audio) audio.close(); audio = null; }
const typed = el('input', { type: 'number', min: -19, max: 99, placeholder: 'Target ID' });
typed.onchange = () => { tid = typed.value === '' ? null : +typed.value; showOdds(); };
function calibrate() {
  if (!hz) return say('Play a tone first.');
  const f = hz;
  form(`Calibrate ${f.toFixed(1)} Hz`, [['Target ID shown on the detector', '']], ([v]) => {
    if (v === '' || Number.isNaN(+v)) return;
    cal = [...cal.filter(p => p[1] !== +v), [f, +v]]; localStorage.setItem('cal', JSON.stringify(cal)); say(`${cal.length} calibration points.`);
  });
}

const me = L.layerGroup().addTo(map);
let here = null;
function place(at, meters, how) {
  here = at; me.clearLayers();
  if (meters) L.circle(at, { radius: meters, color: '#87CEEB', fillOpacity: .1 }).addTo(me);
  L.circleMarker(at, { radius: 8, color: '#fff', weight: 3, fillColor: '#87CEEB', fillOpacity: 1 }).bindTooltip('You').addTo(me);
  map.setView(at, Math.max(map.getZoom(), 14));
  say(`${how}${meters ? `, within about ${Math.round(meters * 3.281)} ft` : ''}.`);
}
async function locate() {
  say('Asking Windows for your position…');
  const p = await window.mlab.locate();
  p ? place([p.lat, p.lon], p.acc, 'Windows location') : say('No position. Turn on Location in Windows, or use Set position.');
}
let follow = null;
add10('My position', button('Find me', locate), button('Set position', () => { say('Click where you are.'); map.once('click', e => place(e.latlng, 0, 'Set by you')); }),
  button('Follow', () => { if (follow) { clearInterval(follow); follow = null; return say('Following off.'); } locate(); follow = setInterval(locate, 15000); }));
const wav = el('input', { type: 'file', accept: 'audio/*' }); wav.onchange = () => wav.files[0] && listen(wav.files[0]);
add10('Tone reader', button('Listen live', () => listen()), button('Stop', stop), el('div', { textContent: 'Or open a recording:' }), wav, readout, button('Calibrate this tone', calibrate));
add10('Gold odds', typed, button('Odds here', () => showOdds(here)), oddsBox);
$('#links').previousElementSibling.before(box10);
