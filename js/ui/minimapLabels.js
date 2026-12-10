// minimapLabels.js — street names ON the minimap roads, OSM
// style (Rev 32 north-up; Rev 33 task 97 clash fix). The
// lower-right announcement in streetNameHud.js is unchanged.
//
// Root cause: Rev 32's 14 backing-px font floor vs a layout
// assuming the 496 px canvas — on a DPR-1 1080p PC (~248 px
// canvas) labels rendered 1.66x larger in world metres than the
// declutter maths (2.0x at the screenshot's ~202 px) and
// collided. Type is now a fixed WORLD size (LABEL_FONT_M at any
// canvas/DPR/zoom) and the one-time layout uses true oriented
// boxes (Arial-bold char widths + halo + padding, SAT) instead
// of centreline endpoint distance, which ignored box height and
// missed interior crossings. Repeats >=230 m apart; a label is
// culled once its centre leaves the view (no rim fragments).
// Layout computed ONCE; per frame transform+cull only, no
// reselection/heading/current-street displacement — no swimming.
// Coords match minimap.js: x = east, z = south; rotation flipped
// by PI when needed so text is never upside-down.

import { STREETS } from '../data/streetNames.js';
import { TRAFFIC_PATH_LINKS } from '../data/trafficPathData.js';

export const MAX_LABELS = 12; // safety cap; layout declutters below this
export const LABEL_FONT_M = 11.6; // font size in world metres (knob)
export const LABEL_PAD_M = 4;     // min gap between label halo boxes
const ANCHOR_STEP = 20;      // m between candidate anchors along a link
const ANCHOR_END = 30;       // keep anchors this far from junctions
const SAME_STREET_MIN = 230; // m between repeats of one street's label
const CHORD_HALF = 30;       // m each way for the road-angle chord
const VIEW_M = 340;          // shipped minimap width in metres

/* Road-class priority, then street length. Layout-time only. */
const TIER = {
  'overseas-highway': 100, 'atlantic-avenue': 95,
  'coral-causeway': 90, 'palm-avenue': 85, 'conch-street': 80,
  'flagler-avenue': 78, 'mangrove-shore-drive': 75,
  'sunset-boulevard': 70,
};

/** Google-style suffix abbreviation (tested). */
export function abbreviateStreet(name) {
  return String(name)
    .replace(/\bHighway$/, 'Hwy').replace(/\bAvenue$/, 'Ave')
    .replace(/\bBoulevard$/, 'Blvd').replace(/\bDrive$/, 'Dr')
    .replace(/\bStreet$/, 'St').replace(/\bRoad$/, 'Rd')
    .replace(/\bLane$/, 'Ln').replace(/\bCourt$/, 'Ct');
}

/** Shorter fallback (tested), used only when a street's full
 *  label fits nowhere clash-free: drop middle word / Ln-type suffix. */
export function shortStreetLabel(name) {
  const parts = abbreviateStreet(name).split(' ');
  if (parts.length >= 3) return parts[0] + ' ' + parts.at(-1);
  if (parts.length === 2 &&
      ['Ln', 'Ct', 'Alley', 'Way'].includes(parts[1])) return parts[0];
  return parts.join(' ');
}

/** Canvas rotation for a road angle atan2(dz,dx) (tested):
 *  always in (-PI/2, PI/2], never upside-down. Heading ignored. */
export function labelAngle(worldAngle) {
  let a = worldAngle;
  a = Math.atan2(Math.sin(a), Math.cos(a)); // wrap to (-PI, PI]
  if (a > Math.PI / 2) a -= Math.PI;
  else if (a <= -Math.PI / 2) a += Math.PI;
  return a;
}

/* Arial BOLD advance widths (em) — widest the font stack
   ("Arial Narrow", Arial) renders; the screenshot measures
   ~0.52 em/char (Arial, not Narrow) and current street is bold.
   +2% safety, so layout boxes never under-measure glyphs. */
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
export function textWidthEm(label) {
  let em = 0;
  for (const ch of String(label)) em += EM[ch] ?? 0.6;
  return em * 1.02;
}
/* Oriented box (world m) a label occupies incl. halo stroke
   (0.28em) and LABEL_PAD_M clearance shared with its neighbour. */
function boxOf(label) {
  return {
    w: textWidthEm(label) * LABEL_FONT_M + LABEL_FONT_M * 0.28 +
       LABEL_PAD_M,
    h: LABEL_FONT_M * 1.28 + LABEL_PAD_M,
  };
}
/** True iff two placed labels' padded oriented boxes overlap
 *  (separating-axis test on both boxes' axes). Exported for tests. */
export function labelBoxesClash(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (dx * dx + dz * dz > 40000) return false; // >200 m: cannot touch
  const ca = Math.cos(a.ang), sa = Math.sin(a.ang);
  const cb = Math.cos(b.ang), sb = Math.sin(b.ang);
  for (const [ax, ay] of [[ca, sa], [-sa, ca], [cb, sb], [-sb, cb]]) {
    const ra = (Math.abs(ca * ax + sa * ay) * a.boxW +
                Math.abs(-sa * ax + ca * ay) * a.boxH) / 2;
    const rb = (Math.abs(cb * ax + sb * ay) * b.boxW +
                Math.abs(-sb * ax + cb * ay) * b.boxH) / 2;
    if (Math.abs(dx * ax + dz * ay) >= ra + rb) return false;
  }
  return true;
}

/* ---- anchor precompute (once) ---------------------------------- */
function polyline(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0],
                                     pts[i][1] - pts[i - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] };
}
function pointAt(pl, s) {
  s = Math.max(0, Math.min(pl.len, s));
  let i = 1;
  while (i < pl.cum.length - 1 && pl.cum[i] < s) i++;
  const seg = pl.cum[i] - pl.cum[i - 1] || 1;
  const t = (s - pl.cum[i - 1]) / seg;
  const a = pl.pts[i - 1], b = pl.pts[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

const anchors = [];
const streetPriority = new Map();
for (const street of STREETS) {
  const pls = street.links.map((l) => polyline(TRAFFIC_PATH_LINKS[l][4]));
  const total = pls.reduce((sum, pl) => sum + pl.len, 0);
  const priority = TIER[street.id] ?? Math.min(65, 40 + total / 50);
  streetPriority.set(street.id, priority);
  const label = abbreviateStreet(street.name);
  for (const pl of pls) {
    /* Dense candidates so layout can SHIFT a label along its
       road to dodge a clash; short links also get 30%/70% spots. */
    const spots = new Set([pl.len / 2]);
    for (let s = ANCHOR_END; s <= pl.len - ANCHOR_END; s += ANCHOR_STEP)
      spots.add(s);
    if (pl.len < 120) { spots.add(pl.len * 0.3); spots.add(pl.len * 0.7); }
    for (const s of spots) {
      const [x, z] = pointAt(pl, s);
      const [ax, az] = pointAt(pl, s - CHORD_HALF);
      const [bx, bz] = pointAt(pl, s + CHORD_HALF);
      const arc = Math.min(pl.len, s + CHORD_HALF) -
                  Math.max(0, s - CHORD_HALF);
      const chord = Math.hypot(bx - ax, bz - az);
      const angle = Math.atan2(bz - az, bx - ax);
      anchors.push({
        id: street.id, name: street.name, label,
        shortLabel: shortStreetLabel(street.name),
        x, z, angle, ang: labelAngle(angle),
        straight: arc > 0 ? chord / arc : 1,
        priority, estW: 0, estFont: 0,
      });
    }
  }
}
export const STREET_LABEL_ANCHORS = anchors;

/* ---- fixed world-space layout (once, OSM tile-style) ----------- */
/* Phase A: one label per street (arterials first, straightest
   clash-free anchor; short form before giving up). Phase B:
   repeats by priority, >=SAME_STREET_MIN apart. Every placed
   pair has >=LABEL_PAD_M clear between halo boxes, so ANY
   visible subset is clash-free at the shipped zoom. */
const score = (a) => a.priority + a.straight * 12;
const layout = [];
function tryPlace(a, label) {
  const box = boxOf(label);
  const entry = { ...a, label, boxW: box.w, boxH: box.h,
                  em: textWidthEm(label) };
  for (const u of layout) if (labelBoxesClash(entry, u)) return false;
  layout.push(entry);
  return true;
}
const byScore = (p, q) => score(q) - score(p);
for (const street of [...STREETS].sort((p, q) =>
    streetPriority.get(q.id) - streetPriority.get(p.id))) {
  const cands = anchors.filter((a) => a.id === street.id).sort(byScore);
  let placed = false;
  for (const a of cands) if (tryPlace(a, a.label)) { placed = true; break; }
  if (!placed)
    for (const a of cands)
      if (a.shortLabel !== a.label && tryPlace(a, a.shortLabel)) break;
}
for (const a of [...anchors].sort(byScore)) {
  if (layout.some((u) => u.id === a.id &&
      Math.hypot(u.x - a.x, u.z - a.z) < SAME_STREET_MIN)) continue;
  tryPlace(a, a.label);
}
/** The fixed label set drawn on the minimap (world space). */
export const STREET_LABEL_LAYOUT = layout;

/* ---- current street (fed by streetNameHud, read by minimap) ---- */
let currentKey = null; // street id (name also accepted)
export function setCurrentStreetLabel(idOrName) {
  currentKey = idOrName || null;
  return currentKey;
}
export function getCurrentStreetLabel() { return currentKey; }
const isCurrent = (a) => currentKey !== null &&
  (a.id === currentKey || a.name === currentKey);

/* ---- per-frame selection (scratch reused, no allocation) ------- */
const visible = [];   // {a, sx, sy, ang, w, score, current}
const accepted = [];
for (let i = 0; i < 64; i++)
  visible.push({ a: null, sx: 0, sy: 0, ang: 0, w: 0, score: 0, current: false });

/** Font backing px at the shipped 340 m view: strictly
 *  proportional (16.9 @496, 8.45 @248, 6.9 @202) so world size
 *  and the clash guarantee hold at every canvas size/DPR. */
export function labelFontPx(canvasW) {
  return canvasW * LABEL_FONT_M / VIEW_M;
}
function fontPxFor(view) {
  return view.pxPerMetre > 0 ? view.pxPerMetre * LABEL_FONT_M
                             : labelFontPx(view.W);
}
/** Labels to draw: fixed layout, north-up transformed, culled
 *  to centres inside the view. No scoring/heading/current boost.
 *  Returns a REUSED array of {a, sx, sy, ang, w, current}. */
export function selectStreetLabels(view) {
  const { x, z, W, H, pxPerMetre } = view;
  const maxLabels = view.maxLabels ?? MAX_LABELS;
  const fontPx = fontPxFor(view);
  let n = 0;
  for (const a of layout) {
    const sx = W / 2 + (a.x - x) * pxPerMetre;
    const sy = H / 2 + (a.z - z) * pxPerMetre;
    if (sx < 0 || sx > W || sy < 0 || sy > H) continue;
    const w = a.em * fontPx;
    if (n >= visible.length || n >= maxLabels) break;
    const v = visible[n++];
    v.a = a; v.sx = sx; v.sy = sy; v.w = w;
    v.current = isCurrent(a); v.ang = a.ang; v.score = a.priority;
  }
  accepted.length = 0;
  for (let i = 0; i < n; i++) accepted.push(visible[i]);
  return accepted;
}

/* ---- drawing: day dark-on-pale halo, night pale-on-dark;
   colours cached per dusk step (no per-frame strings) ------- */
let colourStep = -1, fillDay = '', haloDay = '';
function labelColours(nightFactor) {
  const step = Math.round(Math.max(0, Math.min(1, nightFactor)) * 20);
  if (step !== colourStep) {
    colourStep = step;
    const t = step / 20, mix = (d, n) => Math.round(d + (n - d) * t);
    fillDay = `rgb(${mix(46, 232)},${mix(58, 238)},${mix(52, 244)})`;
    haloDay = `rgba(${mix(244, 8)},${mix(241, 14)},${mix(232, 20)},` +
      `${(0.88 + 0.1 * t).toFixed(2)})`;
  }
  return [fillDay, haloDay];
}

/** Draw selected labels (caller: rounded clip + identity
 *  transform). view as selectStreetLabels plus nightFactor. */
export function drawStreetLabels(ctx, view) {
  const labels = selectStreetLabels(view);
  if (!labels.length) return 0;
  const fontPx = fontPxFor(view);
  const [fill, halo] = labelColours(view.nightFactor ?? 0);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const v of labels) {
    /* Current street: same small size, subtly emphasised (bold
       pink) — it must not dominate or displace nearby labels. */
    ctx.font = `${v.current ? 700 : 600} ${fontPx}px ` +
      '"Arial Narrow", Arial, sans-serif';
    ctx.save();
    ctx.translate(v.sx, v.sy);
    ctx.rotate(v.ang);
    ctx.strokeStyle = v.current ? 'rgba(8,12,16,0.82)' : halo;
    ctx.lineWidth = fontPx * 0.28;
    ctx.strokeText(v.a.label, 0, 0);
    ctx.fillStyle = v.current ? '#f773a4' : fill;
    ctx.fillText(v.a.label, 0, 0);
    ctx.restore();
  }
  ctx.restore();
  return labels.length;
}
