// reverie — popup script

const enableToggle  = document.getElementById('enableToggle');
const speedSlider   = document.getElementById('speedSlider');
const reverbSlider  = document.getElementById('reverbSlider');
const speedVal      = document.getElementById('speedVal');
const reverbVal     = document.getElementById('reverbVal');
const statusEl      = document.getElementById('status');
const presetBtns    = document.querySelectorAll('.preset');

let activeTab = null;

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatSpeed(v)  { return parseFloat(v).toFixed(2) + 'x'; }
function formatReverb(v) { return Math.round(v) + '%'; }

function sendState(payload) {
  if (!activeTab) return;
  chrome.tabs.sendMessage(activeTab.id, { type: 'SET_STATE', payload })
    .catch(() => setStatus('no video found on this page', 'error'));
}

function setStatus(msg, type = '') {
  statusEl.textContent = msg;
  statusEl.className   = 'status ' + type;
}

function syncUI(state) {
  enableToggle.checked  = state.enabled;
  speedSlider.value     = state.speed;
  reverbSlider.value    = state.reverb;
  speedVal.textContent  = formatSpeed(state.speed);
  reverbVal.textContent = formatReverb(state.reverb);
  highlightMatchingPreset(state.speed, state.reverb);
  setStatus(
    state.enabled
      ? (state.connected ? 'active' : 'waiting for video...')
      : 'slowed · reverb · pitch',
    state.enabled && state.connected ? 'active' : ''
  );
}

function highlightMatchingPreset(speed, reverb) {
  presetBtns.forEach(btn => {
    const match =
      parseFloat(btn.dataset.speed)  === parseFloat(speed) &&
      parseInt(btn.dataset.reverb) === parseInt(reverb);
    btn.classList.toggle('active', match);
  });
}

// ── Events ───────────────────────────────────────────────────────────────────

enableToggle.addEventListener('change', () => {
  sendState({ enabled: enableToggle.checked });
  setStatus(
    enableToggle.checked ? 'active' : 'slowed · reverb · pitch',
    enableToggle.checked ? 'active' : ''
  );
});

speedSlider.addEventListener('input', () => {
  const v = parseFloat(speedSlider.value);
  speedVal.textContent = formatSpeed(v);
  sendState({ speed: v });
  highlightMatchingPreset(v, reverbSlider.value);
});

reverbSlider.addEventListener('input', () => {
  const v = parseInt(reverbSlider.value);
  reverbVal.textContent = formatReverb(v);
  sendState({ reverb: v });
  highlightMatchingPreset(speedSlider.value, v);
});

presetBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const speed  = parseFloat(btn.dataset.speed);
    const reverb = parseInt(btn.dataset.reverb);

    speedSlider.value     = speed;
    reverbSlider.value    = reverb;
    speedVal.textContent  = formatSpeed(speed);
    reverbVal.textContent = formatReverb(reverb);

    // Auto-enable when a preset is picked
    enableToggle.checked = true;
    sendState({ enabled: true, speed, reverb });
    highlightMatchingPreset(speed, reverb);
    setStatus('active', 'active');
  });
});

// ── Init — get current tab and pull state from content script ─────────────────
chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  activeTab = tab;

  chrome.tabs.sendMessage(tab.id, { type: 'GET_STATE' })
    .then(state => syncUI(state))
    .catch(() => {
      // Content script not injected (page isn't in the allowed list)
      setStatus('open youtube, soundcloud, or spotify', 'error');
    });
});
