/* Signal light-emission pool tests.
   Run: node tests/signalLights.test.mjs (artifact root). */
import { SIGNAL_LIGHTS, SIGNAL_LIGHT_COLOURS, signalLightIntensity,
  clusterSignalHeads, chooseSignalClusters, createSignalLights }
  from '../js/systems/signalLights.js';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

/* intensity: day subtle, night strong, phase scale */
ok(near(signalLightIntensity(0, 'red'), 5), 'day intensity 5');
ok(near(signalLightIntensity(1, 'red'), 82), 'night red 82 (Rev26)');
ok(signalLightIntensity(1, 'yellow') > signalLightIntensity(1, 'red'),
  'yellow strongest');
ok(signalLightIntensity(1, 'green') < signalLightIntensity(1, 'red'),
  'green slightly softer');
ok(signalLightIntensity(0.5, 'red') > 5 &&
   signalLightIntensity(0.5, 'red') < 82, 'dusk interpolates');

/* clustering: one per approach movement, highest head wins */
function head(id, app, x, y, z, fx = 0, fz = 1) {
  return { inter: { id, y: 1.6 }, app: { index: app },
    x, y, z, fx, fz };
}
const heads = [
  head('T1', 0, 0, 5.8, 0), head('T1', 0, -4, 5.9, 0),
  head('T1', 0, 9, 3.2, 0),               /* pole head, lower */
  head('T1', 1, 20, 5.8, 20, 1, 0),
  head('T2', 0, 200, 5.8, 0)
];
const clusters = clusterSignalHeads(heads);
ok(clusters.length === 3, 'movement clustering (no movement = through)', '' + clusters.length);
const c0 = clusters.find(c => c.key === 'T1:0:through');
ok(c0.x === -4 && c0.y === 5.9, 'representative = highest mast head');
ok(near(c0.aimZ, 20) && near(c0.aimY, 1.6), 'aim 20m toward entry at deck');

/* choice: nearest, range cap, pool cap, hysteresis */
const cam = { x: 0, y: 2, z: 30 };
let chosen = chooseSignalClusters(clusters, cam, 6, []);
ok(chosen[0] === 'T1:1:through' && chosen.length === 2,
  'nearest first, 200m approach out of range', chosen.join(','));
chosen = chooseSignalClusters(clusters, cam, 1, ['T1:1:through']);
ok(chosen[0] === 'T1:1:through', 'incumbent hysteresis holds slot', chosen.join(','));
chosen = chooseSignalClusters(clusters, { x: 0, y: 2, z: 31 }, 1, ['T1:1:through']);
ok(chosen[0] === 'T1:0:through' || chosen[0] === 'T1:1:through', 'choice stable near tie');

/* pooled lights with stub THREE: assignment, fade, colour */
class Vec { constructor() { this.x = this.y = this.z = 0; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; } }
class Spot {
  constructor(c, i, d, a, p, dec) {
    this.intensity = i; this.distance = d; this.angle = a;
    this.position = new Vec(); this.target = { position: new Vec() };
    this.rgb = null;
    this.color = { setRGB: (r, g, b) => { this.rgb = [r, g, b]; } };
  }
}
const THREE = { Group: class { constructor() { this.kids = []; }
    add(o) { this.kids.push(o); } },
  SpotLight: Spot };
let phase = 'red';
const signals = { getState: () => ({ phase }) };
const lights = createSignalLights({ THREE, heads, signals });
ok(lights.slots.length === SIGNAL_LIGHTS.pool, 'fixed pool created once');
ok(lights.group.kids.length === SIGNAL_LIGHTS.pool * 2,
  'spots + targets in group');

const camera = { position: { x: 0, y: 2, z: 30 } };
for (let i = 0; i < 30; i++) lights.update(1 / 60, camera, 1);
const lit = lights.slots.filter(s => s.spot.intensity > 1);
ok(lit.length === 2, 'two in-range approaches lit', '' + lit.length);
ok(lit.every(s => s.spot.intensity > 60), 'night intensity reached',
  lit.map(s => s.spot.intensity.toFixed(1)).join(','));
ok(lit.every(s => s.rgb[0] > 0.9 && s.rgb[1] < 0.2), 'red colour emitted');
const slot0 = lit.find(s => s.key === 'T1:0:through');
ok(slot0 && near(slot0.spot.position.y, 5.9) &&
   near(slot0.spot.target.position.z, 20), 'spot at head, aimed at entry');

/* phase change recolours in place (turn stage = green) */
phase = 'green';
for (let i = 0; i < 30; i++) lights.update(1 / 60, camera, 1);
ok(lit.every(s => s.rgb[1] > 0.9), 'phase change -> green emission');
ok(lit.every(s => near(s.spot.intensity, 82 * 0.9, 0.5)),
  'green intensity scaled', lit[0].spot.intensity.toFixed(1));

/* day: subtle */
for (let i = 0; i < 5; i++) lights.update(1 / 60, camera, 0);
ok(lit.every(s => s.spot.intensity < 6), 'day emission subtle');

/* driving away: fade out, no pop, then reassignment */
camera.position = { x: 200, y: 2, z: 30 };
lights.update(0.3, camera, 1);           /* trigger reassign */
const midFade = lights.slots.some(s => s.level > 0.05 && s.level < 0.95);
ok(midFade, 'old pools fade instead of popping');
for (let i = 0; i < 60; i++) lights.update(1 / 60, camera, 1);
const lit2 = lights.slots.filter(s => s.spot.intensity > 1);
ok(lit2.length === 1 && lit2[0].key === 'T2:0:through',
  'pool reassigned to new nearest approach',
  lit2.map(s => s.key).join(','));

console.log(`\nsignalLights: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
