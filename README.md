# Lyric Wallpaper

A live desktop wallpaper for macOS that shows the song playing in YouTube Music,
with its album colors and time-synced lyrics, on your secondary monitor, your
laptop screen, or both.

On Android? See [Lyric Wallpaper for Android](https://github.com/Adityamunna19/lyric-wallpaper-android),
a live wallpaper and full-screen lyrics view that works with any music app.

<img width="1900" height="1034" alt="image" src="https://github.com/user-attachments/assets/af8631ea-64e1-4828-8c7c-644d81b82f94" />


## Features

- True wallpaper: sits behind your windows and desktop icons, one window per monitor
- Choose where it shows: secondary monitor only, all screens, or main screen only
- Neon glow frame and blurred background, with colors taken from the album art
- Lyrics shown two ways at once: a word network where the current word lights up,
  and chat-bubble lines under the notch
- Synced lyrics from [LRCLIB](https://lrclib.net), looked up automatically for each song
- Follows play, pause, seek and skip in YouTube Music

## Requirements

- macOS
- [Node.js](https://nodejs.org) (LTS)
- A Chromium browser (Chrome, Arc, Brave or Edge) to play YouTube Music

## Install and run

```bash
git clone https://github.com/Adityamunna19/lyric-wallpaper.git
cd lyric-wallpaper
npm install
npm start
```

A ♪ icon appears in the menu bar. Until music plays, the wallpaper shows a demo song.
Use the ♪ menu to choose which screens show it, and to quit.

## Connect YouTube Music

1. Open `chrome://extensions` and turn on Developer mode.
2. Click **Load unpacked** and select the `extension` folder.
3. Open <https://music.youtube.com> and play a song (refresh the tab if it was already open).

## How it works

```
YouTube Music tab -> browser extension -> http://127.0.0.1:8765 -> Electron app
                                                                     |-> album art + LRCLIB lyrics
                                                                     '-> one desktop-level window per monitor
```

- `extension/` reads the track and playback position the page publishes to the OS
  media controls and posts it to the app. It only talks to your own computer.
- `main.js` receives it, fetches the album art and lyrics, and sends everything to
  each wallpaper window.
- `renderer/index.html` draws the wallpaper (plain HTML, CSS and canvas).

## Limitations

- Lyrics are timed line by line. The word-by-word highlight is estimated within each line.
- Not every song has synced lyrics on LRCLIB.
- Works with YouTube Music in a browser tab. The desktop app is not supported yet.
- macOS only for now.

## Roadmap

- [ ] Launch at login
- [ ] Lyrics timing offset setting
- [ ] Windows support
- [ ] More visual styles

## Credits and notes

- Lyrics are provided by LRCLIB and belong to their rights holders. This project does not
  store or redistribute lyrics.
- Not affiliated with or endorsed by YouTube or Google.
- Inspired by desktop music-wallpaper videos seen on Instagram.

## License

MIT, see [LICENSE](LICENSE).
