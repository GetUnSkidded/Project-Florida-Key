/* Signal glare tests (Rev 23/26 retunes; Rev30/85 cone
   tightened — user: flare too visible/clunky from sides).
   Run: node tests/signalGlare.test.mjs (artifact root). */
import { SIGNAL_GLARE, signalGlare, glareAnchor, LENS_DY }
  from '../js/systems/trafficFurniture.js';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
const cos = d => Math.cos(d * Math.PI / 180);
const alphaAt = (deg, dist = 40, night = 1) =>
  signalGlare({ night, facing: cos(deg), dist }).alpha;

/* day appearance preserved (user: day looks ok) */
let g = signalGlare({ night: 0, facing: 1, dist: 40 });
ok(near(g.size, 1.5) && near(g.alpha, 0.30), 'day halo unchanged 1.5m/0.30', JSON.stringify(g));

/* night: visible again, between Rev22 orb and Rev23 dot */
g = signalGlare({ night: 1, facing: 1, dist: 40 });
ok(near(g.size, 1.55) && near(g.alpha, 0.52), 'night halo 1.55m/0.52 (Rev26)', JSON.stringify(g));
const vsOrb = (1.55 / 2.4) ** 2 * (0.52 / 0.85);
ok(vsOrb > 0.15 && vsOrb < 0.35, 'night energy ~26% of Rev22 orb', vsOrb.toFixed(3));
const vsDot = (1.55 / 0.85) ** 2 * (0.52 / 0.26);
ok(vsDot > 3, 'night energy >3x Rev23 dot', vsDot.toFixed(2));

/* Rev30 tightened cone: full <=20, slight angle (angled
   turn heads) still strong, side angles killed, zero >=50.
   Night alpha before -> after: 0/15deg 0.52 -> 0.52,
   30deg 0.52 -> 0.44, 45deg 0.49 -> 0.06, 60deg 0.23 -> 0,
   90deg 0 -> 0. */
ok(near(alphaAt(0), 0.52), 'head-on full');
ok(near(alphaAt(15), 0.52), '15deg full (slight angle)');
ok(near(alphaAt(20), 0.52, 0.002), '20deg ~full');
ok(alphaAt(30) > 0.40 && alphaAt(30) < 0.48,
  '30deg still strong (angled turn head)', alphaAt(30).toFixed(3));
ok(alphaAt(45) > 0 && alphaAt(45) < 0.10,
  '45deg faint only (was 0.49)', alphaAt(45).toFixed(3));
ok(alphaAt(50) === 0, '50deg zero');
ok(alphaAt(60) === 0, '60deg zero (was 0.23)');
ok(alphaAt(90) === 0 && alphaAt(180) === 0, 'side/behind zero');
ok(alphaAt(45, 40, 0) < 0.04 && alphaAt(60, 40, 0) === 0,
  'side faint/gone by day too', alphaAt(45, 40, 0).toFixed(3));
ok(Math.abs(SIGNAL_GLARE.coneFullCos - cos(20)) < 0.001 &&
   Math.abs(SIGNAL_GLARE.coneZeroCos - cos(50)) < 0.001,
  'cone constants = cos20/cos50');
let mono = true, prev = Infinity;
for (let d = 0; d <= 90; d += 5) {
  const a = alphaAt(d);
  if (a > prev + 1e-9) mono = false;
  prev = a;
}
ok(mono, 'cone fades monotonically with angle');

/* distance: next junction readable */
ok(near(alphaAt(0, 180), 0.52), 'full to 180m (Rev26)');
ok(near(alphaAt(0, 305), 0.26, 0.001), 'half at 305m', alphaAt(0, 305).toFixed(3));
ok(alphaAt(0, 430) === 0, 'gone at 430m');
ok(alphaAt(0, 2) === 0, 'near fade at 2m');

/* halo in front of housing, at lit-lens height (69) */
{
  const h = { x: 0, y: 5, z: 0, fx: 1, fz: 0 };
  const a = glareAnchor(h, 'green', 1);
  ok(a.x === SIGNAL_GLARE.frontOffset && a.z === 0 &&
     a.y === 5 + LENS_DY[2], 'glare anchor offset + green height');
  ok(glareAnchor(h, 'red', 1).y > glareAnchor(h, 'yellow', 1).y &&
     glareAnchor(h, 'yellow', 1).y > a.y,
     'glare anchor red above yellow above green');
}

console.log(`\nsignalGlare: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
