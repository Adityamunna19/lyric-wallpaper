// Lyric Wallpaper - macOS first. One desktop-level window per chosen display.
const { app, BrowserWindow, Tray, Menu, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let mode = 'secondary'; // 'secondary' | 'all' | 'primary'
const wins = new Map(); // display id -> BrowserWindow
let tray;
let currentTrack = null, lastTick = null, trackKey = '';
let trackChangedAt = 0, staleUntil = 0, hadTrack = false;

function loadMode() {
  try { mode = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')).mode || mode; } catch (e) {}
}
function saveMode() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify({ mode })); } catch (e) {}
}

function targetDisplays() {
  const all = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  if (mode === 'all') return all;
  if (mode === 'primary') return [primary];
  const secondary = all.filter(d => d.id !== primary.id);
  return secondary.length ? secondary : [primary]; // laptop only: fall back to the main screen
}

function createWallpaper(d) {
  const w = new BrowserWindow({
    x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
    type: 'desktop',            // macOS: sits at desktop level, behind windows and icons
    frame: false, hasShadow: false, focusable: false, show: false,
    backgroundColor: '#05030a',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  w.setIgnoreMouseEvents(true);
  w.setVisibleOnAllWorkspaces(true);
  w.loadFile(path.join(__dirname, 'renderer', 'index.html'), { search: 'wallpaper=1' + (process.env.LW_DEBUG ? '&debug=1' : '') });
  w.once('ready-to-show', () => w.show());
  w.webContents.on('did-finish-load', () => {
    if (currentTrack) w.webContents.send('np:track', currentTrack);
    if (lastTick) w.webContents.send('np:tick', lastTick);
  });
  w.on('closed', () => wins.delete(d.id));
  wins.set(d.id, w);
}

function sync() {
  const targets = targetDisplays();
  const ids = new Set(targets.map(d => d.id));
  for (const [id, w] of wins) if (!ids.has(id)) { w.destroy(); wins.delete(id); }
  for (const d of targets) {
    const w = wins.get(d.id);
    if (w) w.setBounds(d.bounds); else createWallpaper(d);
  }
}


// ---- Now playing: the browser extension POSTs here; we add art + lyrics ----
function broadcast(ch, payload) {
  for (const w of wins.values()) if (!w.isDestroyed()) w.webContents.send(ch, payload);
}

async function loadArt(url) {
  if (!url) return null;
  try {
    if (url.includes('googleusercontent')) url = url.replace(/=w\d+-h\d+.*$/, '=w544-h544-l90-rj');
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return 'data:' + (r.headers.get('content-type') || 'image/jpeg') + ';base64,' + buf.toString('base64');
  } catch (e) { return null; }
}

function parseLrc(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (m && m[3].trim()) out.push({ t: Number(m[1]) * 60 + Number(m[2]), x: m[3].trim() });
  }
  return out;
}

async function loadLyrics(tr) {
  const headers = { 'User-Agent': 'lyric-wallpaper/0.1 (personal project)' };
  try {
    const q = new URLSearchParams({ track_name: tr.title, artist_name: tr.artist });
    if (tr.album) q.set('album_name', tr.album);
    if (tr.duration) q.set('duration', String(Math.round(tr.duration)));
    let r = await fetch('https://lrclib.net/api/get?' + q, { headers });
    let j = r.ok ? await r.json() : null;
    if (!j || !j.syncedLyrics) {
      r = await fetch('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: tr.title, artist_name: tr.artist }), { headers });
      const list = r.ok ? await r.json() : [];
      j = list.find(x => x.syncedLyrics) || null;
    }
    return j && j.syncedLyrics ? parseLrc(j.syncedLyrics) : [];
  } catch (e) { return []; }
}

function onNowPlaying(s) {
  if (!s || typeof s.title !== 'string') return;
  const key = s.title + '|' + s.artist;
  const isNew = key !== trackKey;
  if (isNew) { trackChangedAt = Date.now(); staleUntil = hadTrack ? trackChangedAt + 3000 : 0; }
  // Right after a song change (autoplay), the player can still report the previous
  // song's position and length for a moment. Ignore those and count from zero instead.
  const stale = Date.now() < staleUntil && Number(s.position) > 10;
  if (!stale && Number(s.position) <= 10) staleUntil = 0; // real data has arrived
  lastTick = {
    position: stale ? (Date.now() - trackChangedAt) / 1000 : Number(s.position) || 0,
    playing: stale ? true : !!s.playing,
    duration: stale ? 0 : (isFinite(s.duration) ? Number(s.duration) : 0)
  };
  if (isNew) {
    trackKey = key;
    hadTrack = true;
    const tr = { title: s.title, artist: String(s.artist || ''), album: String(s.album || ''),
      duration: lastTick.duration, art: null, lyrics: null };
    currentTrack = tr;
    broadcast('np:track', tr);
    loadArt(s.artwork).then(a => { if (currentTrack === tr && a) { tr.art = a; broadcast('np:track', tr); } });
    // Wait a moment so the lyrics lookup uses the new song's real length.
    setTimeout(() => {
      if (currentTrack !== tr) return;
      if (lastTick && lastTick.duration > 0) tr.duration = lastTick.duration;
      loadLyrics(tr).then(l => { if (currentTrack === tr) { tr.lyrics = l; broadcast('np:track', tr); } });
    }, 1500);
  }
  broadcast('np:tick', lastTick);
}

function startServer() {
  http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/np') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 20000) req.destroy(); });
      req.on('end', () => { try { onNowPlaying(JSON.parse(body)); } catch (e) {} res.writeHead(204); res.end(); });
    } else { res.writeHead(404); res.end(); }
  }).listen(8765, '127.0.0.1');
}

function buildMenu() {
  const item = (label, m) => ({ label, type: 'radio', checked: mode === m,
    click: () => { mode = m; saveMode(); sync(); } });
  tray.setContextMenu(Menu.buildFromTemplate([
    item('Secondary monitor only', 'secondary'),
    item('All screens', 'all'),
    item('Main screen only', 'primary'),
    { type: 'separator' },
    { label: 'Quit', role: 'quit' }
  ]));
}

app.whenReady().then(() => {
  if (app.dock) app.dock.hide();
  loadMode();
  tray = new Tray(nativeImage.createEmpty());
  tray.setTitle('♪');
  buildMenu();
  sync();
  startServer();
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed'])
    screen.on(ev, sync);
});
app.on('window-all-closed', e => e.preventDefault());