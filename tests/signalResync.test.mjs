/* Signal resync sweep (73, left-first 80): every head on
   an approach shows its movement phase at every instant —
   far-left poleMount + arrow = turn (red circles), arm
   through + far-right pole = through (blue circles);
   protected left green alone first, then through alone.
   Builds the real furniture (stub THREE, kit fetch fails
   soft) over the real registry/controllers.
   Run: node tests/signalResync.test.mjs (artifact root). */
import { createTrafficSignals } from '../js/systems/trafficSignals.js';
import { createTrafficFurniture } from '../js/systems/trafficFurniture.js';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}

/* minimal THREE stub: furniture only needs instancing math */
class V3 { set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
class Euler { set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
class Quat { setFromEuler() { return this; } identity() { return this; } }
class M4 { compose() { return this; } }
class Color { setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } }
class Group {
  constructor() { this.children = []; }
  add(c) { this.children.push(c); }
  removeFromParent() {}
}
class InstancedMesh {
  constructor(geo, mat, count) {
    this.count = count; this.instanceMatrix = { needsUpdate: false };
    this.instanceColor = null; this.colors = [];
  }
  setMatrixAt() {}
  setColorAt(i, c) {
    this.colors[i] = [c.r, c.g, c.b];
    if (!this.instanceColor) this.instanceColor = { needsUpdate: false };
  }
}
const THREE = {
  Group, InstancedMesh, Matrix4: M4, Quaternion: Quat, Vector3: V3,
  Euler, Color,
  CircleGeometry: class {}, PlaneGeometry: class {},
  CylinderGeometry: class {}, BoxGeometry: class {},
  MeshBasicMaterial: class {}, MeshStandardMaterial: class {},
  AdditiveBlending: 2, DoubleSide: 2, SRGBColorSpace: 'srgb'
};

const signals = createTrafficSignals();
const furn = await createTrafficFurniture({
  THREE, signals, deckAt: () => null, kitUrl: 'missing-kit.glb' });
const heads = furn.heads;
console.log('counts', furn.counts);
ok(heads.length === 232, '232 heads built', '' + heads.length);
ok(furn.counts.turnHeads === 63, '63 primary arrow heads');
ok(furn.counts.turnClassHeads === 111,
  '111 turn-class heads (63 arrow + 48 far-left repeaters)');
ok(heads.filter(h => h.movement === 'through').length === 121,
  '121 through heads (63 arm + 58 far-right pole)');
ok(furn.counts.arrowLenses === 189, '189 arrow lenses');

/* per approach: exactly 1 arrow; 4-way = 2 turn + 2 through
   (screenshot circles), T mastLong = 1 turn + 2 through,
   T stem mastShort = 1 turn (arrow pole) + 1 through */
let shapeOk = true;
const byApproach = new Map();
for (const h of heads) {
  const k = h.inter.id + ':' + h.app.index;
  if (!byApproach.has(k)) byApproach.set(k, []);
  byApproach.get(k).push(h);
}
ok(byApproach.size === 63, '63 signal approaches have heads');
for (const list of byApproach.values()) {
  const turn = list.filter(h => h.movement === 'turn').length;
  const thr = list.filter(h => h.movement === 'through').length;
  const kinds = new Set(list.map(h => h.kind));
  if (list.filter(h => h.arrow).length !== 1) shapeOk = false;
  if (kinds.has('poleMount') && !(turn === 2 && thr === 2)) shapeOk = false;
  if (!kinds.has('poleMount') && kinds.has('mastLong') &&
      !(turn === 1 && thr === 2)) shapeOk = false;
  if (kinds.has('mastShort') && !(turn === 1 && thr === 1)) shapeOk = false;
}
ok(shapeOk, 'head classes per approach match screenshot circles');

/* THE sweep: 200 s at 0.1 s through real furniture update;
   at every instant every turn-class head on an approach
   equals movements.left, through head equals
   movements.through, and same-class heads never disagree
   (no head lagging a stage / frame). */
let violations = 0, transitions = 0, prevKey = '';
let sawScreenshotState = 0, sawTurnFirst = 0, sawTurnYellow = 0, sawThroughOnly = 0;
for (let step = 0; step < 2000; step++) {
  furn.update(0.1, null, 1);
  let key = '';
  for (const [k, list] of byApproach) {
    const st = signals.getState(list[0].inter.id, list[0].app.index);
    const turnPhases = new Set(), thrPhases = new Set();
    for (const h of list) {
      const want = h.movement === 'turn'
        ? st.movements.left.phase : st.movements.through.phase;
      if (h.phase !== want) violations++;
      (h.movement === 'turn' ? turnPhases : thrPhases).add(h.phase);
    }
    if (turnPhases.size !== 1 || thrPhases.size !== 1) violations++;
    key += [...turnPhases][0][0] + [...thrPhases][0][0];
    /* through yellow => turn heads red, blue heads yellow */
    if (st.movements.through.phase === 'yellow') {
      sawScreenshotState++;
      for (const h of list) {
        if (h.movement === 'turn' && h.phase !== 'red') violations++;
        if (h.movement === 'through' && h.phase !== 'yellow') violations++;
      }
    }
    if (st.movements.left.phase !== 'red' &&
        st.movements.through.phase !== 'red') violations++;
    if (st.movements.left.phase === 'green' &&
        st.movements.through.phase === 'red') sawTurnFirst++;
    if (st.movements.left.phase === 'red' &&
        st.movements.through.phase === 'green') sawThroughOnly++;
    if (st.movements.left.phase === 'yellow') {
      sawTurnYellow++;
      for (const h of list) {
        if (h.movement === 'turn' && h.phase !== 'yellow') violations++;
        if (h.movement === 'through' && h.phase !== 'red') violations++;
      }
    }
  }
  if (key !== prevKey) { transitions++; prevKey = key; }
}
ok(violations === 0,
  'all 232 heads synced to movement phase every instant (200 s sweep)',
  '' + violations);
ok(transitions > 100, 'sweep covered many phase transitions',
  '' + transitions);
ok(sawScreenshotState > 0 && sawTurnFirst > 0 &&
   sawTurnYellow > 0 && sawThroughOnly > 0,
  'sweep hit turn-first, turn-yellow, through-only, through-yellow',
  sawTurnFirst + '/' + sawTurnYellow + '/' +
  sawThroughOnly + '/' + sawScreenshotState);

console.log(`\nsignalResync: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
