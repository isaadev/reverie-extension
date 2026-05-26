// reverie — content script

let audioCtx   = null;
let sourceNode = null;
let dryGain    = null;
let wetGain    = null;
let convolver  = null;
let currentEl  = null;
let connected  = false;
let _observer  = null;

// WeakMap so we never call createMediaElementSource twice on the same element
// (YouTube reuses the same <video> across page navigations — calling it twice throws)
const audioSources = new WeakMap();

const state = {
  enabled: false,
  speed:   0.85,
  reverb:  35,
};

// ── Programmatic reverb impulse (no IR file needed) ──────────────────────────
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

// ── Wire audio graph ──────────────────────────────────────────────────────────
async function connect(el) {
  if (el === currentEl && connected) return;

  // Create / resume AudioContext (browsers suspend it until user interaction)
  if (!audioCtx) audioCtx = new AudioContext();
  try { await audioCtx.resume(); } catch (_) {}

  // Reuse existing source node — createMediaElementSource throws if called twice
  // on the same element (YouTube reuses <video> across SPA navigations)
  if (audioSources.has(el)) {
    sourceNode = audioSources.get(el);
  } else {
    if (sourceNode) try { sourceNode.disconnect(); } catch (_) {}
    try {
      sourceNode = audioCtx.createMediaElementSource(el);
      audioSources.set(el, sourceNode);
    } catch (e) {
      console.warn('[reverie] createMediaElementSource failed:', e);
      return;
    }
  }

  // Tear down old graph nodes before rebuilding
  for (const node of [dryGain, wetGain, convolver]) {
    if (node) try { node.disconnect(); } catch (_) {}
  }
  try { sourceNode.disconnect(); } catch (_) {}

  dryGain   = audioCtx.createGain();
  wetGain   = audioCtx.createGain();
  convolver = audioCtx.createConvolver();
  convolver.buffer = buildImpulse();

  sourceNode.connect(dryGain);
  sourceNode.connect(convolver);
  convolver.connect(wetGain);
  dryGain.connect(audioCtx.destination);
  wetGain.connect(audioCtx.destination);

  currentEl = el;
  connected = true;
  apply();
}

// ── Apply state to nodes ──────────────────────────────────────────────────────
function apply() {
  if (!currentEl) return;

  const { enabled, speed, reverb } = state;
  currentEl.playbackRate = enabled ? speed : 1.0;

  if (!connected) return;
  const t   = audioCtx.currentTime;
  const wet = enabled ? reverb / 100 : 0;
  wetGain.gain.setTargetAtTime(wet, t, 0.04);
  dryGain.gain.setTargetAtTime(1,   t, 0.04);
}

// ── Find video and connect, retrying via MutationObserver ────────────────────
function findAndConnect() {
  const el = document.querySelector('video') || document.querySelector('audio');
  if (el) {
    if (_observer) { _observer.disconnect(); _observer = null; }
    connect(el);
    return;
  }
  if (_observer) return; // already watching
  _observer = new MutationObserver(() => {
    const el = document.querySelector('video') || document.querySelector('audio');
    if (el) { _observer.disconnect(); _observer = null; connect(el); }
  });
  _observer.observe(document.documentElement, { childList: true, subtree: true });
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

// ── YouTube SPA navigation ────────────────────────────────────────────────────
document.addEventListener('yt-navigate-finish', () => {
  // Don't reset connected/sourceNode — the <video> element is reused,
  // just call apply() to re-sync speed/reverb to the new video
  connected = false;
  currentEl = null;
  findAndConnect();
});

// ── Init ──────────────────────────────────────────────────────────────────────
chrome.storage.local.get('reverieState', ({ reverieState }) => {
  if (reverieState) Object.assign(state, reverieState);
  findAndConnect();
});
