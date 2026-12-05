// Windows support: reads Windows' media controls (any app that shows in the volume flyout:
// Spotify, Apple Music, browsers, VLC, ...) and puts wallpaper windows behind the desktop icons.
// Uses the PowerShell built into Windows, so nothing extra has to be installed.
const { spawn, execFile } = require('child_process');

const psArgs = script => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
  '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
const psQuote = v => "'" + String(v).replace(/'/g, "''") + "'";

// Shared WinRT setup: lets PowerShell wait on Windows' async media APIs.
const PRELUDE = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1' } | Select-Object -First 1
function Await($op, [Type]$type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(5000); $t.Result }
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$M = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$P = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = Await ($M::RequestAsync()) $M
`;

// Prints one JSON line per second: every media session with its song and position.
const WATCH = PRELUDE + String.raw`
while ($true) {
  $out = @()
  try {
    foreach ($s in $mgr.GetSessions()) {
      try {
        $props = Await ($s.TryGetMediaPropertiesAsync()) $P
        $tl = $s.GetTimelineProperties()
        $playing = $s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'
        $pos = $tl.Position.TotalSeconds
        $dur = ($tl.EndTime - $tl.StartTime).TotalSeconds
        # Apps only report the position now and then; add the time since that report.
        if ($playing -and $tl.LastUpdatedTime.Year -gt 2000) { $pos += ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds }
        if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }
        $out += [pscustomobject]@{ app = $s.SourceAppUserModelId; title = $props.Title; artist = $props.Artist;
          album = $props.AlbumTitle; position = $pos; duration = $dur; playing = $playing }
      } catch {}
    }
  } catch {}
  try { [Console]::Out.WriteLine((ConvertTo-Json -Compress -InputObject @($out))); [Console]::Out.Flush() } catch {}
  Start-Sleep -Milliseconds 1000
}
`;

// Watchdog. When Explorer restarts, Windows destroys the wallpaper windows that live in its
// desktop layer, and Electron crashes. This small process waits for the app to end; if a new
// Explorer has started by then, it starts the app again. It is started through WMI so it is not
// ended together with the app, and the app stops it on a normal quit.
const WATCHDOG = (relaunch) => String.raw`
$appPid = ${relaunch.pid}
$exe = ${psQuote(relaunch.exe)}
$appArgs = (@(${relaunch.args.map(psQuote).join(', ')}) | ForEach-Object { '"' + $_ + '"' }) -join ' '
function Note($m) { try { Add-Content -Path (Join-Path $env:TEMP 'lyric-wallpaper-helper.log') -Value ((Get-Date -Format s) + ' ' + $m) } catch {} }
function Shells { @(Get-Process explorer -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) }
$shells = Shells
Note "watchdog started, app $appPid, explorer $($shells -join ',')"
while (Get-Process -Id $appPid -ErrorAction SilentlyContinue) {
  $now = Shells
  if ($now.Count) { $shells = $now }
  Start-Sleep -Seconds 1
}
Note 'app ended, waiting to see if Explorer restarted'
for ($i = 0; $i -lt 60; $i++) {
  $new = @(Shells | Where-Object { $shells -notcontains $_ })
  if ($new.Count) {
    Note "Explorer restarted ($($new -join ',')), starting the app again"
    Start-Sleep -Seconds 3; Start-Process -FilePath $exe -ArgumentList $appArgs; break }
  Start-Sleep -Seconds 1
}
Note 'watchdog done'
`;

const CONTROL = (app, cmd) => PRELUDE + String.raw`
$app = ${psQuote(app || '')}
$s = $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -eq $app } | Select-Object -First 1
if (-not $s) { $s = $mgr.GetCurrentSession() }
if ($s) { $null = Await ($s.${{ playpause: 'TryTogglePlayPauseAsync', next: 'TrySkipNextAsync', prev: 'TrySkipPreviousAsync' }[cmd]}()) ([bool]) }
`;

// Re-parents a window into the desktop's WorkerW, which sits behind the desktop icons.
const ATTACH = (hwnd, r) => String.raw`
$ProgressPreference = 'SilentlyContinue'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class LwDesk {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr FindWindow(string c, string n);
  [DllImport("user32.dll")] static extern IntPtr FindWindowEx(IntPtr p, IntPtr after, string c, string n);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr child, IntPtr parent);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  public static string Attach(long hwnd, int x, int y, int w, int h) {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}   // work in real pixels
    IntPtr progman = FindWindow("Progman", null), r;
    SendMessageTimeout(progman, 0x052C, new IntPtr(0xD), new IntPtr(1), 0, 1000, out r);
    SendMessageTimeout(progman, 0x052C, IntPtr.Zero, IntPtr.Zero, 0, 1000, out r);
    IntPtr worker = IntPtr.Zero;
    EnumWindows((top, l) => {
      if (FindWindowEx(top, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
        worker = FindWindowEx(IntPtr.Zero, top, "WorkerW", null);
      return true;
    }, IntPtr.Zero);
    string how = "workerw";
    if (worker == IntPtr.Zero) { worker = FindWindowEx(progman, IntPtr.Zero, "WorkerW", null); how = "progman-workerw"; } // Windows 11 24H2+
    if (worker == IntPtr.Zero) return "failed: no WorkerW";
    IntPtr me = new IntPtr(hwnd);
    if (SetParent(me, worker) == IntPtr.Zero) return "failed: SetParent";
    int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77);  // virtual screen origin
    SetWindowPos(me, IntPtr.Zero, x - vx, y - vy, w, h, 0x0010 | 0x0040);  // no activate, show
    return "attached (" + how + ")";
  }
}
'@
[LwDesk]::Attach(${hwnd}, ${r.x}, ${r.y}, ${r.width}, ${r.height})
`;

// Which source an app counts as, matching the Mac menu's choices.
const kindOf = app => /spotify/i.test(app) ? 'spotify' : /applemusic|itunes/i.test(app) ? 'music' : 'system';
const lastApp = {}; // kind -> app id, for play / pause / skip

function watchMedia(onUpdate) {
  let buf = '', p, stopped = false;
  const start = () => {
    p = spawn('powershell.exe', psArgs(WATCH), { windowsHide: true });
    let first = true;
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let list;
        try { list = JSON.parse(line); } catch (e) { continue; }
        if (!Array.isArray(list)) list = [list];
        if (first) { first = false; console.log('[win] media helper running, sessions:', list.length); }
        const best = {};
        for (const s of list) {
          if (!s || !s.title) continue;
          const k = kindOf(s.app || '');
          if (!best[k] || (s.playing && !best[k].playing)) best[k] = s;
        }
        for (const [k, s] of Object.entries(best)) { lastApp[k] = s.app; onUpdate(k, s); }
      }
    });
    p.stderr.on('data', d => console.error('[win] media helper:', String(d).trim()));
    p.on('exit', code => {
      if (stopped) return;
      console.error('[win] media helper exited (' + code + '), restarting');
      setTimeout(start, 5000);
    });
  };
  start();
  return () => { stopped = true; if (p) p.kill(); };
}

// relaunch: { pid, exe, args } - how to start the app again. Returns a function that stops it.
function startWatchdog(relaunch) {
  const cmd = 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ' +
    Buffer.from(WATCHDOG(relaunch), 'utf16le').toString('base64');
  const launcher = String.raw`
$si = New-CimInstance -ClassName Win32_ProcessStartup -Property @{ ShowWindow = [uint16]0 } -ClientOnly
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psQuote(cmd)}; ProcessStartupInformation = $si }
[Console]::Out.Write($r.ProcessId)
`;
  let pid = 0;
  execFile('powershell.exe', psArgs(launcher), { windowsHide: true, timeout: 30000 }, (err, out) => {
    pid = parseInt(out, 10) || 0;
    console.log('[win] watchdog:', pid ? 'running' : 'failed to start ' + (err ? err.message : ''));
  });
  return () => { if (pid) try { process.kill(pid); } catch (e) {} };
}

function control(kind, cmd) {
  execFile('powershell.exe', psArgs(CONTROL(lastApp[kind], cmd)), { windowsHide: true, timeout: 15000 },
    err => { if (err) console.error('[win] control failed:', err.message); });
}

// rect: the window's area in physical pixels (screen.dipToScreenRect).
function attachToDesktop(win, rect) {
  const h = win.getNativeWindowHandle();
  const hwnd = h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0));
  const r = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
  execFile('powershell.exe', psArgs(ATTACH(hwnd.toString(), r)), { windowsHide: true, timeout: 30000 },
    (err, out) => console.log('[win] desktop:', err ? 'failed: ' + err.message : String(out).trim()));
}

module.exports = { watchMedia, startWatchdog, control, attachToDesktop };
