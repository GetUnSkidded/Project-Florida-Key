// Smooth radio carousel + tuning static (staging 31).
// Run: node tests/radioCarousel.test.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { carouselDelta, carouselScalePlan, RADIO_CAROUSEL_MS, RADIO_CURRENT_SCALE } from '../js/ui/hud.js';
import { createRadioStatic, RADIO_STATIC_URL, RADIO_STATIC_VOLUME,
  RADIO_STATIC_DUCK_MS, RADIO_STATIC_DUCK_FACTOR } from '../js/systems/radioStatic.js';

// --- carousel delta: direction-agnostic, wrap = one step (n=15 incl off) ---
assert.equal(carouselDelta(null, 3, 15), 0, 'first show: no slide');
assert.equal(carouselDelta(3, 4, 15), 1, 'next: +1 (icons slide left)');
assert.equal(carouselDelta(4, 3, 15), -1, 'prev: -1 (icons slide right)');
assert.equal(carouselDelta(13, 14, 15), 1, 'last station -> off slot: +1');
assert.equal(carouselDelta(14, 0, 15), 1, 'off slot -> first: +1 wrap, no strip jump');
assert.equal(carouselDelta(0, 14, 15), -1, 'first -> off slot: -1 wrap');
assert.equal(carouselDelta(14, 13, 15), -1, 'off -> last: -1');
assert.equal(carouselDelta(5, 5, 15), 0, 'same station (refresh): no slide');
assert.ok(Math.abs(carouselDelta(14, 7, 15)) <= 7, 'far jump bounded by half cycle');
assert.ok(RADIO_CAROUSEL_MS >= 250 && RADIO_CAROUSEL_MS <= 350, 'tween 250-350ms');

// --- icon SIZE tween plan: every transition, not just Radio Off ---
// Regression (Rev 17): track rebuilt via innerHTML, so CSS transition
// never fired for arriving station icons; WAAPI plan must grow the
// arriving icon and shrink the leaving one for station->station too.
const slotsFor = (cur, n = 15) => [-3,-2,-1,0,1,2,3].map((off) => ({ off, index: (cur + off + n * 3) % n }));
const planAt = (plan, off) => plan.find((x) => x.off === off);
for (const [prev, next, label] of [
  [3, 4, 'station->station next'], [4, 3, 'station->station prev'],
  [13, 14, 'last station->off'], [14, 0, 'off->first wrap'],
  [0, 14, 'first->off wrap'], [14, 13, 'off->last station'],
]) {
  const d = carouselDelta(prev, next, 15);
  const plan = carouselScalePlan(slotsFor(next), d);
  assert.deepEqual([planAt(plan, 0).from, planAt(plan, 0).to], [1, RADIO_CURRENT_SCALE],
    `${label}: arriving icon grows 1 -> ${RADIO_CURRENT_SCALE}`);
  assert.deepEqual([planAt(plan, -d).from, planAt(plan, -d).to], [RADIO_CURRENT_SCALE, 1],
    `${label}: leaving icon shrinks ${RADIO_CURRENT_SCALE} -> 1`);
  for (const x of plan) if (x.off !== 0 && x.off !== -d)
    assert.deepEqual([x.from, x.to], [1, 1], `${label}: neighbour off=${x.off} steady`);
}
// Mid-tween retarget: captured visual scales win (no snap on rapid scroll).
{
  const captured = new Map([[4, 1.22], [3, 1.23]]); // halfway through 3->4
  const plan = carouselScalePlan(slotsFor(5), 1, captured);
  assert.equal(planAt(plan, -1).from, 1.22, 'retarget: leaving icon continues from captured scale');
  assert.equal(planAt(plan, -2).from, 1.23, 'retarget: older icon continues shrinking from captured scale');
  assert.deepEqual([planAt(plan, 0).from, planAt(plan, 0).to], [1, RADIO_CURRENT_SCALE],
    'retarget: new arrival still grows');
}

// --- static SFX: retrigger rewinds, mute gates, failures swallowed ---
let plays = 0, pauses = 0;
class FakeAudio {
  constructor(url) { this.url = url; this.currentTime = 9; this.duration = 0.48; }
  play() { plays += 1; return Promise.resolve(); }
  pause() { pauses += 1; }
  load() {}
}
const sfx = createRadioStatic({ AudioCtor: FakeAudio });
assert.equal(sfx.play(), true);
assert.equal(plays, 1);
sfx.play(); sfx.play(); // rapid scroll: continuous loop bed, never stacked/restarted
assert.equal(plays, 1, 'already looping: no restart, no stack');
assert.equal(sfx.playing, true, 'static looping');
assert.equal(sfx.durationSec, 0.48, 'duration exposed for dramatic minimum');
sfx.stop(0);
assert.equal(sfx.playing, false, 'stop halts the loop');
sfx.setMuted(true);
assert.equal(sfx.play(), false, 'muted: no burst');
assert.equal(plays, 1, 'muted: element untouched');
sfx.setMuted(false);
assert.equal(sfx.play(), true, 'unmute restores');
const broken = createRadioStatic({ AudioCtor: class { play() { throw new Error('nope'); } pause() {} } });
assert.equal(broken.play(), false, 'audio failure swallowed');
assert.ok(RADIO_STATIC_URL.startsWith('assets/audio/'), 'asset served from assets/');
// Rev19: static was inaudible (asset RMS -28.3 dBFS at volume 0.85).
// Asset re-normalised to RMS -17.5 / peak -4.4 dBFS (tools/make-static.py
// in staging 45) and element volume is full; stream ducks under the burst.
// Rev28 (staging 77): element fallback matched to the WebAudio tune gain.
// Rev29 (staging 81): user still found it way too loud — quartered.
assert.equal(RADIO_STATIC_VOLUME, 0.1625, 'static element volume = quarter of Rev28 0.65');
assert.ok(RADIO_STATIC_DUCK_MS >= 300 && RADIO_STATIC_DUCK_MS <= 800, 'duck spans the burst');
assert.ok(RADIO_STATIC_DUCK_FACTOR > 0 && RADIO_STATIC_DUCK_FACTOR < 0.6, 'duck dips stream hard');

// --- wiring present in staged sources ---
const root = new URL('../', import.meta.url);
const hud = readFileSync(new URL('js/ui/hud.js', root), 'utf8');
const main = readFileSync(new URL('js/main.js', root), 'utf8')
  + readFileSync(new URL('js/systems/radioWiring.js', root), 'utf8'); /* Rev18 split */
const css = readFileSync(new URL('assets/css/styles.css', root), 'utf8');
assert.ok(hud.includes('hud-radio-track') && hud.includes('track.animate'), 'WAAPI track tween');
assert.ok(hud.includes('curT + delta * slotW'), 'mid-tween retarget from visual offset');
assert.ok(css.includes('.hud-radio-track') && css.includes('hud-radio-name-in'), 'carousel CSS');
assert.ok(hud.includes('carouselScalePlan(slots, delta, capturedScales)'), 'scale plan wired into setRadioStrip');
assert.ok(hud.includes('child.animate(') && hud.includes('scale(${from})'), 'WAAPI scale keyframes on slot span');
assert.ok(!css.includes('hud-radio-shrink'), 'no CSS shrink keyframe fighting WAAPI scale');
assert.ok(!/\.hud-radio-current (img|svg)[^{]*\{[^}]*transform: scale/.test(css),
  'no settled CSS icon scale (span inline scale is the single owner)');
assert.ok(main.includes('createTuningSequence'), 'tuning sequence wired');
assert.ok(main.includes("tuning.tune(index,{dramatic:!meta||meta.origin!=='auto'})"),
  'user tunes dramatic, auto-skip no minimum');
assert.ok(main.includes("info.state==='playing')tuning.connected(info.index)"),
  'static loops until stream actually playing');
assert.ok(main.includes('tuning.cancel()'), 'off/mute cancels tuning');
assert.ok(main.includes('radioStatic.setMuted(muted)'), 'single N mute owns static');

// --- Rev18: NO reduced-motion gating anywhere in the UI system ---
// User saw no tweens and directed disabling motion-setting respect.
// Grep proof over shipped UI sources (string built by concat so this
// test file itself does not trip a naive repo grep).
const motionGate = 'prefers-' + 'reduced-motion';
assert.ok(!hud.includes(motionGate) && !css.includes(motionGate),
  'no motion-setting media query in hud.js or styles.css');
assert.ok(!hud.includes('reduced' + 'Motion') && !hud.includes('match' + 'Media'),
  'no motion-setting check function in hud.js');
assert.ok(hud.includes('keepTrack'), 'same-index re-announce keeps track (no rebuild cancelling tween)');
assert.ok(hud.includes("fill: 'both'"), 'WAAPI tweens fill both (from-value held)');
assert.ok(hud.includes('radioAnim !== anim'), 'stale onfinish cannot clear newer tween');

console.log('radioCarousel: all checks passing');
