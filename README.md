# Lyric Wallpaper

A live desktop wallpaper for macOS and Windows that shows the song you are playing, with
its album colors and time-synced lyrics, on your secondary monitor, your laptop screen, or
both. Works with the Apple Music and Spotify apps, and with YouTube Music and other web
players in your browser. On Windows it works with any app that shows in Windows' media controls.

On Android? See [Lyric Wallpaper for Android](https://github.com/Adityamunna19/lyric-wallpaper-android),
a live wallpaper and full-screen lyrics view that works with any music app.

<img width="1900" height="1034" alt="image" src="https://github.com/user-attachments/assets/af8631ea-64e1-4828-8c7c-644d81b82f94" />


## Features

- True wallpaper: sits behind your windows and desktop icons, one window per monitor
- Choose where it shows: secondary monitor only, all screens, or main screen only
- Music from the **Apple Music** and **Spotify** desktop apps, or from **YouTube Music**,
  Spotify Web, Apple Music Web, SoundCloud, Deezer and Tidal in a Chromium browser
- On Windows, also any other app in Windows' media controls (browsers, VLC, Media Player, ...)
- **Auto** source: follows whatever is playing right now, or pin one source
- Synced lyrics from [LRCLIB](https://lrclib.net), looked up automatically for each song
- Follows play, pause, seek and skip
- **Settings window** with a live preview, now-playing card and play / pause / next / previous buttons
- **Six themes**, plus your own custom look
- Launch at login, and a switch to hide the wallpaper without quitting

## Themes

| Theme | Look |
| --- | --- |
| Neon Frame | Glow border, word network and chat bubbles (default) |
| Amber Network | Warm constellation of words |
| Glass Bubbles | Chat-style lyric bubbles |
| Focus | One big line at a time |
| Aurora | Soft color wash, minimal |
| Mono | Black, white, typewriter |

Under **Customize** you can change any of them: lyric style (word network, chat bubbles,
both, or focus), album colors or your own two accent colors, font, background blur,
album art background, glowing frame, clock, and the now-playing notch.

## Requirements

- macOS, or Windows 10 / 11 (beta)
- [Node.js](https://nodejs.org) (LTS)
- One of: the Apple Music app, the Spotify app, or a Chromium browser (Chrome, Arc, Brave or Edge)
  for web players. On Windows, any app that shows in the media controls also works.

## Install and run

```bash
git clone https://github.com/Adityamunna19/lyric-wallpaper.git
cd lyric-wallpaper
npm install
npm start
```

On Windows, Electron's program is not downloaded by `npm install`; if `npm start` says it
is missing, run `node node_modules/electron/install.js` once.

The settings window opens and a ♪ icon appears in the menu bar (on Windows, in the
taskbar's notification area). Until music plays, the
wallpaper shows a demo song. Close the settings window any time; the wallpaper keeps running.

The ♪ menu (also on right-click of the Dock icon on macOS) lets you:

- open settings
- choose which screens show the wallpaper
- pick the music source: Auto, YouTube Music, Apple Music, Spotify, or on Windows Other apps
- show or hide the lyrics wallpaper
- open a music app
- turn launch at login on or off, and quit

## Connect your music

**Apple Music or Spotify app:** just play a song. The first time, macOS asks whether
Lyric Wallpaper may control Music or Spotify. Click **OK**; that is how it reads the
current song. If you clicked Don't Allow, turn it back on in System Settings > Privacy &
Security > Automation.

**On Windows:** just play a song in Spotify, Apple Music, a browser or any player that shows
in the volume / media flyout. No permission is needed.

**YouTube Music and other web players** (optional on Windows, where the browser already
shows in the media controls):

1. Open `chrome://extensions` and turn on Developer mode.
2. Click **Load unpacked** and select the `extension` folder.
3. Open the player (for example <https://music.youtube.com>) and play a song. Refresh the tab
   if it was already open.

## How it works

```
Apple Music / Spotify app ---- AppleScript (macOS) -----------.
Any media app ---------------- Windows media controls --------+--> Electron app
Web player tab -> extension -> http://127.0.0.1:8765 ---------'      |-> album art + LRCLIB lyrics
                                                                      |-> one desktop-level window per monitor
                                                                      '-> settings window
```

- `extension/` reads the track and playback position the page publishes to the OS media
  controls, posts it to the app, and carries out play / pause / skip when the app asks.
  It only talks to your own computer.
- `main.js` polls the Music and Spotify apps on macOS, receives the browser updates, picks the
  active source, fetches album art and lyrics, and sends everything to each wallpaper window.
  It also runs the menu bar icon, the settings and launch at login.
- `win.js` is the Windows part: it reads Windows' media controls and places the wallpaper
  windows behind the desktop icons, using the PowerShell built into Windows. If Explorer
  restarts (which takes the wallpaper down with it), a small watchdog starts the app again;
  it notes what it did in `%TEMP%\lyric-wallpaper-helper.log`.
- `renderer/index.html` draws the wallpaper (plain HTML, CSS and canvas),
  `renderer/settings.html` is the settings window, and `renderer/themes.js` holds the themes.
- Settings are saved in `settings.json` in the app's data folder
  (`~/Library/Application Support/lyric-wallpaper` on macOS, `%APPDATA%\lyric-wallpaper` on Windows).
- Every push is built and smoke-tested on Windows by GitHub Actions
  (`.github/workflows/windows.yml`); the packaged Windows app can be downloaded from each run.

## Limitations

- Lyrics are timed line by line. The word-by-word highlight is estimated within each line.
- Not every song has synced lyrics on LRCLIB.
- The YouTube Music desktop app is not supported on macOS; use it in a browser tab.
- Windows support is new and has been tested on GitHub's Windows machines, not yet on a
  home PC. Please open an issue if something looks wrong.

## Roadmap

- [x] Launch at login
- [x] More visual styles
- [x] Apple Music and Spotify support
- [x] Windows support (beta)
- [ ] Lyrics timing offset setting

## Credits and notes

- Lyrics are provided by LRCLIB and belong to their rights holders. This project does not
  store or redistribute lyrics.
- Not affiliated with or endorsed by YouTube, Google, Apple or Spotify.
- Inspired by desktop music-wallpaper videos seen on Instagram.

## License

MIT, see [LICENSE](LICENSE).
