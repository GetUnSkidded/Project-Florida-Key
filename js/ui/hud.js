// hud.js — GTA VI-style driving HUD. No panels on the gameplay screen:
// rounded-rect minimap bottom-left (no speedometer, Rev30 — user asked
// for more sense of speed), compass top-centre,
// radio strip below the compass, card toasts bottom-right, clock top-right.
// Controls + credits live in the Esc/H help overlay. Markup: see
// index-hud.fragment.html. Styling: assets/css/hud.css.
//
// Interfaces for sibling systems:
//   radio:            hud.setRadioStrip(stations, currentIndex, visible)
//                     stations: [{name, iconUrl, genre, bitrate, off?}] —
//                     the strip is the ONLY radio UI layer (station popup
//                     card removed 2026-12-08). The wheel cycle's blank/off
//                     slot is passed as a final {off:true} entry so it
//                     rotates through the logos like any station.
//   time cycle:       hud.updateClock('18:45 · Sunset')  — or pass the
//                     #clock span itself as timeCycle's hudEl (kept id).
//   mute (main owns): hud.setMuted(bool); button click -> onToggleMute cb.
//   loading:          hud.setLoading({progress 0..1, label, done})
//   per frame:        hud.update({x, z, headingRad, zone, handbrake, hour})
//                     hour drives the minimap day/night theme (Rev 23)
//                     headingRad: 0 = north (-z), clockwise (see minimap.js)

import { createMinimap, compassLabel, nightFactorForHour } from './minimap.js';
import { createToasts, toastIcon } from './toast.js';

export const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Carousel tween duration (ms) — one station step, ease-out. */
export const RADIO_CAROUSEL_MS = 320;
/**
 * Signed shortest step from prev to next around an n-slot cycle (the off
 * slot is just another slot). Direction-agnostic: whichever way the wheel
 * mapping sends the index, the carousel slides by this delta's sign —
 * delta > 0 slides icons left (next station enters from the right),
 * delta < 0 slides right. Wrap (last -> off -> first) is a single step,
 * never a jump across the strip. Pure helper (tested).
 */
export function carouselDelta(prev, next, n) {
  if (prev == null || !n) return 0;
  let d = (((next - prev) % n) + n) % n;
  if (d > n / 2) d -= n;
  return d;
}

/** Settled icon scale by slot offset: centre larger, neighbours normal. */
export const RADIO_CURRENT_SCALE = 1.45;
export const carouselIconScale = (off) => (off === 0 ? RADIO_CURRENT_SCALE : 1);
/**
 * Per-slot scale tween plan. `slots` is [{off, index}], `captured` maps
 * station index -> the scale that station's icon visually had in the
 * outgoing track (mid-tween retarget continuity). Without a captured
 * value, an icon starts at the settled scale of the slot it visually
 * occupied before the slide (off + delta) — so the arriving station
 * grows 1 -> 1.45 and the leaving one shrinks 1.45 -> 1 on EVERY
 * transition, station or off slot alike. Pure helper (tested).
 *
 * Why WAAPI and not a CSS transition: setRadioStrip rebuilds the track
 * via innerHTML, so the arriving icon is born already carrying
 * .hud-radio-current — a transition never fires for it (only the
 * leaving icon's shrink keyframe ran, which is why size tweening
 * appeared to work only around the off slot). WAAPI keyframes run on
 * freshly-created elements regardless.
 */
export function carouselScalePlan(slots, delta, captured = null) {
  return slots.map(({ off, index }) => {
    const to = carouselIconScale(off);
    const held = captured?.get?.(index);
    const from = Number.isFinite(held) ? held : carouselIconScale(off + delta);
    return { off, index, from, to };
  });
}

const $ = (root, sel) => root.querySelector(sel);

export function createHud({ root = document, onToggleMute = null } = {}) {
  const el = {
    root: $(root, '#hud'),
    compass: $(root, '#hud-compass-strip'),
    compassDeg: $(root, '#hud-compass-deg'),
    zone: $(root, '#hud-zone'),
    clock: $(root, '#clock'),
    clockIcon: $(root, '#hud-clock-icon'),
    btnSound: $(root, '#btnSound'),
    btnHelp: $(root, '#hud-btn-help'),
    handbrake: $(root, '#hud-chip-handbrake'),
    radioStrip: $(root, '#hud-radio-strip'),
    radioLogos: $(root, '.hud-radio-logos'),
    radioName: $(root, '#hud-radio-name'),
    radioSub: $(root, '#hud-radio-sub'),
    help: $(root, '#hud-help'),
    loading: $(root, '#hud-loading'),
    loadBar: $(root, '#hud-loading-bar-fill'),
    loadLabel: $(root, '#hud-loading-label'),
    loadPct: $(root, '#hud-loading-pct'),
  };
  const minimap = createMinimap($(root, '#hud-minimap-canvas'));
  const toast = createToasts($(root, '#hud-toasts'));

  buildCompass(el.compass);
  let helpOpen = false, muted = false;

  // --- compass: a ruler of cardinals sliding under a fixed pink pointer ---
  function buildCompass(strip) {
    if (!strip) return;
    const pts = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    // Three repeats so the strip can slide either way without gaps.
    strip.innerHTML = [0, 1, 2].flatMap(() =>
      pts.map((p) => `<span class="hud-compass-pt${p === 'N' ? ' hud-compass-n' : ''}">${p}</span>`),
    ).join('');
  }
  function updateCompass(headingRad) {
    if (!el.compass) return;
    const deg = ((headingRad * 180) / Math.PI % 360 + 360) % 360;
    // Strip is 3x360deg wide; centre copy starts at -360. 1.1 px per degree
    // at 1080p, scaled by the --u unit in CSS via transform on the parent.
    el.compass.style.transform = `translateX(calc(50% - ${(360 + deg) * 1.1}px))`;
    if (el.compassDeg) el.compassDeg.textContent = `${Math.round(deg)}° ${compassLabel(headingRad)}`;
  }

  // --- per-frame update (cheap: text writes only when values change) ---
  function update({ x = 0, z = 0, headingRad = 0, zone = null, handbrake = false, hour = null, nightFactor = null } = {}) {
    if (zone !== null && el.zone && el.zone.textContent !== zone) el.zone.textContent = zone;
    el.handbrake?.classList.toggle('hud-chip-on', !!handbrake);
    updateCompass(headingRad);
    /* Rev 23: minimap dark theme at night (Google-Maps style),
       smooth dusk/dawn crossfade from the clock hour. */
    if (nightFactor !== null) minimap.setNightFactor(nightFactor);
    else if (hour !== null) minimap.setNightFactor(nightFactorForHour(hour));
    minimap.update(x, z, headingRad);
  }

  function updateClock(label) {
    if (el.clock && el.clock.textContent !== label) el.clock.textContent = label;
  }

  function setMuted(next) {
    muted = !!next;
    el.btnSound?.classList.toggle('hud-muted', muted);
    el.btnSound?.setAttribute('aria-label', muted ? 'Sound off — press N' : 'Sound on — press N');
    const icon = el.btnSound?.querySelector('.hud-btn-icon');
    if (icon) icon.innerHTML = muted ? ICON.soundOff : ICON.soundOn;
  }

  // --- radio: ONE layer — the GTA strip (logos + name + genre) ---
  // Smooth carousel: a 7-slot track (±3 around current, off slot included)
  // inside a 5-slot viewport, slid with a WAAPI transform tween. Rapid
  // scrolling retargets mid-tween from the track's current visual offset,
  // so icons never snap. Only transform/opacity animate — no layout thrash.
  let radioPrevIndex = null, radioAnim = null, radioBaseT = 0, radioIconAnims = [];
  // NOTE (Rev18, user-directed): NO reduced motion gating anywhere
  // in this UI. The user saw no carousel tweens at all and asked for the
  // motion-setting respect to be disabled in the UI system — tweens
  // always run, regardless of OS/browser motion settings. Do not
  // re-add motion-setting checks here or in styles.css.
  function trackTranslateX(track) {
    if (!track || typeof getComputedStyle === 'undefined') return radioBaseT;
    const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(track).transform || '');
    return m ? parseFloat(m[1].split(',')[4]) || 0 : radioBaseT;
  }
  // Visual scale of each outgoing slot, keyed by station index, so a
  // mid-tween retarget continues each icon from the size it actually is.
  function captureIconScales(track, prevIndex, n) {
    const scales = new Map();
    if (!track || prevIndex == null || typeof getComputedStyle === 'undefined') return scales;
    [...track.children].forEach((child, i) => {
      const off = i - 3;
      const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(child).transform || '');
      const s = m ? parseFloat(m[1].split(',')[0]) : NaN;
      scales.set((prevIndex + off + n * 3) % n, Number.isFinite(s) && s > 0 ? s : carouselIconScale(off));
    });
    return scales;
  }
  /** stations: [{name, iconUrl, off?}] — current sits centre, larger. */
  function setRadioStrip(stations = [], currentIndex = 0, visible = true) {
    if (!el.radioStrip) return;
    el.radioStrip.classList.toggle('hud-radio-visible', !!visible && stations.length > 0);
    if (!visible || !stations.length) return;
    const n = stations.length;
    const delta = carouselDelta(radioPrevIndex, currentIndex, n);
    const prevIndex = radioPrevIndex;
    radioPrevIndex = currentIndex;
    const logos = el.radioLogos ?? el.radioStrip.querySelector('.hud-radio-logos');
    // Same-index re-announce (refresh/auto-skip re-report): do NOT rebuild
    // the track — innerHTML rebuild destroys the elements mid-tween and
    // cancels their WAAPI animations, which reads as "no tween".
    const keepTrack = delta === 0 && prevIndex !== null && !!logos?.firstElementChild;
    if (logos && !keepTrack) {
      // Capture the outgoing track's visual offset AND icon scales BEFORE
      // replacing it, so a mid-tween retarget continues from where the
      // icons actually are and the size they actually are.
      const curT = trackTranslateX(logos.firstElementChild);
      const capturedScales = captureIconScales(logos.firstElementChild, prevIndex, n);
      radioAnim?.cancel(); radioAnim = null;
      radioIconAnims.forEach((a) => a.cancel()); radioIconAnims = [];
      const slots = [-3, -2, -1, 0, 1, 2, 3].map((off) => {
        const index = (currentIndex + off + n * 3) % n;
        return { off, index, s: stations[index] };
      });
      logos.innerHTML = `<div class="hud-radio-track">${slots.map(({ off, s }) => {
        const cls = 'hud-radio-logo'
          + (off === 0 ? ' hud-radio-current' : '')
          + (delta !== 0 && off === -delta ? ' hud-radio-leaving' : '')
          + (Math.abs(off) === 3 ? ' hud-radio-edge' : '');
        if (s?.off) return `<span class="${cls} hud-radio-blank" aria-label="Radio off"></span>`;
        return s?.iconUrl
          ? `<span class="${cls}"><img src="${escapeAttr(s.iconUrl)}" alt=""${s.fallbackUrl ? ` data-fb="${escapeAttr(s.fallbackUrl)}" onerror="if(this.dataset.fb&&this.src!==this.dataset.fb)this.src=this.dataset.fb;else{this.parentNode.classList.add('hud-radio-nologo');this.remove()}"` : ` onerror="this.parentNode.classList.add('hud-radio-nologo');this.remove()"`}></span>`
          : `<span class="${cls} hud-radio-nologo">${toastIcon('music')}</span>`;
      }).join('')}</div>`;
      const track = logos.firstElementChild;
      const slotW = track?.children[0]?.getBoundingClientRect().width || 80;
      radioBaseT = -slotW; // 7-slot track in a 5-slot viewport: centre slot centred
      // Icons keep visual continuity: shifting the window by delta slots is
      // compensated by +delta*slotW, then tweened back to base. Big jumps
      // (|delta| > 3, e.g. R from off to a far station) cut instead of
      // sliding across stations the user didn't scroll through.
      const animate = delta !== 0 && Math.abs(delta) <= 3 && typeof track?.animate === 'function';
      const startT = animate ? curT + delta * slotW : radioBaseT;
      if (track) {
        track.style.transform = `translateX(${startT}px)`;
        if (animate && startT !== radioBaseT) {
          try {
            const anim = track.animate(
              [{ transform: `translateX(${startT}px)` }, { transform: `translateX(${radioBaseT}px)` }],
              { duration: RADIO_CAROUSEL_MS, easing: 'cubic-bezier(.22,.61,.21,1)', fill: 'both' },
            );
            radioAnim = anim;
            // Identity check: a stale finish must not clear a newer tween
            // or write to a track a later rebuild already replaced.
            anim.onfinish = () => {
              if (radioAnim !== anim) return;
              track.style.transform = `translateX(${radioBaseT}px)`;
              anim.cancel(); radioAnim = null;
            };
          } catch { radioAnim = null; track.style.transform = `translateX(${radioBaseT}px)`; }
        }
      }
      // Icon size tween for EVERY transition (station<->station, off slot,
      // wrap): scale lives on the slot span (logo img/svg and the blank
      // disc alike), settled value inline, WAAPI keyframes from the
      // captured/derived start size. See carouselScalePlan for why a CSS
      // transition cannot do this on a rebuilt track.
      if (track) {
        for (const { off, from, to } of carouselScalePlan(slots, delta, capturedScales)) {
          const child = track.children[off + 3];
          if (!child) continue;
          child.style.transform = `scale(${to})`;
          if (animate && from !== to && typeof child.animate === 'function') {
            try {
              radioIconAnims.push(child.animate(
                [{ transform: `scale(${from})` }, { transform: `scale(${to})` }],
                { duration: RADIO_CAROUSEL_MS, easing: 'cubic-bezier(.22,.61,.21,1)', fill: 'both' },
              ));
            } catch { /* settled inline scale already set — no snap */ }
          }
        }
      }
    }
    const cur = stations[currentIndex];
    if (el.radioName) el.radioName.textContent = (cur?.name ?? '').toUpperCase();
    if (el.radioSub) {
      el.radioSub.textContent = cur?.off ? '' : [cur?.genre, cur?.bitrate ? `${cur.bitrate} kbps` : '', 'Live']
        .filter(Boolean).join(' · ');
    }
    if (delta !== 0) {
      // Name/sub slide in from the side the new station entered.
      el.radioStrip.style.setProperty('--radio-dir', delta > 0 ? '1' : '-1');
      el.radioStrip.classList.remove('hud-radio-tween');
      void el.radioStrip.offsetWidth; // restart the keyframe animation
      el.radioStrip.classList.add('hud-radio-tween');
    }
  }

  // --- help / pause overlay (controls + credits live here, not on screen) ---
  function toggleHelp(force) {
    helpOpen = force ?? !helpOpen;
    el.help?.classList.toggle('hud-help-open', helpOpen);
    return helpOpen;
  }
  const onKey = (e) => {
    if (e.code === 'Escape' || e.code === 'KeyH') toggleHelp();
  };
  window.addEventListener('keydown', onKey);
  el.btnHelp?.addEventListener('click', () => toggleHelp());
  $(root, '#hud-help-close')?.addEventListener('click', () => toggleHelp(false));
  el.btnSound?.addEventListener('click', () => onToggleMute?.());

  // --- loading screen ---
  function setLoading({ progress = 0, label = '', done = false } = {}) {
    if (!el.loading) return;
    const p = clamp01(progress);
    if (el.loadBar) el.loadBar.style.transform = `scaleX(${p})`;
    if (el.loadPct) el.loadPct.textContent = `${Math.round(p * 100)}%`;
    if (label && el.loadLabel) el.loadLabel.textContent = label;
    el.loading.classList.toggle('hud-loading-done', !!done);
    el.root?.classList.toggle('hud-live', !!done);
  }

  function resize() {
    const c = $(root, '#hud-minimap-canvas');
    if (c) minimap.resize(c.clientWidth, c.clientHeight);
  }
  window.addEventListener('resize', resize);
  resize();
  setMuted(false);

  return {
    update, updateClock, toast, setRadioStrip,
    setMuted, toggleHelp, setLoading, minimap,
    get muted() { return muted; },
    get helpOpen() { return helpOpen; },
    destroy() {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', resize);
      radioAnim?.cancel();
      radioIconAnims.forEach((a) => a.cancel()); radioIconAnims = [];
    },
  };
}

const escapeAttr = (s) => String(s).replace(/["<>]/g, '');
const ICON = {
  soundOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h3l5 4V6l-5 4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h3l5 4V6l-5 4H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5m0-5l-5 5"/></svg>',
};
