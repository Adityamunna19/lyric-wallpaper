// Talks to the wallpaper app, which listens on this computer only.
chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (m && m.state) {
    fetch('http://127.0.0.1:8765/np', { method: 'POST', body: JSON.stringify(m.state) }).catch(() => {});
    return false;
  }
  if (m && m.poll) {
    fetch('http://127.0.0.1:8765/cmd?tab=' + encodeURIComponent(m.poll))
      .then(r => r.json()).then(send).catch(() => send({}));
    return true; // keep the channel open for the async reply
  }
});
