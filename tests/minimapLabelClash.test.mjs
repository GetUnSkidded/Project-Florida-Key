// Minimap label clash sweep (Rev 33 task 97). Independent of the
// module's own maths: this file re-derives each label's rendered
// box from Arial-bold advance widths + halo at the shipped zoom
// and asserts, over a whole-map grid of view positions and five
// canvas sizes (screenshot ~202px, DPR-1 1080p 248px, 1440p
// 331px, reference 496px, 744px), that no two visible labels'
// boxes overlap. Rev 32 failed this at every size below 496px
// (14px font floor vs 496px layout assumption).
// node tests/minimapLabelClash.test.mjs
import assert from 'node:assert';
import {
  STREET_LABEL_LAYOUT, MAX_LABELS, LABEL_FONT_M, labelFontPx,
  abbreviateStreet,
  selectStreetLabels, setCurrentStreetLabel,
} from '../js/ui/minimapLabels.js';
import { STREETS } from '../js/data/streetNames.js';

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };

/* Arial bold advances (em) — widest the font stack renders. */
const EM = {
  a: .556, b: .611, c: .556, d: .611, e: .556, f: .333, g: .611,
  h: .611, i: .278, j: .278, k: .556, l: .278, m: .889, n: .611,
  o: .611, p: .611, q: .611, r: .389, s: .556, t: .333, u: .611,
  v: .556, w: .778, x: .556, y: .556, z: .500,
  A: .722, B: .722, C: .722, D: .722, E: .667, F: .611, G: .778,
  H: .722, I: .278, J: .556, K: .722, L: .611, M: .833, N: .722,
  O: .778, P: .667, Q: .778, R: .722, S: .667, T: .611, U: .722,
  V: .667, W: .944, X: .667, Y: .667, Z: .611, ' ': .278,
};
const emOf = (s) => [...s].reduce((t, c) => t + (EM[c] ?? 0.6), 0) * 1.02;
/* Rendered halo box in world metres (no layout padding). */
const boxOf = (a) => ({
  w: emOf(a.label) * LABEL_FONT_M + LABEL_FONT_M * 0.28,
  h: LABEL_FONT_M * 1.28,
});
/* SAT separation: >0 = clear gap along best axis, <=0 = overlap. */
function satGap(a, b) {
  const A = boxOf(a), B = boxOf(b);
  const ca = Math.cos(a.ang), sa = Math.sin(a.ang);
  const cb = Math.cos(b.ang), sb = Math.sin(b.ang);
  let best = -Infinity;
  for (const [ax, ay] of [[ca, sa], [-sa, ca], [cb, sb], [-sb, cb]]) {
    const ra = (Math.abs(ca * ax + sa * ay) * A.w +
                Math.abs(-sa * ax + ca * ay) * A.h) / 2;
    const rb = (Math.abs(cb * ax + sb * ay) * B.w +
                Math.abs(-sb * ax + cb * ay) * B.h) / 2;
    best = Math.max(best,
      Math.abs((b.x - a.x) * ax + (b.z - a.z) * ay) - ra - rb);
  }
  return best;
}

/* --- coverage: every street labelled somewhere, counts sane --- */
const counts = {};
for (const a of STREET_LABEL_LAYOUT) counts[a.id] = (counts[a.id] ?? 0) + 1;
for (const s of STREETS)
  ok(counts[s.id] >= 1, `street labelled on full map: ${s.name}`);
ok(STREET_LABEL_LAYOUT.length >= 44 && STREET_LABEL_LAYOUT.length <= 54,
  'layout label count: ' + STREET_LABEL_LAYOUT.length);
const shorts = STREET_LABEL_LAYOUT.filter(
  (a) => a.label !== abbreviateStreet(a.name));
ok(shorts.length <= 2,
  'at most 2 short-form labels: ' + shorts.map((a) => a.label));

/* --- global layout: min pairwise halo-box gap --- */
let minGap = Infinity, minPair = '';
for (let i = 0; i < STREET_LABEL_LAYOUT.length; i++)
  for (let j = i + 1; j < STREET_LABEL_LAYOUT.length; j++) {
    const g = satGap(STREET_LABEL_LAYOUT[i], STREET_LABEL_LAYOUT[j]);
    if (g < minGap) {
      minGap = g;
      minPair = STREET_LABEL_LAYOUT[i].label + ' / ' +
                STREET_LABEL_LAYOUT[j].label;
    }
  }
ok(minGap >= 2.5,
  `min halo-box gap ${minGap.toFixed(2)}m (${minPair}) >= 2.5m`);

/* --- whole-map sweep at five canvas sizes --- */
const SIZES = [202, 248, 331, 496, 744];
let views = 0, maxInView = 0, totalShown = 0;
for (const W of SIZES) {
  const H = Math.round(W * 190 / 248), ppm = W / 340;
  ok(Math.abs(labelFontPx(W) / ppm - LABEL_FONT_M) < 1e-9,
    'font world size constant at canvas ' + W);
  for (let x = -520; x <= 520; x += 10)
    for (let z = -820; z <= 820; z += 10) {
      const sel = selectStreetLabels({ x, z, W, H, pxPerMetre: ppm });
      views++; totalShown += sel.length;
      maxInView = Math.max(maxInView, sel.length);
      assert.ok(sel.length <= MAX_LABELS,
        `label cap at ${x},${z} W=${W}`);
      for (const v of sel)
        assert.ok(v.sx >= 0 && v.sx <= W && v.sy >= 0 && v.sy <= H,
          `centre in view (no rim fragment): ${v.a.label} @${x},${z}`);
      for (let i = 0; i < sel.length; i++)
        for (let j = i + 1; j < sel.length; j++)
          assert.ok(satGap(sel[i].a, sel[j].a) > 0,
            `clash ${sel[i].a.label}/${sel[j].a.label} @${x},${z} W=${W}`);
      checks++;
    }
}
ok(maxInView <= 8, 'max labels in any view: ' + maxInView);
ok(totalShown / views >= 1.5,
  'mean labels/view over map: ' + (totalShown / views).toFixed(2));

/* --- screenshot area + downtown density --- */
const view = (x, z, W = 202) =>
  ({ x, z, W, H: Math.round(W * 190 / 248), pxPerMetre: W / 340 });
const shot = selectStreetLabels(view(155, 195)).map((v) => v.a.label);
for (const name of ['Coral Causeway', 'Conch St', 'Harbor St'])
  ok(shot.includes(name), 'screenshot area shows ' + name + ': ' + shot);
ok(new Set(shot).size === shot.length,
  'no duplicate street in screenshot view: ' + shot);
const downtown = selectStreetLabels(view(40, 290, 248));
ok(new Set(downtown.map((v) => v.a.id)).size >= 4,
  'downtown distinct streets: ' + downtown.map((v) => v.a.label));

/* --- heading invariance + current street never displaces --- */
setCurrentStreetLabel(null);
for (const [x, z] of [[155, 195], [40, 290], [320, -620], [0, 0]]) {
  const base = selectStreetLabels(view(x, z, 248))
    .map((v) => [v.a.label, v.sx, v.sy, v.ang]);
  for (const headingRad of [1.2, Math.PI, -2.7]) {
    const s = selectStreetLabels({ ...view(x, z, 248), headingRad })
      .map((v) => [v.a.label, v.sx, v.sy, v.ang]);
    ok(JSON.stringify(s) === JSON.stringify(base),
      `heading-invariant at ${x},${z}`);
  }
  setCurrentStreetLabel('conch-street');
  const cur = selectStreetLabels(view(x, z, 248));
  ok(JSON.stringify(cur.map((v) => [v.a.label, v.sx, v.sy])) ===
     JSON.stringify(base.map(([l, sx, sy]) => [l, sx, sy])),
     `current street displaces nothing at ${x},${z}`);
  ok(cur.filter((v) => v.current).length <= 1,
    'at most one current label at ' + x + ',' + z);
  setCurrentStreetLabel(null);
}

console.log(`minimapLabelClash: ${checks}/${checks} checks passing ` +
  `(${STREET_LABEL_LAYOUT.length} labels, ${views} swept views ` +
  `across ${SIZES.length} canvas sizes, min gap ${minGap.toFixed(2)}m ` +
  `(${minPair}), max ${maxInView}/view, mean ` +
  `${(totalShown / views).toFixed(2)}/view)`);
