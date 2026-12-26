const { app, BrowserWindow, protocol, net, ipcMain, shell } = require('electron');
const fs = require('fs'), path = require('path');
const { dialog } = require('electron');
const { GIFEncoder, quantize, applyPalette } = require('gifenc');
const LAYERS = { topo: 'USGSTopo', imagery: 'USGSImageryOnly', hillshade: 'USGSShadedReliefOnly' };
protocol.registerSchemesAsPrivileged([{ scheme: 'tiles', privileges: { standard: true, secure: true } }]);
const file = k => path.join(app.getPath('userData'), 'tiles', k.replace(/\//g, '_'));
const remote = k => {
  const [l, z, y, x] = k.split('/');
  if (l === 'lidar') {
    const m = 20037508.342789244, size = 2 * m / 2 ** z, west = -m + x * size, north = m - y * size;
    return `https://elevation.nationalmap.gov/arcgis/services/3DEPElevation/ImageServer/WMSServer?service=WMS&version=1.1.1&request=GetMap&layers=3DEPElevation:Hillshade%20Gray&styles=&format=image/png&srs=EPSG:3857&width=256&height=256&bbox=${west},${north - size},${west + size},${north}`;
  }
  return `https://basemap.nationalmap.gov/arcgis/rest/services/${LAYERS[l]}/MapServer/tile/${z}/${y}/${x}`;
};
const valid = k => /^(topo|imagery|hillshade|lidar)\/\d+\/\d+\/\d+$/.test(k);

const logFile = () => path.join(app.getPath('userData'), 'errors.log');
const log = m => { try { fs.appendFileSync(logFile(), `${new Date().toISOString()} ${m}\n`); } catch {} };
process.on('uncaughtException', e => log(e.stack));
app.on('render-process-gone', (_e, _w, d) => log('Window crashed: ' + d.reason));
let isOnline = true;
const realFetch = (...a) => isOnline ? net.fetch(...a) : Promise.reject(new Error('Online features are off'));

app.whenReady().then(() => {
  ipcMain.handle('log', (_e, m) => log(m));
  ipcMain.handle('errors', () => fs.existsSync(logFile()) ? fs.readFileSync(logFile(), 'utf8').slice(-5000) : 'No errors logged.');
  ipcMain.handle('online', (_e, on) => { isOnline = !!on; });
  ipcMain.handle('autosave', (_e, json) => fs.writeFileSync(path.join(app.getPath('userData'), `auto-backup-${new Date().getDay()}.json`), json));
  ipcMain.handle('status', async () => {
    const d = fs.statfsSync(app.getPath('userData'));
    const out = [`MLabW ${app.getVersion()}`, `Free space: ${(d.bavail * d.bsize / 1e9).toFixed(1)} GB`, `Data folder: ${app.getPath('userData')}`];
    for (const host of ['basemap.nationalmap.gov', 'elevation.nationalmap.gov', 'mrdata.usgs.gov', 'gis.blm.gov', 'arcgis.dnr.alaska.gov']) {
      try { await realFetch('https://' + host, { method: 'HEAD', signal: AbortSignal.timeout(8000) }); out.push(host + ': answering'); }
      catch (e) { out.push(host + ': ' + e.message); }
    }
    return out.join('\n');
  });
  fs.mkdirSync(path.join(app.getPath('userData'), 'tiles'), { recursive: true });
  // Saved tiles are served from disk; anything else comes from USGS when online
  protocol.handle('tiles', async req => {
    const k = new URL(req.url).pathname.slice(1);
    if (!valid(k)) return new Response('', { status: 400 });
    if (fs.existsSync(file(k))) return new Response(fs.readFileSync(file(k)));
    try { return await realFetch(remote(k)); } catch { return new Response('', { status: 404 }); }
  });
  ipcMain.handle('save', async (_e, keys) => {
    let failed = 0;
    for (const k of keys.filter(valid)) {
      if (fs.existsSync(file(k))) continue;
      try {
        const res = await realFetch(remote(k));
        if (!res.ok) throw new Error();
        fs.writeFileSync(file(k), Buffer.from(await res.arrayBuffer()));
      } catch { failed++; }
    }
    return failed;
  });
  ipcMain.handle('remove', (_e, keys) => keys.filter(valid).forEach(k => fs.rmSync(file(k), { force: true })));
  ipcMain.handle('gif', async (_e, frames, w, h) => {
    const out = await dialog.showSaveDialog({ defaultPath: 'then-and-now.gif' });
    if (out.canceled) return false;
    const g = GIFEncoder();
    for (const f of frames) { const palette = quantize(f, 256); g.writeFrame(applyPalette(f, palette), w, h, { palette, delay: 900 }); }
    g.finish(); fs.writeFileSync(out.filePath, g.bytes()); return true;
  });
  ipcMain.handle('fetch', async (_e, u) => {
    if (!/^https:\/\/(gis\.blm\.gov|mrdata\.usgs\.gov|arcgis\.dnr\.alaska\.gov)\//.test(u)) throw new Error('blocked');
    const res = await realFetch(u); if (!res.ok) { log(`${res.status} ${u}`); throw new Error(res.status); } return res.text();
  });
  ipcMain.handle('locate', () => new Promise(done => {
    const ps = 'Add-Type -AssemblyName System.Device; $w = New-Object System.Device.Location.GeoCoordinateWatcher(1); $null = $w.TryStart($false, [TimeSpan]::FromSeconds(8)); $i = 0; while ($w.Position.Location.IsUnknown -and $i -lt 40) { Start-Sleep -Milliseconds 200; $i++ }; $l = $w.Position.Location; if (-not $l.IsUnknown) { @{lat=$l.Latitude; lon=$l.Longitude; acc=$l.HorizontalAccuracy} | ConvertTo-Json -Compress }';
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 20000, windowsHide: true }, (err, out) => {
      try { done(JSON.parse(out)); } catch { if (err) log('Location: ' + err.message); done(null); }
    });
  }));
  let server, code, offered = [];
  const tileData = k => valid(k) && fs.existsSync(file(k)) ? fs.readFileSync(file(k)) : null;
  ipcMain.handle('offer', (_e, list) => { offered = list; });
  ipcMain.handle('tile', async (_e, k) => {
    if (!valid(k)) return null;
    return tileData(k) || Buffer.from(await (await realFetch(remote(k))).arrayBuffer());
  });
  ipcMain.handle('export', async (_e, p) => {
    const out = await dialog.showSaveDialog({ defaultPath: p.name.replace(/[^\w -]/g, '_') + '.mlabpack' });
    if (out.canceled) return false;
    const tiles = {};
    for (const k of p.keys) { const t = tileData(k); if (t) tiles[k] = t.toString('base64'); }
    fs.writeFileSync(out.filePath, JSON.stringify({ name: p.name, nw: p.nw, se: p.se, tiles })); return true;
  });
  ipcMain.handle('sync', () => {
    if (!server) {
      code = String(require('crypto').randomInt(100000, 1000000));
      let wrong = 0;
      server = require('http').createServer((req, res) => {
        const end = s => { res.statusCode = s; res.end(); };
        if (wrong > 9) return end(404);
        if (req.headers['x-code'] !== code) { wrong++; return end(403); }
        if (req.method === 'GET' && req.url === '/packs') return res.end(JSON.stringify(offered));
        if (req.method === 'GET' && req.url.startsWith('/tile/')) { const t = tileData(req.url.slice(6)); return t ? res.end(t) : end(404); }
        if (req.method !== 'POST' || req.url !== '/digs') return end(404);
        let body = '';
        req.on('data', c => { body += c; if (body.length > 5e6) req.destroy(); });
        req.on('end', () => {
          try {
            const list = JSON.parse(body).filter(g => Array.isArray(g.at) && g.at.every(Number.isFinite) && typeof g.what === 'string');
            win.webContents.send('digs', list); end(200);
          } catch { end(400); }
        });
      }).listen(8765);
    }
    const ip = Object.values(require('os').networkInterfaces()).flat().find(n => n.family === 'IPv4' && !n.internal);
    return { address: `${ip ? ip.address : 'no network'}:8765`, code };
  });
  const win = new BrowserWindow({ width: 1280, height: 800, backgroundColor: '#47331D', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
