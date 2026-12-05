// Forwards track info to the wallpaper app listening on this computer only.
chrome.runtime.onMessage.addListener(s => {
  fetch('http://127.0.0.1:8765/np', { method: 'POST', body: JSON.stringify(s) }).catch(() => {});
});
