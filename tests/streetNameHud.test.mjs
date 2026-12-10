// Street-name HUD logic tests: node tests/streetNameHud.test.mjs
// hud.test.mjs is pure-helper only (no DOM stub exists), so this file
// carries a minimal fake DOM + fake timers. Import path is repo-relative:
// in the artifact this resolves to js/ui/streetNameHud.js.
import assert from 'node:assert';
import { initStreetNameHud, updateStreetNameHud } from '../js/ui/streetNameHud.js';
import { getCurrentStreetLabel } from '../js/ui/minimapLabels.js';

let checks = 0;
const eq = (a, b, msg) => { assert.equal(a, b, msg); checks++; };
const ok = (v, msg) => { assert.ok(v, msg); checks++; };

// --- minimal DOM stub -------------------------------------------------
class El {
  constructor(tag = 'div') {
    this.tagName = tag; this.id = ''; this.className = '';
    this.children = []; this.textContent = ''; this.offsetWidth = 100;
    this.attrs = {}; this.ownerDocument = null;
    const set = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (c, force) => { force ? set.add(c) : set.delete(c); },
      contains: (c) => set.has(c),
    };
    this._classes = set;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  remove() {
    this.removed = true;
    if (this.parent) {
      const i = this.parent.children.indexOf(this);
      if (i >= 0) this.parent.children.splice(i, 1);
    }
  }
  insertBefore(c, ref) {
    const i = this.children.indexOf(ref);
    i < 0 ? this.children.push(c) : this.children.splice(i, 0, c);
    return c;
  }
  querySelector(sel) {
    const id = sel.replace('#', '');
    for (const c of this.children) {
      if (c.id === id) return c;
      const hit = c.querySelector(sel);
      if (hit) return hit;
    }
    return null;
  }
}
function el(id, children = []) {
  const e = new El(); e.id = id;
  children.forEach((c) => e.appendChild(c));
  return e;
}
// Rev 30: staged index.html has NO pill; the fixture keeps a legacy
// one to prove init strips it (names live on the minimap roads now).
const pillName = el('hud-street-minimap-name');
const pill = el('hud-street-minimap', [pillName]);
const announceName = el('hud-street-announce-name');
const announce = el('hud-street-announce', [el('hud-street-announce-rule'), announceName]);
const hud = el('hud', [
  el('hud-bottomleft', [el('hud-zone'), pill, el('hud-map-row')]),
  el('hud-toasts'), announce,
]);
const root = el('', [hud]);
root.createElement = (tag) => new El(tag);
hud.ownerDocument = root;

// --- fake timers ------------------------------------------------------
let now = 0, seq = 0;
const pending = new Map(); // id -> {at, fn}
const fakeSetTimeout = (fn, ms) => { const id = ++seq; pending.set(id, { at: now + ms, fn }); return id; };
const fakeClearTimeout = (id) => pending.delete(id);
function advance(ms) {
  const until = now + ms;
  for (;;) {
    const due = [...pending.entries()]
      .filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
    if (!due) break;
    pending.delete(due[0]); now = due[1].at; due[1].fn();
  }
  now = until;
}

initStreetNameHud({ root, setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout });
ok(pill.removed, 'init removes the legacy street pill');
eq(root.querySelector('#hud-street-minimap'), null, 'no pill in tree after init');
eq(getCurrentStreetLabel(), null, 'no current street fed yet');

// Spawn on a street without `changed`: fed to map labels, no announcement.
eq(updateStreetNameHud({ name: 'Overseas Hwy', id: 'overseas', changed: false }), false,
  'no announcement without changed');
eq(getCurrentStreetLabel(), 'overseas', 'current street fed to minimap labels');
ok(!announce.classList.contains('hud-street-show'), 'announcement not shown');

// Same street, even if changed is (wrongly) re-sent: never re-announce.
eq(updateStreetNameHud({ name: 'Overseas Hwy', id: 'overseas', changed: true }), false,
  'same street does not re-announce');
ok(!announce.classList.contains('hud-street-show'), 'still no announcement');

// Turn onto a new street: announcement fires.
eq(updateStreetNameHud({ name: 'Atlantic Ave', id: 'atlantic', changed: true }), true,
  'announcement fires on changed');
eq(announceName.textContent, 'Atlantic Ave', 'announcement shows new street');
eq(getCurrentStreetLabel(), 'atlantic', 'map-label current street follows');
ok(announce.classList.contains('hud-street-show'), 'announcement visible');
ok(hud.classList.contains('hud-street-announcing'), 'toasts vacate the corner');
eq(pending.size, 1, 'one hold timer armed');

// Holds ~2s at full opacity, then fades (600ms), then fully gone.
advance(1999);
ok(!announce.classList.contains('hud-street-fading'), 'still holding at 1999ms');
advance(1); // t = 2000ms
ok(announce.classList.contains('hud-street-fading'), 'fade starts at 2000ms');
ok(announce.classList.contains('hud-street-show'), 'still shown while fading');
advance(599);
ok(announce.classList.contains('hud-street-show'), 'fade not finished at +599ms');
advance(1); // fade complete
ok(!announce.classList.contains('hud-street-show'), 'announcement gone after fade');
ok(!announce.classList.contains('hud-street-fading'), 'fading class cleaned up');
ok(!hud.classList.contains('hud-street-announcing'), 'toast corner released');
eq(pending.size, 0, 'no timers left behind');

// Steady driving on the same street: current stays, nothing re-fires.
eq(updateStreetNameHud({ name: 'Atlantic Ave', id: 'atlantic', changed: false }), false,
  'steady street stays quiet');

// Re-trigger mid-announcement restarts cleanly with the newest street.
updateStreetNameHud({ name: 'Conch St', id: 'conch', changed: true });
advance(1500); // mid-hold
eq(updateStreetNameHud({ name: 'Palm Ave', id: 'palm', changed: true }), true,
  'second turn re-announces');
eq(announceName.textContent, 'Palm Ave', 'newest street wins');
eq(pending.size, 1, 'old hold timer replaced, not stacked');
advance(1999);
ok(!announce.classList.contains('hud-street-fading'),
  'restarted hold runs a full 2s from the re-trigger');
advance(601);
ok(!announce.classList.contains('hud-street-show'), 're-triggered announcement fades out');

// Null name (off-road): current cleared, announcement cancelled.
updateStreetNameHud({ name: 'Marina Dr', id: 'marina', changed: true });
ok(announce.classList.contains('hud-street-show'), 'announcement up before going off-road');
eq(updateStreetNameHud({ name: null, id: null, changed: true }), false,
  'null name never announces');
eq(getCurrentStreetLabel(), null, 'null name clears map-label current street');
ok(!announce.classList.contains('hud-street-show'), 'null cancels live announcement');
eq(pending.size, 0, 'null clears timers');

// Empty/whitespace names behave as null; missing info is safe.
eq(updateStreetNameHud({ name: '   ', id: null, changed: true }), false, 'blank name = null');
eq(updateStreetNameHud(), false, 'no info = no-op, no throw');
eq(updateStreetNameHud(null), false, 'null info = no-op, no throw');

// Re-entering the same street after off-road announces again.
eq(updateStreetNameHud({ name: 'Marina Dr', id: 'marina', changed: true }), true,
  'same street re-announces after an off-road gap');
advance(2600);

// Name-only identity (id absent): change of name is a change of street.
eq(updateStreetNameHud({ name: 'Seagrape Ln', changed: true }), true, 'name-only change fires');
eq(updateStreetNameHud({ name: 'Seagrape Ln', changed: true }), false, 'name-only repeat suppressed');
advance(2600);

// Fallback DOM build: init against a bare #hud creates the announcement
// (and no pill).
const bareHud = el('hud', [el('hud-bottomleft', [el('hud-zone'), el('hud-map-row')])]);
const bareRoot = el('', [bareHud]);
bareRoot.createElement = (tag) => new El(tag);
bareHud.ownerDocument = bareRoot;
const handle = initStreetNameHud({ root: bareRoot, setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout });
ok(handle.announce && !handle.pill, 'fallback builds announcement only');
eq(bareRoot.querySelector('#hud-street-minimap'), null, 'fallback builds no pill');
ok(bareRoot.querySelector('#hud-street-announce'), 'fallback announcement in tree');
eq(updateStreetNameHud({ name: 'Sunset Blvd', id: 'sunset', changed: true }), true,
  'fallback DOM announces');
eq(handle.announceName.textContent, 'Sunset Blvd', 'fallback announcement text set');
advance(2600);
eq(pending.size, 0, 'all timers drained');

console.log(`streetNameHud: ${checks}/${checks} checks passing`);
