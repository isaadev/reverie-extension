// reverie — content script (isolated world bridge)
// injected/injected.js runs in the MAIN world via manifest (document_start).
// This script lives in the isolated world and relays messages between the
// popup (chrome.runtime) and the page audio engine (window.postMessage).

let _connected = false;

// ── Listen for events from injected.js ───────────────────────────────────────
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data.__rev) return;
  if (e.data.__rev === 'state') _connected = !!e.data.connected;
});

// ── Send command to injected.js ───────────────────────────────────────────────
function send(cmd, payload = {}) {
  window.postMessage({ __revcmd: true, cmd, payload }, '*');
}

// ── Messages from popup ───────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === 'GET_STATE') {
    const handler = (e) => {
      if (e.source !== window || e.data.__rev !== 'state' || !e.data.state) return;
      window.removeEventListener('message', handler);
      reply({ ...e.data.state, connected: e.data.connected });
    };
    window.addEventListener('message', handler);
    setTimeout(() => window.removeEventListener('message', handler), 500);
    send('GET_STATE');
    return true;
  }

  if (msg.type === 'SET_STATE') {
    send('SET_STATE', msg.payload);
    chrome.storage.local.set({ reverieState: msg.payload });
    reply({ ok: true });
    return true;
  }
});

// ── Restore persisted state on load ──────────────────────────────────────────
chrome.storage.local.get('reverieState', ({ reverieState }) => {
  if (reverieState) send('SET_STATE', reverieState);
});
