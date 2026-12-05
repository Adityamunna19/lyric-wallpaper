// Runs inside the page: reads the track info YouTube Music publishes to the OS media controls.
setInterval(() => {
  const m = navigator.mediaSession && navigator.mediaSession.metadata;
  const v = document.querySelector('video');
  if (!m || !v) return;
  const art = (m.artwork || []).slice().sort((a, b) => parseInt(b.sizes) - parseInt(a.sizes))[0];
  window.postMessage({ lw: 1, s: {
    title: m.title, artist: m.artist, album: m.album,
    artwork: art && art.src,
    position: v.currentTime, duration: isFinite(v.duration) ? v.duration : 0,
    playing: !v.paused
  } }, '*');
}, 500);
