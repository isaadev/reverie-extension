// reverie — page-context audio engine
// Runs at document_start in the MAIN world so our Web Audio patches
// are in place before YouTube, SoundCloud, or any other site initialises
// its player. Communicates with content.js via window.postMessage.

(function () {
  'use strict';

  if (window.__reverie) {
    window.postMessage({ __rev: 'ready' }, '*');
    return;
  }

  const R = window.__reverie = {
    audioCtx:      null,
    dryGain:       null,
    wetGain:       null,
    convolver:     null,
    chainInserted: false,
    currentEl:     null,
  };

  // Nodes we create — used to skip re-interception of our own connections
  const OUR_NODES = new WeakSet();

  const state = { enabled: false, speed: 0.85, reverb: 35 };

  // ── Reverb impulse (programmatic, no file needed) ─────────────────────────
  function buildImpulse(ctx) {
    const rate = ctx.sampleRate;
    const len  = Math.floor(rate * 2.8);
    const buf  = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++)
        ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    }
    return buf;
  }

  // ── Insert our dry/wet chain just before AudioDestination ─────────────────
  // Called the first time any node connects to AudioContext.destination.
  // Works for YouTube, SoundCloud, Spotify — any Web Audio pipeline.
  function insertChain(ctx) {
    if (R.chainInserted && R.audioCtx === ctx) return;

    R.audioCtx   = ctx;
    R.dryGain    = ctx.createGain();
    R.wetGain    = ctx.createGain();
    R.convolver  = ctx.createConvolver();
    R.convolver.buffer = buildImpulse(ctx);

    OUR_NODES.add(R.dryGain);
    OUR_NODES.add(R.wetGain);
    OUR_NODES.add(R.convolver);

    // Wire: dry → destination, convolver → wet → destination
    _connect.call(R.dryGain,   ctx.destination);
    _connect.call(R.convolver, R.wetGain);
    _connect.call(R.wetGain,   ctx.destination);

    R.chainInserted = true;
    applyGains();
  }

  // ── Patch AudioNode.prototype.connect ─────────────────────────────────────
  // Intercept any node connecting directly to AudioContext.destination and
  // redirect it through our reverb chain instead.
  const _connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, outCh, inCh) {
    const args = outCh !== undefined
      ? (inCh !== undefined ? [outCh, inCh] : [outCh])
      : [];

    // Skip our own nodes to prevent infinite loops
    if (OUR_NODES.has(this)) {
      return _connect.call(this, dest, ...args);
    }

    // Intercept connection to destination → redirect through our chain
    if (dest instanceof AudioDestinationNode) {
      insertChain(dest.context);
      // Redirect this node's output to our dryGain input (and convolver for reverb)
      _connect.call(this, R.dryGain,   ...args);
      _connect.call(this, R.convolver, ...args);
      return R.dryGain; // return value matches spec (AudioNode)
    }

    return _connect.call(this, dest, ...args);
  };

  // ── Patch AudioContext constructor to capture context early ───────────────
  // Needed so we can call resume() and track the active context.
  const _AC = window.AudioContext || window.webkitAudioContext;
  if (_AC) {
    const Patched = function (...args) {
      const ctx = new _AC(...args);
      if (!R.audioCtx) R.audioCtx = ctx;
      return ctx;
    };
    Patched.prototype = _AC.prototype;
    window.AudioContext = window.webkitAudioContext = Patched;
  }

  // ── Apply speed + reverb gains ────────────────────────────────────────────
  function applyGains() {
    if (!R.chainInserted) return;
    const t   = R.audioCtx.currentTime;
    const wet = state.enabled ? state.reverb / 100 : 0;
    R.wetGain.gain.setTargetAtTime(wet, t, 0.04);
    R.dryGain.gain.setTargetAtTime(1,   t, 0.04);
  }

  function apply() {
    applySpeed();
    applyGains();
    if (R.audioCtx?.state === 'suspended') R.audioCtx.resume();
    emit('state', { connected: R.chainInserted });
  }

  // ── Track ALL media elements for playbackRate control ────────────────────
  // SoundCloud may reset playbackRate internally — re-assert ours on ratechange.
  const mediaEls = new Set();

  function trackEl(el) {
    if (mediaEls.has(el)) return;
    mediaEls.add(el);
    R.currentEl = el;
    if (state.enabled) el.playbackRate = state.speed;
    el.addEventListener('ratechange', () => {
      if (state.enabled && Math.abs(el.playbackRate - state.speed) > 0.01) {
        el.playbackRate = state.speed;
      }
    });
  }

  const _createElement = document.createElement.bind(document);
  document.createElement = function (tag, ...args) {
    const el = _createElement(tag, ...args);
    if (tag.toLowerCase() === 'audio' || tag.toLowerCase() === 'video') trackEl(el);
    return el;
  };

  function findMediaEl() {
    document.querySelectorAll('video, audio').forEach(trackEl);
  }

  function applySpeed() {
    const speed = state.enabled ? state.speed : 1.0;
    mediaEls.forEach(el => { try { el.playbackRate = speed; } catch (_) {} });
    // Fallback: also hit whatever's in the DOM right now
    document.querySelectorAll('video, audio').forEach(el => {
      trackEl(el);
      try { el.playbackRate = speed; } catch (_) {}
    });
  }

  // ── SPA navigation ────────────────────────────────────────────────────────
  document.addEventListener('yt-navigate-finish', () => {
    R.chainInserted = false;
    setTimeout(findMediaEl, 300);
  });

  const _pushState = history.pushState.bind(history);
  history.pushState = function (...args) {
    _pushState(...args);
    setTimeout(findMediaEl, 500);
  };
  window.addEventListener('popstate', () => setTimeout(findMediaEl, 500));

  // ── Message bus ───────────────────────────────────────────────────────────
  function emit(type, extra) {
    window.postMessage({ __rev: type, ...extra }, '*');
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data.__revcmd) return;
    const { cmd, payload } = e.data;

    if (cmd === 'SET_STATE') {
      Object.assign(state, payload);
      apply();
    }
    if (cmd === 'GET_STATE') {
      emit('state', { state: { ...state }, connected: R.chainInserted });
    }
  });

  findMediaEl();
  emit('ready');
})();
