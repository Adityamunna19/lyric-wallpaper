# Lyric Wallpaper

A live desktop wallpaper that shows the music you are playing and its lyrics.
Status: early prototype (macOS first). Shows the YouTube Music track you are
playing, with synced lyrics from LRCLIB. Shows a demo song until music plays.

## Run it (macOS)

```bash
npm install --save-dev electron
npm start
```

A ♪ icon appears in the menu bar. Pick which screens show the wallpaper:
secondary monitor only (default), all screens, or main screen only.
With only the laptop screen connected, it falls back to the main screen.

Quit from the ♪ menu.

## Connect YouTube Music
1. In Chrome, Arc, Brave or Edge, open `chrome://extensions` and turn on Developer mode.
2. Click "Load unpacked" and choose the `extension` folder.
3. Open https://music.youtube.com and play a song (with the app running).

The extension only talks to `127.0.0.1:8765` on your own computer.

## Roadmap
- [x] Visuals prototype (neon border, blurred art, constellation + bubble lyrics)
- [x] macOS desktop-level window, one per monitor
- [x] YouTube Music now-playing (browser extension)
- [x] Synced lyrics (LRCLIB, line-level)
- [ ] Windows support
