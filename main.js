// Lyric Wallpaper - macOS and Windows. One desktop-level window per chosen display.
const { app, BrowserWindow, Tray, Menu, screen, nativeImage, shell, ipcMain } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const IS_WIN = process.platform === 'win32';
const win = IS_WIN ? require('./win') : null;

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let mode = 'secondary'; // 'secondary' | 'all' | 'primary'
let sourcePref = 'auto'; // 'auto' | 'ytm' | 'music' | 'spotify' | 'system' (Windows: any other app)
let show = true;         // false hides the wallpaper but keeps music playing normally
let theme = 'neon', custom = null, settingsWin = null;
const wins = new Map(); // display id -> BrowserWindow
let tray, quitting = false;
let currentTrack = null, lastTick = null, trackKey = '';
let trackChangedAt = 0, staleUntil = 0, hadTrack = false;

function loadMode() {
  try {
    const j = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    mode = j.mode || mode; sourcePref = j.source || sourcePref; if (j.show === false) show = false;
    theme = j.theme || theme; custom = cleanCustom(j.custom);
  } catch (e) {}
}
function saveMode() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify({ mode, source: sourcePref, show, theme, custom })); } catch (e) {}
}

function targetDisplays() {
  if (!show) return [];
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
    frame: false, hasShadow: false, focusable: false, show: false, skipTaskbar: true,
    backgroundColor: '#05030a',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  w.setIgnoreMouseEvents(true);
  w.setVisibleOnAllWorkspaces(true);
  w.loadFile(path.join(__dirname, 'renderer', 'index.html'), { search: 'wallpaper=1' + (process.env.LW_DEBUG ? '&debug=1' : '') });
  w.once('ready-to-show', () => {
    w.show();
    if (IS_WIN) win.attachToDesktop(w, screen.dipToScreenRect(null, d.bounds)); // behind the desktop icons
  });
  w.webContents.on('did-finish-load', () => {
    w.webContents.send('cfg', { theme, custom });
    if (currentTrack) w.webContents.send('np:track', currentTrack);
    if (lastTick) w.webContents.send('np:tick', lastTick);
  });
  w.on('closed', () => {
    if (wins.get(d.id) === w) wins.delete(d.id);
    // Windows: if Explorer restarts, the desktop layer goes away and takes this window with it.
    if (IS_WIN && !quitting) setTimeout(sync, 3000);
  });
  wins.set(d.id, w);
}

function sync() {
  const targets = targetDisplays();
  const ids = new Set(targets.map(d => d.id));
  for (const [id, w] of wins) if (!ids.has(id)) { w.destroy(); wins.delete(id); }
  for (const d of targets) {
    const w = wins.get(d.id);
    if (!w) createWallpaper(d);
    else if (IS_WIN) win.attachToDesktop(w, screen.dipToScreenRect(null, d.bounds));
    else w.setBounds(d.bounds);
  }
}


// ---- Now playing: the browser extension POSTs here; we add art + lyrics ----
function broadcast(ch, payload) {
  for (const w of wins.values()) if (!w.isDestroyed()) w.webContents.send(ch, payload);
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send(ch, payload);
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

function cleanTitle(t) {
  return t
    .replace(/\s*[\(\[][^\)\]]*\b(feat|ft|with|remaster(ed)?|version|live|edit|mix|deluxe|bonus|explicit|radio)\b[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+-\s+.*\b(remaster(ed)?|version|live|edit|mix|from)\b.*$/i, '')
    .trim() || t;
}

// Finds synced lyrics for the SAME version of the song (matching length), so the
// lines line up with what is playing. No match is better than lyrics for another version.
async function loadLyrics(tr) {
  const headers = { 'User-Agent': 'lyric-wallpaper/0.1 (personal project)' };
  const getJson = async url => {
    try { const r = await fetch(url, { headers }); return r.ok ? await r.json() : null; } catch (e) { return null; }
  };
  const dur = Math.round(tr.duration || 0);
  const near = c => !dur || Math.abs((c.duration || 0) - dur) <= 6;
  const titles = [...new Set([tr.title, cleanTitle(tr.title)])];
  const found = [], seen = new Set();
  const collect = list => { for (const c of Array.isArray(list) ? list : [])
    if (c && c.syncedLyrics && !seen.has(c.id)) { seen.add(c.id); found.push(c); } };

  for (const title of titles) {
    const q = new URLSearchParams({ track_name: title, artist_name: tr.artist });
    if (tr.album) q.set('album_name', tr.album);
    if (dur) q.set('duration', String(dur));
    const j = await getJson('https://lrclib.net/api/get?' + q);
    if (j && j.syncedLyrics && near(j)) {
      console.log('[lyrics] exact match for', tr.title);
      return parseLrc(j.syncedLyrics);
    }
    collect(await getJson('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: title, artist_name: tr.artist })));
  }
  if (!found.some(near)) {
    collect(await getJson('https://lrclib.net/api/search?' + new URLSearchParams({ q: cleanTitle(tr.title) + ' ' + tr.artist })));
  }
  const pool = found.filter(near);
  if (dur) pool.sort((x, y) => Math.abs(x.duration - dur) - Math.abs(y.duration - dur));
  const best = pool[0];
  console.log('[lyrics]', tr.title, '->', best
    ? best.trackName + ' by ' + best.artistName + ' (' + best.duration + 's vs ' + dur + 's)'
    : 'no match within 6s of ' + dur + 's');
  return best ? parseLrc(best.syncedLyrics) : [];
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
    Promise.resolve(s.artwork || itunesArt(s)).then(loadArt).then(a => { if (currentTrack === tr && a) { tr.art = a; broadcast('np:track', tr); } });
    // Wait a moment so the lyrics lookup uses the new song's real length.
    setTimeout(() => {
      if (currentTrack !== tr) return;
      if (lastTick && lastTick.duration > 0) tr.duration = lastTick.duration;
      loadLyrics(tr).then(l => { if (currentTrack === tr) { tr.lyrics = l; broadcast('np:track', tr); } });
    }, 1500);
  }
  broadcast('np:tick', lastTick);
}

// ---- Sources: YouTube Music (browser extension), Apple Music app, Spotify app ----
// (on Windows the apps are read from Windows' media controls, see win.js)
const srcState = {}; // source -> { s, ts, since }

function pickActive() {
  if (sourcePref !== 'auto') return sourcePref;
  const now = Date.now();
  let best = null;
  for (const [k, v] of Object.entries(srcState)) {
    if (now - v.ts > 3000) continue; // ignore sources that went quiet
    const score = (v.s.playing ? 1e15 : 0) + v.since; // playing first, then most recently started
    if (!best || score > best.score) best = { k, score };
  }
  return best && best.k;
}

function update(source, s) {
  if (!s || typeof s.title !== 'string' || !s.title) return;
  const now = Date.now(), prev = srcState[source];
  const started = s.playing && (!prev || !prev.s.playing);
  srcState[source] = { s, ts: now, since: started ? now : (prev ? prev.since : now) };
  if (pickActive() === source) onNowPlaying(s);
}

async function itunesArt(s) {
  try {
    const r = await fetch('https://itunes.apple.com/search?' +
      new URLSearchParams({ term: s.title + ' ' + (s.artist || ''), entity: 'song', limit: '1' }));
    const j = await r.json();
    const u = j.results && j.results[0] && j.results[0].artworkUrl100;
    return u ? u.replace('100x100', '600x600') : null;
  } catch (e) { return null; }
}

function osa(script) {
  return new Promise(res => execFile('osascript', ['-e', script], { timeout: 30000 }, (err, out, errOut) =>
    res({ out: String(out || '').replace(/\r?\n$/, ''), err: err ? String(errOut || err.message) : null })));
}
const isRunning = name => new Promise(res => execFile('pgrep', ['-x', name], err => res(!err)));

function nativeScript(appId, durFactor, withArt) {
  return `tell application id "${appId}"
  if player state is stopped then return "stopped"
  set t to current track
  set n to ""
  set a to ""
  set b to ""
  set u to ""
  set d to 0
  try
    set n to name of t
  end try
  try
    set a to artist of t
  end try
  try
    set b to album of t
  end try
  try
    set d to round ((duration of t) * ${durFactor})
  end try
  ${withArt ? 'try\n    set u to artwork url of t\n  end try' : ''}
  return n & tab & a & tab & b & tab & (round ((player position) * 1000)) & tab & d & tab & (player state as string) & tab & u
end tell`;
}
const NATIVE = {
  music:   { proc: 'Music',   script: nativeScript('com.apple.Music', 1000, false) },
  spotify: { proc: 'Spotify', script: nativeScript('com.spotify.client', 1, true) }
};
const denied = {};

async function pollNative(kind) {
  if (denied[kind] || !(await isRunning(NATIVE[kind].proc))) return;
  const { out, err } = await osa(NATIVE[kind].script);
  if (err) {
    if (err.includes('-1743')) { denied[kind] = true; console.error('No permission to control ' + NATIVE[kind].proc + '. Allow it in System Settings > Privacy & Security > Automation.'); }
    return;
  }
  if (!out || out === 'stopped') return;
  const p = out.split('\t');
  if (!p[0]) return;
  update(kind, { title: p[0], artist: p[1] || '', album: p[2] || '',
    position: (parseInt(p[3], 10) || 0) / 1000, duration: (parseInt(p[4], 10) || 0) / 1000,
    playing: p[5] === 'playing', artwork: p[6] || null });
}

let polling = false;
function startPolling() {
  if (IS_WIN) {
    win.watchMedia(update, () => {
      for (const [id, w] of wins) {
        const d = screen.getAllDisplays().find(x => x.id === id);
        if (d && !w.isDestroyed()) win.attachToDesktop(w, screen.dipToScreenRect(null, d.bounds));
      }
      sync();
    });
    return;
  }
  setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      if (sourcePref === 'auto' || sourcePref === 'music') await pollNative('music');
      if (sourcePref === 'auto' || sourcePref === 'spotify') await pollNative('spotify');
    } finally { polling = false; }
  }, 1000);
}

function startServer() {
  http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch (e) { res.writeHead(400); return res.end(); }
    if (req.method === 'POST' && u.pathname === '/np') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 20000) req.destroy(); });
      req.on('end', () => {
        try {
          const o = JSON.parse(body);
          if (o && o.tab) tabs.set(String(o.tab), { playing: !!o.playing, ts: Date.now() });
          update('ytm', o);
        } catch (e) {}
        res.writeHead(204); res.end();
      });
    } else if (req.method === 'GET' && u.pathname === '/cmd') {
      // A browser tab asks "any command for me?". If a tab is playing, only that tab gets it.
      const id = u.searchParams.get('tab') || '';
      let out = {};
      if (pendingCmd && Date.now() - pendingCmd.ts < 4000) {
        const now = Date.now();
        const playingTabs = [...tabs.entries()].filter(([, v]) => v.playing && now - v.ts < 3000);
        if (!playingTabs.length || playingTabs.some(([k]) => k === id)) { out = { cmd: pendingCmd.c }; pendingCmd = null; }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    } else { res.writeHead(404); res.end(); }
  }).on('error', e => console.error('Server error:', e.message)).listen(8765, '127.0.0.1');
}

// ---- Launch at login (macOS LaunchAgent; works for `npm start` and packaged builds) ----
const agentPath = path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.lyricwallpaper.app.plist');
const xmlEsc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const loginArgs = () => (app.isPackaged ? [] : [app.getAppPath()]).concat('--hidden');
function loginEnabled() {
  if (IS_WIN) return app.getLoginItemSettings({ path: process.execPath, args: loginArgs() }).openAtLogin;
  return fs.existsSync(agentPath);
}
function setLogin(on) {
  if (IS_WIN) { app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: loginArgs() }); return; }
  if (!on) { try { fs.unlinkSync(agentPath); } catch (e) {} return; }
  const args = [process.execPath].concat(loginArgs());
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    '<plist version="1.0"><dict>\n' +
    '<key>Label</key><string>com.lyricwallpaper.app</string>\n' +
    '<key>ProgramArguments</key><array>' + args.map(a => '<string>' + xmlEsc(a) + '</string>').join('') + '</array>\n' +
    '<key>RunAtLoad</key><true/>\n' +
    '<key>LimitLoadToSessionType</key><string>Aqua</string>\n' +
    '</dict></plist>\n';
  fs.mkdirSync(path.dirname(agentPath), { recursive: true });
  fs.writeFileSync(agentPath, xml);
}

// ---- Settings window, themes, music controls ----
let pendingCmd = null;
const tabs = new Map(); // browser tab id -> { playing, ts }
const FONT_KEYS = ['sans', 'serif', 'mono', 'round'], MODES = ['mix', 'net', 'bubbles', 'focus'];

function cleanCustom(c) {
  if (!c || typeof c !== 'object') return null;
  const col = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) ? v : null;
  const out = {};
  if (MODES.includes(c.mode)) out.mode = c.mode;
  if (col(c.a)) out.a = c.a;
  if (col(c.b)) out.b = c.b;
  for (const k of ['adaptive', 'frame', 'clock', 'notch']) if (typeof c[k] === 'boolean') out[k] = c[k];
  if (FONT_KEYS.includes(c.font)) out.font = c.font;
  if (c.bg === 'art' || c.bg === 'dark') out.bg = c.bg;
  if (typeof c.blur === 'number' && isFinite(c.blur)) out.blur = Math.max(0, Math.min(120, c.blur));
  return out;
}

let saveT;
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(saveMode, 300); };

function status() {
  const now = Date.now(), o = {};
  for (const k of ['ytm', 'music', 'spotify', 'system']) {
    const v = srcState[k];
    o[k] = v && now - v.ts < 3000 ? { live: true, playing: !!v.s.playing, title: v.s.title, artist: v.s.artist } : { live: false };
  }
  o.active = pickActive() || null;
  return o;
}
function getState() {
  return { theme, custom, source: sourcePref, mode, show, login: loginEnabled(), track: currentTrack, tick: lastTick, status: status() };
}
function pushState() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('state', getState());
}

function applySet(p) {
  if (p.theme !== undefined) theme = String(p.theme);
  if (p.custom !== undefined) custom = cleanCustom(p.custom);
  if (['auto', 'ytm', 'music', 'spotify', 'system'].includes(p.source)) sourcePref = p.source;
  if (['secondary', 'all', 'primary'].includes(p.mode)) mode = p.mode;
  if (p.show !== undefined) show = !!p.show;
  if (p.login !== undefined) setLogin(!!p.login);
  saveSoon();
  if (p.mode !== undefined || p.show !== undefined) sync();
  if (p.theme !== undefined || p.custom !== undefined) {
    for (const w of wins.values()) if (!w.isDestroyed()) w.webContents.send('cfg', { theme, custom });
  }
  if (tray) buildMenu();
}

function control(cmd) {
  const src = pickActive() || (sourcePref !== 'auto' ? sourcePref : null);
  if (src === 'ytm') { pendingCmd = { c: cmd, ts: Date.now() }; return; }
  if (IS_WIN) { if (src) win.control(src, cmd); return; }
  if (src === 'music' || src === 'spotify') {
    const id = src === 'music' ? 'com.apple.Music' : 'com.spotify.client';
    const verb = { playpause: 'playpause', next: 'next track', prev: 'previous track' }[cmd];
    osa('tell application id "' + id + '" to ' + verb);
  }
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 900, height: 860, title: 'Lyric Wallpaper', backgroundColor: '#0d0b12',
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  if (IS_WIN) settingsWin.removeMenu();
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
}

function ipcSetup() {
  ipcMain.handle('get-state', () => getState());
  ipcMain.on('set', (_e, p) => applySet(p || {}));
  ipcMain.on('ctl', (_e, c) => { if (['playpause', 'next', 'prev'].includes(c)) control(c); });
}

function buildMenu() {
  const item = (label, m) => ({ label, type: 'radio', checked: mode === m,
    click: () => { mode = m; saveMode(); sync(); pushState(); } });
  const src = (label, v) => ({ label, type: 'radio', checked: sourcePref === v,
    click: () => { sourcePref = v; saveMode(); pushState(); } });
  const menu = Menu.buildFromTemplate([
    { label: 'Open settings…', click: openSettings },
    { type: 'separator' },
    item('Secondary monitor only', 'secondary'),
    item('All screens', 'all'),
    item('Main screen only', 'primary'),
    { type: 'separator' },
    { label: 'Music source', submenu: [
      src('Auto (whatever is playing)', 'auto'),
      src('YouTube Music (browser)', 'ytm'),
      src('Apple Music', 'music'),
      src('Spotify', 'spotify')
    ].concat(IS_WIN ? [src('Other apps (Windows media)', 'system')] : []) },
    { label: 'Show lyrics wallpaper', type: 'checkbox', checked: show,
      click: mi => { show = mi.checked; saveMode(); sync(); pushState(); } },
    { label: 'Open music app', submenu: (IS_WIN ? [
      { label: 'Spotify', click: () => shell.openExternal('spotify:') }
    ] : [
      { label: 'Apple Music', click: () => execFile('open', ['-a', 'Music']) },
      { label: 'Spotify', click: () => execFile('open', ['-a', 'Spotify']) }
    ]).concat({ label: 'YouTube Music', click: () => shell.openExternal('https://music.youtube.com') }) },
    { type: 'separator' },
    { label: 'Launch at login', type: 'checkbox', checked: loginEnabled(),
      click: mi => { setLogin(mi.checked); buildMenu(); } },
    { label: 'Quit', role: 'quit' }
  ]);
  tray.setContextMenu(menu);
  if (app.dock) app.dock.setMenu(menu); // backup: right-click the Dock icon
}

if (!app.requestSingleInstanceLock()) {
  console.log('Lyric Wallpaper is already running (another copy holds the lock). Quit it first, then start again.');
  app.quit();
} else app.whenReady().then(() => {
  loadMode();
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', IS_WIN ? 'trayWin.png' : 'trayTemplate.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  if (icon.isEmpty()) tray.setTitle('♪');
  tray.setToolTip('Lyric Wallpaper');
  buildMenu();
  sync();
  startServer();
  startPolling();
  ipcSetup();
  setInterval(() => { if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('status', status()); }, 1000);
  if (!process.argv.includes('--hidden')) openSettings();
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed'])
    screen.on(ev, sync);
});
app.on('window-all-closed', e => e.preventDefault());
app.on('before-quit', () => { quitting = true; });
app.on('activate', () => { if (app.isReady()) openSettings(); });
