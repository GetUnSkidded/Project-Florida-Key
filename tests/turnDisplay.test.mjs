/* Turn/through display tests (65, left-first reclass 80).
   Run: node tests/turnDisplay.test.mjs (artifact root). */
import { headMovement, isArrowHead, displayPhaseForHead, ARROW_LENS_ORDER,
  arrowLensIndex } from '../js/systems/turnDisplay.js';
import { LENS_DY, SIGNAL_GLARE, glareAnchor }
  from '../js/systems/trafficFurniture.js';
import { createTrafficSignals } from '../js/systems/trafficSignals.js';
import { clusterSignalHeads } from '../js/systems/signalLights.js';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}

/* head mapping: exactly one turn head per assembly type */
ok(headMovement('mastLong', 0) === 'turn', 'mastLong inner arm = turn');
ok(headMovement('mastLong', 1) === 'through', 'mastLong outer arm = through');
ok(headMovement('mastLong', 2) === 'through',
  'mastLong far-right pole = through (blue circle, 80)');
ok(headMovement('mastShort', 0) === 'through', 'mastShort arm = through');
ok(headMovement('mastShort', 1) === 'turn', 'mastShort pole = turn');
ok(headMovement('poleMount', 0) === 'turn',
  'poleMount far-left supplemental = turn repeater (red circle)');
ok(isArrowHead('mastLong', 0) && !isArrowHead('mastLong', 1) &&
   !isArrowHead('mastLong', 2) && isArrowHead('mastShort', 1) &&
   !isArrowHead('mastShort', 0) && !isArrowHead('poleMount', 0),
  'exactly one primary arrow head per assembly; outer repeaters round');

/* display phase per head class across stages (synthetic state) */
const turnStage = { phase: 'red', movements: {
  left: { phase: 'green' }, through: { phase: 'red' },
  right: { phase: 'red' } } };
ok(displayPhaseForHead('turn', turnStage) === 'green',
  'turn-first stage: red-circled heads green');
ok(displayPhaseForHead('through', turnStage) === 'red',
  'turn-first stage: blue-circled heads stay red');
const turnYellow = { phase: 'red', movements: {
  left: { phase: 'yellow' }, through: { phase: 'red' } } };
ok(displayPhaseForHead('turn', turnYellow) === 'yellow' &&
   displayPhaseForHead('through', turnYellow) === 'red',
  'turn yellow: arrow yellow, through still red');
const throughStage = { phase: 'green', movements: {
  left: { phase: 'red' }, through: { phase: 'green' } } };
ok(displayPhaseForHead('through', throughStage) === 'green' &&
   displayPhaseForHead('turn', throughStage) === 'red',
  'through stage: through green, red arrow');
const throughYellow = { phase: 'yellow', movements: {
  left: { phase: 'red' }, through: { phase: 'yellow' } } };
ok(displayPhaseForHead(headMovement('poleMount', 0), throughYellow) === 'red' &&
   displayPhaseForHead(headMovement('mastLong', 0), throughYellow) === 'red' &&
   displayPhaseForHead(headMovement('mastLong', 1), throughYellow) === 'yellow' &&
   displayPhaseForHead(headMovement('mastLong', 2), throughYellow) === 'yellow',
  'through yellow: red-circled heads red, blue heads yellow');
/* screenshot instant reclassed: left yellow ending, through
   green — far-right pole must now be GREEN with the arm
   head (was yellow as a turn repeater in the shot) */
const shotState = { phase: 'green', movements: {
  left: { phase: 'red' }, through: { phase: 'green' } } };
ok(displayPhaseForHead(headMovement('mastLong', 2), shotState) === 'green' &&
   displayPhaseForHead(headMovement('mastLong', 1), shotState) === 'green' &&
   displayPhaseForHead(headMovement('poleMount', 0), shotState) === 'red' &&
   displayPhaseForHead(headMovement('mastLong', 0), shotState) === 'red',
  'screenshot regression: blue heads green, red heads red');
ok(displayPhaseForHead('turn', null) === 'red', 'no state = red');
ok(displayPhaseForHead('turn', { phase: 'green' }) === 'green',
  'stub state falls back to display phase');

/* real controllers: sweep every signalized approach, display
   separation holds at every second of every cycle */
const ts = createTrafficSignals();
let sawTurnGreen = 0, sawThroughGreen = 0, violations = 0;
for (let t = 0; t < 400; t += 0.5) {
  ts.update(0.5);
  for (const inter of ts.registry()) {
    if (inter.control !== 'signal') continue;
    inter.approaches.forEach((app, ai) => {
      const st = ts.getState(inter.id, ai);
      const turn = displayPhaseForHead('turn', st);
      const thr = displayPhaseForHead('through', st);
      if (turn === 'green') sawTurnGreen++;
      if (thr === 'green') sawThroughGreen++;
      if (turn !== 'red' && thr !== 'red') violations++;
      if (st.turnPhase && st.stage.phase === 'green' &&
          !(turn === 'green' && thr === 'red')) violations++;
    });
  }
}
ok(violations === 0, 'turn/through never green/yellow together (real sweep)',
  '' + violations);
ok(sawTurnGreen > 0 && sawThroughGreen > 0,
  'both stages display green in sweep',
  sawTurnGreen + '/' + sawThroughGreen);

/* emission clusters split by movement, aim at lane centres */
const app = { index: 0, laneCentres: [{ x: 2.3, z: 17.5 },
  { x: 6.9, z: 17.5 }] };
const heads = [
  { inter: { id: 'T7', y: 1.6 }, app, movement: 'turn',
    x: 2.45, y: 5.83, z: -16.5, fx: 0, fz: 1 },
  { inter: { id: 'T7', y: 1.6 }, app, movement: 'through',
    x: 5.91, y: 5.70, z: -16.5, fx: 0, fz: 1 },
  { inter: { id: 'T7', y: 1.6 }, app, movement: 'through',
    x: 11.5, y: 3.23, z: -16.5, fx: 0, fz: 1 }
];
const clusters = clusterSignalHeads(heads);
ok(clusters.length === 2, 'turn+through clusters separate');
const tc = clusters.find(c => c.movement === 'turn');
const hc = clusters.find(c => c.movement === 'through');
ok(tc && tc.aimX === 2.3 && tc.aimZ === 17.5,
  'turn cluster aims inner lane centre');
ok(hc && hc.aimX === 6.9 && hc.y === 5.70,
  'through cluster aims outer lane, highest head');

/* stacked arrow lenses: red TOP, yellow MIDDLE, green BOTTOM,
   same Y spacing/order as round heads */
ok(ARROW_LENS_ORDER.join() === 'red,yellow,green',
  'arrow order red/yellow/green');
ok(arrowLensIndex('red') === 0 && arrowLensIndex('yellow') === 1 &&
   arrowLensIndex('green') === 2, 'arrow index top/mid/bottom');
ok(LENS_DY[0] > 0 && LENS_DY[1] === 0 && LENS_DY[2] < 0 &&
   Math.abs(LENS_DY[0] + LENS_DY[2]) < 1e-9,
  'lens Y: red above centre, green below, symmetric', LENS_DY.join());
/* glare sits IN FRONT of housing along facing, at lit height */
{
  const h = { x: 10, y: 6, z: 20, fx: 0.6, fz: 0.8 };
  const gr = glareAnchor(h, 'red', 0.85);
  const gy = glareAnchor(h, 'yellow', 0.85);
  const gg = glareAnchor(h, 'green', 0.85);
  const off = Math.hypot(gr.x - h.x, gr.z - h.z);
  ok(SIGNAL_GLARE.frontOffset >= 0.25 && SIGNAL_GLARE.frontOffset <= 0.4,
    'glare front offset 0.25-0.4m', '' + SIGNAL_GLARE.frontOffset);
  ok(Math.abs(off - SIGNAL_GLARE.frontOffset) < 1e-9 &&
     (gr.x - h.x) * h.fx + (gr.z - h.z) * h.fz > 0,
    'glare offset along facing (in front of housing)');
  ok(gr.y > gy.y && gy.y > gg.y &&
     Math.abs(gy.y - h.y) < 1e-9,
    'glare height follows lit lens top/mid/bottom');
}

console.log(`\nturnDisplay: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
