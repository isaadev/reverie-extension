// reverie — page-context script
// Injected into the page's own JS context so the AudioContext + source node
// survive extension reloads. Communicates with content.js via postMessage.

(function () {
  'use strict';

  // Guard: only initialise once even if the extension reloads
  if (window.__reverie) {
    window.postMessage({ __rev: 'ready' }, '*');
    return;
  }

  const R = window.__reverie = {
    audioCtx:   null,
    sourceNode: null,
    dryGain:    null,
    wetGain:    null,
    convolver:  null,
    currentEl:  null,
    connected:  false,
  };

  const state = { enabled: false, speed: 0.85, reverb: 35 };

  // ── Reverb impulse ────────────────────────────────────────────────────────
  function buildImpulse() {
    const rate = R.audioCtx.sampleRate;
    const len  = Math.floor(rate * 2.8);
    const buf  = R.audioCtx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++)
        ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    }
    return buf;
  }

  // ── Wire graph ────────────────────────────────────────────────────────────
  function wire(src) {
    for (const n of [R.dryGain, R.wetGain, R.convolver])
      if (n) try { n.disconnect(); } catch (_) {}
    try { src.disconnect(); } catch (_) {}

    R.dryGain   = R.audioCtx.createGain();
    R.wetGain   = R.audioCtx.createGain();
    R.convolver = R.audioCtx.createConvolver();
    R.convolver.buffer = buildImpulse();

    src.connect(R.dryGain);
    src.connect(R.convolver);
    R.convolver.connect(R.wetGain);
    R.dryGain.connect(R.audioCtx.destination);
    R.wetGain.connect(R.audioCtx.destination);
    R.sourceNode = src;
  }

  // ── Connect ───────────────────────────────────────────────────────────────
  function connect(el) {
    if (!R.audioCtx) R.audioCtx = new AudioContext();
    R.audioCtx.resume();

    // Same element, already wired — just re-apply state
    if (el === R.currentEl && R.connected) { apply(); return; }

    // Reuse our own source node if we already wrapped this element
    if (R.sourceNode && el === R.currentEl) {
      wire(R.sourceNode);
    } else {
      try {
        wire(R.audioCtx.createMediaElementSource(el));
      } catch (e) {
        // Element is already owned by a source node we don't have a ref to
        // (e.g. YouTube itself). Speed via playbackRate still works.
        emit('conflict');
        return;
      }
    }

    R.currentEl = el;
    R.connected = true;
    apply();
  }

  // ── Apply ─────────────────────────────────────────────────────────────────
  function apply() {
    if (R.currentEl)
      R.currentEl.playbackRate = state.enabled ? state.speed : 1.0;

    if (!R.connected) return;
    const t = R.audioCtx.currentTime;
    R.wetGain.gain.setTargetAtTime(state.enabled ? state.reverb / 100 : 0, t, 0.04);
    R.dryGain.gain.setTargetAtTime(1, t, 0.04);
    emit('state', { connected: R.connected });
  }

  // ── Find video ────────────────────────────────────────────────────────────
  function findAndConnect() {
    const el = document.querySelector('video') || document.querySelector('audio');
    if (el) { connect(el); return; }
    // Watch for it via MutationObserver
    const obs = new MutationObserver(() => {
      const el = document.querySelector('video') || document.querySelector('audio');
      if (el) { obs.disconnect(); connect(el); }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => obs.disconnect(), 15000);
  }

  // ── Intercept dynamically created media elements (SoundCloud, etc.) ────────
  // SoundCloud creates <audio> elements via JS and never attaches them to the
  // DOM, so querySelector never finds them. Patch createElement to catch them.
  const _createElement = document.createElement.bind(document);
  document.createElement = function (tag, ...args) {
    const el = _createElement(tag, ...args);
    if (tag.toLowerCase() === 'audio' || tag.toLowerCase() === 'video') {
      // Wait a tick so the site can set src/load before we wire up
      setTimeout(() => {
        if (!R.connected || R.currentEl !== el) connect(el);
      }, 0);
    }
    return el;
  };

  // ── Message bus with content.js ───────────────────────────────────────────
  function emit(type, extra) {
    window.postMessage({ __rev: type, ...extra }, '*');
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data.__revcmd) return;
    const { cmd, payload } = e.data;

    if (cmd === 'SET_STATE') {
      Object.assign(state, payload);
      if (!R.connected) findAndConnect(); else apply();
    }
    if (cmd === 'GET_STATE') {
      emit('state', { state: { ...state }, connected: R.connected });
    }
    if (cmd === 'RESET') {
      R.connected = false; R.currentEl = null; findAndConnect();
    }
  });

  // ── YouTube SPA navigation ────────────────────────────────────────────────
  document.addEventListener('yt-navigate-finish', () => {
    R.connected = false; R.currentEl = null;
    setTimeout(findAndConnect, 300);
  });

  // ── SoundCloud / generic SPA navigation (history API) ────────────────────
  const _pushState = history.pushState.bind(history);
  history.pushState = function (...args) {
    _pushState(...args);
    setTimeout(findAndConnect, 500);
  };
  window.addEventListener('popstate', () => setTimeout(findAndConnect, 500));

  findAndConnect();
  emit('ready');
})();
