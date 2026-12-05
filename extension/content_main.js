// Runs inside the page: reads the song info the site publishes to the OS media controls,
// and carries out play / pause / next / previous when the app asks.
const TAB = Math.random().toString(36).slice(2);
const media = () => {
  const all = [...document.querySelectorAll('video,audio')];
  return all.find(m => !m.paused && m.duration > 0) || all.find(m => m.duration > 0) || all[0];
};
setInterval(() => {
  const m = navigator.mediaSession && navigator.mediaSession.metadata;
  const v = media();
  if (!m || !v || !m.title) return;
  const art = (m.artwork || []).slice().sort((a, b) => parseInt(b.sizes) - parseInt(a.sizes))[0];
  window.postMessage({ lw: 1, s: {
    tab: TAB, title: m.title, artist: m.artist, album: m.album,
    artwork: art && art.src,
    position: v.currentTime, duration: isFinite(v.duration) ? v.duration : 0,
    playing: !v.paused
  } }, '*');
}, 500);

const BTN = {
  next: ['.next-button', '[data-testid="control-button-skip-forward"]', '.skipControl__next', 'button[aria-label*="Next" i]'],
  prev: ['.previous-button', '[data-testid="control-button-skip-back"]', '.skipControl__previous', 'button[aria-label*="Previous" i]']
};
const press = list => { for (const q of list) { const b = document.querySelector(q); if (b) { b.click(); return true; } } return false; };
window.addEventListener('message', e => {
  if (e.source !== window || !e.data || !e.data.lwcmd) return;
  const c = e.data.lwcmd, v = media();
  if (c === 'playpause') { if (v) (v.paused ? v.play() : v.pause()); }
  else if (BTN[c]) press(BTN[c]);
});
