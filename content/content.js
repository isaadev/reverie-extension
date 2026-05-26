// reverie — content script
// Hooks into any <video> or <audio> element on the page and routes
// its output through Web Audio API nodes for speed, reverb, and pitch.

let audioCtx    = null;
let sourceNode  = null;
let dryGain     = null;
let wetGain     = null;
let convolver   = null;
let currentEl   = null;
let connected   = false;

const state = {
  enabled: false,
  speed:   0.85,
  reverb:  35,
};

// ── Reverb impulse response (generated, no file needed) ──────────────────────
function buildImpulse(duration = 2.8, decay = 2.2) {
  const rate = audioCtx.sampleRate;
  const len  = Math.floor(rate * duration);
  const buf  = audioCtx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return buf;
}

// ── Wire up audio graph ───────────────────────────────────────────────────────
function connect(el) {
  if (el === currentEl && connected) return;

  // Disconnect previous source cleanly
  if (sourceNode) { try { sourceNode.disconnect(); } catch (_) {} }

  currentEl = el;

  if (!audioCtx) audioCtx = new AudioContext();
  audioCtx.resume();

  sourceNode = audioCtx.createMediaElementSource(el);

  // Dry path (direct)
  dryGain   = audioCtx.createGain();
  // Wet path (reverb)
  wetGain   = audioCtx.createGain();
  convolver = audioCtx.createConvolver();
  convolver.buffer = buildImpulse();

  sourceNode.connect(dryGain);
  sourceNode.connect(convolver);
  convolver.connect(wetGain);
  dryGain.connect(audioCtx.destination);
  wetGain.connect(audioCtx.destination);

  connected = true;
  apply();
}

// ── Apply current state to nodes ─────────────────────────────────────────────
function apply() {
  if (!currentEl) return;

  const { enabled, speed, reverb } = state;

  // Speed — native playbackRate, no latency, browser preserves pitch by default
  currentEl.playbackRate = enabled ? speed : 1.0;

  if (!connected) return;

  const t   = audioCtx.currentTime;
  const wet = enabled ? reverb / 100 : 0;
  const dry = 1; // always pass dry signal so audio never cuts out

  wetGain.gain.setTargetAtTime(wet, t, 0.04);
  dryGain.gain.setTargetAtTime(dry, t, 0.04);
}

// ── Find media element, retrying via MutationObserver if not ready yet ───────
let _observer = null;

function findAndConnect() {
  const el = document.querySelector('video') || document.querySelector('audio');
  if (el) {
    if (_observer) { _observer.disconnect(); _observer = null; }
    connect(el);
    return;
  }
  // Not found yet — watch the DOM for a video element to appear.
  // This handles YouTube/SPA pages where the player loads after the script.
  if (_observer) return;
  _observer = new MutationObserver(() => {
    const el = document.querySelector('video') || document.querySelector('audio');
    if (el) {
      _observer.disconnect();
      _observer = null;
      connect(el);
    }
  });
  _observer.observe(document.documentElement, { childList: true, subtree: true });
  // Stop watching after 15 s on pages that genuinely have no video
  setTimeout(() => { if (_observer) { _observer.disconnect(); _observer = null; } }, 15000);
}

// ── Messages from popup ───────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === 'GET_STATE') {
    reply({ ...state, connected });
    return true;
  }
  if (msg.type === 'SET_STATE') {
    Object.assign(state, msg.payload);
    if (!connected) findAndConnect();
    else apply();
    chrome.storage.local.set({ reverieState: state });
    reply({ ok: true });
    return true;
  }
});

// ── YouTube SPA navigation fires this custom event ───────────────────────────
document.addEventListener('yt-navigate-finish', () => {
  connected  = false;
  sourceNode = null;
  currentEl  = null;
  findAndConnect();
});

// ── Initial load ─────────────────────────────────────────────────────────────
chrome.storage.local.get('reverieState', ({ reverieState }) => {
  if (reverieState) Object.assign(state, reverieState);
  findAndConnect();
});
