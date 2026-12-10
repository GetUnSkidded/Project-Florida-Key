// Minimap on-road street labels, OSM style (Rev 32 task 95;
// Rev 33 task 97 clash fix): north-up map, fixed world-space
// label layout, world-constant small type, nearby streets
// labelled by class — not just the current street. The clash
// sweep itself lives in minimapLabelClash.test.mjs.
// node tests/minimapLabels.test.mjs
import assert from 'node:assert';
import {
  STREET_LABEL_ANCHORS, STREET_LABEL_LAYOUT, MAX_LABELS,
  abbreviateStreet, shortStreetLabel, labelAngle, labelFontPx,
  selectStreetLabels, drawStreetLabels, setCurrentStreetLabel,
  getCurrentStreetLabel, LABEL_FONT_M, LABEL_PAD_M,
  labelBoxesClash,
} from '../js/ui/minimapLabels.js';
import { createMinimap } from '../js/ui/minimap.js';
import { STREETS } from '../js/data/streetNames.js';
import { TRAFFIC_PATH_LINKS } from '../js/data/trafficPathData.js';

let checks = 0;
const eq = (a, b, m) => { assert.equal(a, b, m); checks++; };
const ok = (v, m) => { assert.ok(v, m); checks++; };
const near = (a, b, eps, m) => { assert.ok(Math.abs(a - b) < eps, m); checks++; };

const W = 496, H = 380, PPM = W / 340; // canvas backing + viewMetres
const view = (x, z, headingRad = 0, extra = {}) =>
  ({ x, z, headingRad, W, H, pxPerMetre: PPM, ...extra });
const snap = (sel) => sel.map((v) =>
  ({ ...v, label: v.a.label, id: v.a.id }));

/* --- anchors + fixed layout: every street labelled, on-road --- */
ok(STREET_LABEL_ANCHORS.length >= 400 &&
   STREET_LABEL_ANCHORS.length <= 700,
  'dense candidate anchors (shift-to-dodge): ' +
  STREET_LABEL_ANCHORS.length);
ok(STREET_LABEL_LAYOUT.length >= 40 &&
   STREET_LABEL_LAYOUT.length < STREET_LABEL_ANCHORS.length,
  'layout decluttered once: ' + STREET_LABEL_LAYOUT.length);
for (const s of STREETS)
  ok(STREET_LABEL_LAYOUT.some((a) => a.id === s.id),
    'street in fixed layout: ' + s.name);
function distToLink(x, z, link) {
  const pts = link[4]; let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}
for (const a of STREET_LABEL_LAYOUT) {
  const street = STREETS.find((s) => s.id === a.id);
  const d = Math.min(...street.links.map((l) =>
    distToLink(a.x, a.z, TRAFFIC_PATH_LINKS[l])));
  ok(d < 0.6, `layout label on centreline: ${a.label} (${d.toFixed(2)}m)`);
  ok(a.label === abbreviateStreet(a.name) ||
     a.label === shortStreetLabel(a.name),
     'layout label abbreviated or short form: ' + a.label);
}
for (let i = 0; i < STREET_LABEL_LAYOUT.length; i++)
  for (let j = i + 1; j < STREET_LABEL_LAYOUT.length; j++) {
    const a = STREET_LABEL_LAYOUT[i], b = STREET_LABEL_LAYOUT[j];
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (a.id === b.id)
      ok(d >= 230, `same-street repeats spaced: ${a.label} ${d.toFixed(0)}m`);
    ok(!labelBoxesClash(a, b),
       `padded label boxes clash-free: ${a.label}/${b.label}`);
  }

/* --- abbreviation (OSM/Google style) --- */
eq(abbreviateStreet('Overseas Highway'), 'Overseas Hwy');
eq(abbreviateStreet('Atlantic Avenue'), 'Atlantic Ave');
eq(abbreviateStreet('Mangrove Shore Drive'), 'Mangrove Shore Dr');
eq(abbreviateStreet('Sunset Boulevard'), 'Sunset Blvd');
eq(abbreviateStreet('Coral Causeway'), 'Coral Causeway');
eq(abbreviateStreet('Marina Way'), 'Marina Way');
eq(shortStreetLabel('Mangrove Shore Drive'), 'Mangrove Dr');
eq(shortStreetLabel('Tradewinds Lane'), 'Tradewinds');
eq(shortStreetLabel('Coral Causeway'), 'Coral Causeway');

/* --- small type, WORLD-constant (Rev 33 root-cause fix):
   Rev 32's 14px floor made labels 1.66x too big in metres on a
   DPR-1 248px canvas and they collided. Font must scale with
   canvas so font/pxPerMetre is the same at every size. --- */
near(labelFontPx(496), 16.9, 0.2, 'font ~16.9px at 496px canvas');
ok(labelFontPx(496) < 22.8 * 0.8, 'at least 20% smaller than Rev30');
near(labelFontPx(248), 8.45, 0.1, 'font ~8.45px at DPR-1 248px canvas');
near(labelFontPx(202), 6.9, 0.1, 'font ~6.9px at screenshot 202px canvas');
for (const W of [160, 202, 248, 331, 496, 744, 992])
  near(labelFontPx(W) / (W / 340), LABEL_FONT_M, 1e-9,
    'font world size constant at canvas ' + W);
ok(LABEL_PAD_M >= 3, 'label clearance padding sane');

/* --- angle flip: never upside-down, heading-independent --- */
for (let road = -Math.PI; road <= Math.PI; road += 0.13) {
  const a = labelAngle(road);
  ok(a > -Math.PI / 2 && a <= Math.PI / 2,
    `label angle readable road=${road} -> ${a}`);
  eq(labelAngle(road, 2.4), a, 'heading does not change label angle');
}
near(labelAngle(0), 0, 1e-6, 'east road: horizontal');
near(labelAngle(Math.PI), 0, 1e-6, 'west-pointing road flips');
near(labelAngle(Math.PI / 2), Math.PI / 2, 1e-6,
  'south road reads top-down');

/* --- north-up transform + stability (the core fix) --- */
setCurrentStreetLabel(null);
const base = snap(selectStreetLabels(view(40, 290, 0)));
for (const h of [Math.PI / 2, Math.PI, -2.1, 5.9]) {
  const s = snap(selectStreetLabels(view(40, 290, h)));
  eq(JSON.stringify(s.map((v) => [v.label, v.sx, v.sy, v.ang])),
     JSON.stringify(base.map((v) => [v.label, v.sx, v.sy, v.ang])),
     'heading ' + h + ' does not move/reselect labels');
}
const panned = snap(selectStreetLabels(view(70, 290, 0)));
const kept = base.filter((v) =>
  panned.some((u) => u.label === v.label &&
    Math.abs(u.sx - (v.sx - 30 * PPM)) < 0.01 &&
    Math.abs(u.sy - v.sy) < 0.01));
ok(kept.length >= base.length - 1,
  `pan 30m keeps labels (${kept.length}/${base.length} persist)`);
const north = STREET_LABEL_LAYOUT.find((a) => a.id === 'overseas-highway');
let sel = snap(selectStreetLabels(view(north.x, north.z + 80, Math.PI)));
let hit = sel.find((v) => v.id === 'overseas-highway');
ok(hit && hit.sy < H / 2 - 60,
  'north road above centre even facing south (north-up)');

/* --- nearby streets labelled, not only the current one --- */
for (const [x, z] of [[40, 290], [170, 550], [320, -620],
                      [-200, 400], [0, 0], [100, 650], [155, 195]]) {
  const s = snap(selectStreetLabels(view(x, z)));
  ok(s.length >= 3 && s.length <= MAX_LABELS,
    `nearby labels at ${x},${z}: ${s.length} (${s.map((v) => v.label)})`);
  ok(new Set(s.map((v) => v.id)).size >= 3,
    'at least 3 distinct nearby streets at ' + x + ',' + z);
}
setCurrentStreetLabel('harbor-street');
eq(getCurrentStreetLabel(), 'harbor-street');
sel = snap(selectStreetLabels(view(40, 290)));
eq(JSON.stringify(sel.map((v) => v.label)),
   JSON.stringify(base.map((v) => v.label)),
   'setting current street does not reselect labels');
hit = sel.find((v) => v.id === 'harbor-street');
ok(!hit || hit.current, 'current flagged when its label is in view');
ok(sel.filter((v) => v.current).length <= 1, 'at most one current');
ok(sel.length >= 4, 'nearby streets still labelled with current set');
setCurrentStreetLabel(null);
ok(snap(selectStreetLabels(view(40, 290))).every((v) => !v.current),
  'clearing current clears emphasis');

/* --- minimap itself is north-up: arrow rotates, N fixed --- */
function fakeMapCtx() {
  const calls = [];
  const noop = () => {};
  return {
    calls, font: '', fillStyle: '', strokeStyle: '', lineWidth: 0,
    textAlign: '', textBaseline: '', lineJoin: '', lineCap: '',
    globalAlpha: 1, imageSmoothingEnabled: true,
    clearRect: noop, save: noop, restore: noop, beginPath: noop,
    roundRect: noop, clip: noop, fillRect: noop, stroke: noop,
    arc: noop, fill: noop, moveTo: noop, lineTo: noop,
    closePath: noop, setTransform: noop, drawImage: noop,
    translate(x, y) { calls.push(['translate', x, y]); },
    rotate(a) { calls.push(['rotate', a]); },
    fillText(t, x, y) { calls.push(['fillText', t, x, y]); },
    strokeText: noop,
  };
}
for (const heading of [0, Math.PI / 2, Math.PI]) {
  const ctx = fakeMapCtx();
  const canvas = { width: W, height: H, getContext: () => ctx };
  createMinimap(canvas).update(40, 290, heading);
  const rots = ctx.calls.filter((c) => c[0] === 'rotate');
  eq(rots.length, 1, 'only the player arrow rotates');
  near(rots[0][1], heading, 1e-9, 'arrow rotated to heading');
  const n = ctx.calls.find((c) => c[0] === 'fillText' && c[1] === 'N');
  ok(n && n[2] === W / 2 && n[3] < 20,
    'N marker fixed top-centre at heading ' + heading);
}

/* --- draw: halo + fill per label, current same size, bold pink --- */
function fakeCtx() {
  const calls = [];
  return {
    calls, font: '', fillStyle: '', strokeStyle: '', lineWidth: 0,
    textAlign: '', textBaseline: '', lineJoin: '',
    save() {}, restore() {},
    translate(x, y) { calls.push(['translate', x, y]); },
    rotate(a) { calls.push(['rotate', a]); },
    strokeText(t, x, y) { calls.push(['stroke', t, this.strokeStyle]); },
    fillText(t, x, y) { calls.push(['fill', t, this.fillStyle, this.font]); },
  };
}
setCurrentStreetLabel('conch-street');
for (const nightFactor of [0, 1]) {
  const ctx = fakeCtx();
  const drawn = drawStreetLabels(ctx, view(40, 290, 0.4, { nightFactor }));
  ok(drawn >= 3, 'draws nearby labels, nightFactor=' + nightFactor);
  const fills = ctx.calls.filter((c) => c[0] === 'fill');
  eq(fills.length, drawn, 'one fill per label');
  eq(ctx.calls.filter((c) => c[0] === 'stroke').length, drawn,
    'one halo stroke per label');
  for (const c of ctx.calls.filter((c) => c[0] === 'rotate'))
    ok(c[1] > -Math.PI / 2 && c[1] <= Math.PI / 2,
      'draw rotation readable');
  const cur = fills.find((c) => c[1] === 'Conch St');
  ok(cur && cur[2] === '#f773a4', 'current street drawn pink');
  ok(cur && /700/.test(cur[3]), 'current street bold');
  const sizes = new Set(fills.map((c) => /([\d.]+)px/.exec(c[3])[1]));
  eq(sizes.size, 1, 'all labels same small size incl. current');
}
setCurrentStreetLabel(null);

/* --- perf smoke: fixed layout cull is per-frame cheap --- */
const t0 = performance.now();
for (let i = 0; i < 10000; i++)
  selectStreetLabels(view(40 + (i % 80), 290, i * 0.01));
const ms = performance.now() - t0;
ok(ms < 500, `10k selections in ${ms.toFixed(0)}ms (<500)`);
console.log(`minimapLabels: ${checks}/${checks} checks passing ` +
  `(${STREET_LABEL_LAYOUT.length} layout labels, ` +
  `10k selects ${ms.toFixed(0)}ms)`);
