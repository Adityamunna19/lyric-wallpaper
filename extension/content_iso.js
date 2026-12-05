// Relays song info to the extension, and fetches commands from the app.
let tab = '';
window.addEventListener('message', e => {
  if (e.source !== window || !e.data || !e.data.lw) return;
  tab = e.data.s.tab;
  try { chrome.runtime.sendMessage({ state: e.data.s }); } catch (err) {}
});
setInterval(() => {
  if (!tab) return;
  try {
    chrome.runtime.sendMessage({ poll: tab }, res => {
      void chrome.runtime.lastError;
      if (res && res.cmd) window.postMessage({ lwcmd: res.cmd }, '*');
    });
  } catch (err) {}
}, 700);
