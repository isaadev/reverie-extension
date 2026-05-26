// reverie — content script (thin bridge between popup and injected.js)
// All audio logic lives in injected/injected.js (page context) so the
// AudioContext + source node survive extension reloads without errors.

let _connected = false;
const pendingReplies = {};
let msgId = 0;

// ── Inject the page-context script once ──────────────────────────────────────
(function inject() {
  if (document.getElementById('__reverie_injected')) return;
  const s = document.createElement('script');
  s.id  = '__reverie_injected';
  s.src = chrome.runtime.getURL('injected/injected.js');
  (document.head || document.documentElement).appendChild(s);
})();

// ── Send command to injected.js ───────────────────────────────────────────────
function send(cmd, payload = {}) {
  window.postMessage({ __revcmd: true, cmd, payload, _id: ++msgId }, '*');
}

// ── Listen for events from injected.js ───────────────────────────────────────
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data.__rev) return;
  const { __rev: type, connected, state } = e.data;

  if (type === 'state' || type === 'ready') {
    _connected = !!connected;
  }
  if (type === 'conflict') {
    _connected = false;
    // Speed via playbackRate still works — only reverb is unavailable
  }
});

// ── Messages from popup ───────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === 'GET_STATE') {
    // Ask injected script for current state
    const id = ++msgId;
    window.postMessage({ __revcmd: true, cmd: 'GET_STATE', payload: {}, _id: id }, '*');

    const handler = (e) => {
      if (e.source !== window || e.data.__rev !== 'state' || !e.data.state) return;
      window.removeEventListener('message', handler);
      reply({ ...e.data.state, connected: e.data.connected });
    };
    window.addEventListener('message', handler);
    setTimeout(() => { window.removeEventListener('message', handler); }, 500);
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
