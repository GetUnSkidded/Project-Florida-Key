// radioHud.js — GTA-style station popup component (self-contained).
//
// Interface for the HUD redesign (agent 3) / integrator:
//   const hud = createRadioHud(containerEl);        // container: #radio-hud
//   const radio = createCarRadio({
//     onStationChange: (station, index) => hud.showStation(station, index, radio.getStations()),
//     onStateChange: ({ state, detail }) => hud.showState(state, detail),
//   });
// Styling lives in ui/radioHud.css (classes fk-radio-*); restyle freely,
// keep the class names. Icons: station favicon when it loads, otherwise a
// generated coloured disc with initials — no external assets needed.

const GENRE_HUES = [
  [/latin|salsa|tropical/i, 14], [/hip|bass|freestyle/i, 265],
  [/disco|funk/i, 320], [/80s|new wave/i, 195], [/rock|metal/i, 220],
  [/dance|house/i, 160], [/jazz/i, 42], [/lo-?fi|chill/i, 150],
  [/reggae/i, 95], [/country/i, 32], [/news|talk/i, 205], [/pop|hits/i, 335],
];

export function fallbackIcon(station) {
  const hue = (GENRE_HUES.find(([re]) => re.test(station?.genre || '')) || [null, 280])[1];
  const initials = (station?.name || 'FM')
    .replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean)
    .slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'FM';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue},85%,62%)"/>
      <stop offset="1" stop-color="hsl(${(hue + 50) % 360},85%,38%)"/>
    </linearGradient></defs>
    <rect width="96" height="96" rx="20" fill="url(#g)"/>
    <circle cx="48" cy="48" r="30" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="3"/>
    <circle cx="48" cy="48" r="5" fill="#fff"/>
    <text x="48" y="90" text-anchor="middle" font-family="Arial,sans-serif"
      font-size="17" font-weight="700" fill="#fff">${initials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createRadioHud(container, { fadeMs = 2600 } = {}) {
  container.classList.add('fk-radio');
  container.innerHTML = `
    <div class="fk-radio-popup" role="status" aria-live="polite">
      <img class="fk-radio-icon" alt="" width="64" height="64">
      <div class="fk-radio-meta">
        <div class="fk-radio-name">Radio Off</div>
        <div class="fk-radio-genre">Scroll wheel · R</div>
        <div class="fk-radio-strip"></div>
      </div>
      <div class="fk-radio-live">LIVE</div>
    </div>
    <div class="fk-radio-toast"></div>`;
  const popup = container.querySelector('.fk-radio-popup');
  const icon = container.querySelector('.fk-radio-icon');
  const nameEl = container.querySelector('.fk-radio-name');
  const genreEl = container.querySelector('.fk-radio-genre');
  const stripEl = container.querySelector('.fk-radio-strip');
  const liveEl = container.querySelector('.fk-radio-live');
  const toastEl = container.querySelector('.fk-radio-toast');
  let fadeTimer = null;
  let toastTimer = null;

  function reveal() {
    popup.classList.add('fk-radio-visible');
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => popup.classList.remove('fk-radio-visible'), fadeMs);
  }

  function showStation(station, index, allStations = []) {
    if (!station) {
      icon.src = fallbackIcon({ name: 'Radio Off', genre: '' });
      nameEl.textContent = 'Radio Off';
      genreEl.textContent = 'Scroll wheel or press R';
      stripEl.innerHTML = '';
      liveEl.style.visibility = 'hidden';
      reveal();
      return;
    }
    const fallback = fallbackIcon(station);
    icon.onerror = () => { if (icon.src !== fallback) icon.src = fallback; };
    icon.src = station.favicon || fallback;
    nameEl.textContent = station.name;
    genreEl.textContent = [station.genre,
      station.bitrate ? `${station.bitrate} kbps` : '',
      station.state || station.country || ''].filter(Boolean).join(' · ');
    liveEl.style.visibility = 'visible';
    // Prev / current / next strip, GTA wheel feel without a full overlay.
    const n = allStations.length;
    stripEl.innerHTML = n ? [-1, 0, 1].map((d) => {
      const s = allStations[(index + d + n) % n];
      return `<span class="fk-radio-chip${d === 0 ? ' fk-radio-chip-on' : ''}">${esc(s.name)}</span>`;
    }).join('') : '';
    reveal();
  }

  function showState(state, detail) {
    if (state === 'buffering') { liveEl.textContent = '···'; return; }
    if (state === 'playing') { liveEl.textContent = 'LIVE'; return; }
    if ((state === 'error' || state === 'needs-gesture') && detail) {
      toastEl.textContent = detail;
      toastEl.classList.add('fk-radio-toast-visible');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('fk-radio-toast-visible'), 3000);
    }
  }

  return { showStation, showState, element: container };
}
