// Relays the page message to the extension background worker.
window.addEventListener('message', e => {
  if (e.source !== window || !e.data || !e.data.lw) return;
  try { chrome.runtime.sendMessage(e.data.s); } catch (err) {}
});
