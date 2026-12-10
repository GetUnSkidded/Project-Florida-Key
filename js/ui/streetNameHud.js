// streetNameHud.js — street-change announcement + current-street
// feed for the on-minimap road labels (Rev 29 announcement,
// Rev 30 task 86). No street lookup here (streetLookup's tracker
// owns naming; this module only displays what it is handed):
//   1. Lower-right announcement when the car turns onto a new
//      street: slides/fades in, holds ~2 s, then fades away. No
//      panel — large italic condensed type with a pink rule.
//   2. The current street id is forwarded to minimapLabels.js,
//      which draws the name ON the road on the minimap (Apple/
//      Google style, emphasised pink). Rev 29's persistent pill
//      above the minimap was removed at the user's request — if a
//      legacy #hud-street-minimap element is still in the markup,
//      init removes it.
//
// Parent wiring (unchanged from Rev 29, no main.js change):
//   import { initStreetNameHud, updateStreetNameHud }
//     from './ui/streetNameHud.js';
//   initStreetNameHud();                    // once, after createHud()
//   updateStreetNameHud(tracker.update(x, z)); // per frame / HUD tick
//     info = { name, id, changed } — name may be null (off-road).
//
// Markup: index.html (#hud-street-announce only).
// Styling: assets/css/styles.css, "street names" section at the end.
// If the markup is absent, init builds it (same ids/classes).

import { setCurrentStreetLabel } from './minimapLabels.js';

const HOLD_MS = 2000; // full-opacity hold before the fade starts
const FADE_MS = 600;  // fade-out duration (mirrors the CSS transition)

let els = null;        // { root, hud, announce, announceName }
let setTimer = null;   // injectable for tests; defaults to global timers
let clearTimer = null;
let holdTimer = null;
let fadeTimer = null;
let prevKey = null;    // street key seen on the previous update
let fedKey;            // last key sent to minimapLabels (dedupe)

const keyOf = (info, name) =>
  info?.id !== null && info?.id !== undefined ? `id:${info.id}` : `name:${name}`;

function makeEl(doc, tag, id, className) {
  const el = doc.createElement(tag);
  if (id) el.id = id;
  if (className) el.className = className;
  return el;
}

/** Build/wire the DOM. Idempotent; safe to call again (resets state).
 *  opts: { root } document/element to query (default: document);
 *        { setTimeout, clearTimeout } timer injection for tests.
 *  Returns the element handle (parent may ignore it). */
export function initStreetNameHud(opts = {}) {
  const root = opts.root ?? (typeof document !== 'undefined' ? document : null);
  if (!root) return null;
  setTimer = opts.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  clearTimer = opts.clearTimeout ?? ((t) => clearTimeout(t));
  cancelAnnouncement();
  prevKey = null;
  fedKey = undefined;
  setCurrentStreetLabel(null);

  const doc = root.ownerDocument ?? root;
  const hud = root.querySelector('#hud') ?? root;
  /* Rev 30: the pill is gone — strip any legacy markup so an older
     index.html cannot resurrect it. */
  root.querySelector('#hud-street-minimap')?.remove?.();
  let announce = root.querySelector('#hud-street-announce');

  if (!announce) { // fallback: build the lower-right announcement
    announce = makeEl(doc, 'div', 'hud-street-announce');
    announce.setAttribute('aria-live', 'polite');
    announce.appendChild(makeEl(doc, 'div', 'hud-street-announce-rule'));
    announce.appendChild(makeEl(doc, 'div', 'hud-street-announce-name'));
    hud.appendChild(announce);
  }

  els = {
    root, hud, announce,
    announceName: announce.querySelector('#hud-street-announce-name') ?? announce,
  };
  return els;
}

function cancelAnnouncement() {
  if (holdTimer !== null) { clearTimer?.(holdTimer); holdTimer = null; }
  if (fadeTimer !== null) { clearTimer?.(fadeTimer); fadeTimer = null; }
  if (!els) return;
  els.announce.classList.remove('hud-street-show');
  els.announce.classList.remove('hud-street-fading');
  els.hud.classList?.remove('hud-street-announcing');
}

function announceStreet(name) {
  cancelAnnouncement(); // re-triggering restarts cleanly, never stacks
  els.announceName.textContent = name;
  els.announce.setAttribute('title', name);
  void els.announce.offsetWidth; // restart the enter transition
  els.announce.classList.add('hud-street-show');
  // Toasts slide up out of the corner while the name is up (CSS rule).
  els.hud.classList?.add('hud-street-announcing');
  holdTimer = setTimer(() => {
    holdTimer = null;
    els.announce.classList.add('hud-street-fading');
    fadeTimer = setTimer(() => {
      fadeTimer = null;
      els.announce.classList.remove('hud-street-show');
      els.announce.classList.remove('hud-street-fading');
      els.hud.classList?.remove('hud-street-announcing');
    }, FADE_MS);
  }, HOLD_MS);
}

/** Per frame / HUD tick. info = { name, id, changed } from the tracker.
 *  Forwards the current street to the minimap road labels (written
 *  only on change); fires the lower-right announcement only when
 *  `changed` is true, the name is non-null, and it is not the
 *  street already shown — so a repeated `changed` for the same
 *  street never re-announces. A null/empty name clears the current
 *  street and cancels any announcement.
 *  Returns true iff an announcement fired. */
export function updateStreetNameHud(info = {}) {
  if (!els && !initStreetNameHud()) return false;
  const raw = typeof info?.name === 'string' ? info.name.trim() : '';
  const name = raw || null;
  const key = name ? keyOf(info, name) : null;
  if (key !== fedKey) { // per-frame cheap: feed only on change
    fedKey = key;
    setCurrentStreetLabel(name ? (info.id ?? name) : null);
  }

  if (!name) {
    prevKey = null; // re-entering the same street later re-announces
    cancelAnnouncement();
    return false;
  }
  const isNewStreet = key !== prevKey;
  prevKey = key;
  if (!info.changed || !isNewStreet) return false;
  announceStreet(name);
  return true;
}
