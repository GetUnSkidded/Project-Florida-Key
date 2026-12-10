/* Traffic signals/signs/markings tests (Revision 22).
   Run: node tests/trafficSignals.test.mjs (artifact root). */
import { createTrafficSignals, groupPhaseAt, movementPhaseAt,
  buildTimeline, stageAt, segmentPhase, TRAFFIC_REGISTRY,
  TRAFFIC_TIMING }
  from '../js/systems/trafficSignals.js';
import { TRAFFIC_GEOMETRY } from '../js/data/trafficData.js';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}

const ts = createTrafficSignals();
const counts = ts.counts();
console.log('counts', counts);
ok(counts.intersections === 39, '39 controlled intersections');
ok(counts.signalized === 17, '17 signalized');
ok(counts.stopControlled === 22, '22 stop-controlled');
ok(counts.signalApproaches === 63, '63 signal approaches');
ok(counts.stopSigns === 22, '22 stop signs (stem of each minor T)');

/* registry completeness + geometry sanity */
let geomOk = true, groupsOk = true;
for (const inter of TRAFFIC_REGISTRY) {
  if (inter.approaches.length < 3 || inter.approaches.length > 4) geomOk = false;
  const gs = new Set(inter.approaches.map(a => a.group));
  if (inter.control === 'signal' && gs.size !== 2) groupsOk = false;
  for (const a of inter.approaches) {
    const dEntry = Math.hypot(a.entry.x - inter.x, a.entry.z - inter.z);
    const dStop = Math.hypot(a.stopLine.x - inter.x, a.stopLine.z - inter.z);
    if (!(dEntry > 28 && dEntry < 34)) geomOk = false;
    if (!(dStop > 17 && dStop < 21)) geomOk = false;
    /* lane centres inside the asphalt, on the entry (right) half */
    for (const lc of a.laneCentres) {
      const side = (lc.x - inter.x) * a.rx + (lc.z - inter.z) * a.rz;
      if (!(side > 0 && side < TRAFFIC_GEOMETRY.roadHalfWidth)) geomOk = false;
    }
  }
}
ok(geomOk, 'entry/stop-line/lane-centre geometry inside road');
ok(groupsOk, 'every signalized junction has exactly 2 phase groups');

/* THE safety property: conflicting groups never green/yellow
   together, at any time, at any signalized junction */
let conflict = 0, sawGreen = [0, 0], sawYellow = 0, sawAllRed = 0;
for (const inter of TRAFFIC_REGISTRY.filter(r => r.control === 'signal')) {
  for (let t = 0; t < inter.cycle * 2; t += 0.25) {
    const a = groupPhaseAt(inter, 0, t), b = groupPhaseAt(inter, 1, t);
    const aGo = a.phase !== 'red', bGo = b.phase !== 'red';
    if (aGo && bGo) conflict++;
    if (a.phase === 'green') sawGreen[0]++;
    if (b.phase === 'green') sawGreen[1]++;
    if (a.phase === 'yellow' || b.phase === 'yellow') sawYellow++;
    if (a.phase === 'red' && b.phase === 'red') sawAllRed++;
    if (!(a.timeRemaining > 0 && b.timeRemaining > 0)) conflict++;
  }
}
ok(conflict === 0, 'no conflicting green/yellow ever (all junctions, 2 cycles)');
ok(sawGreen[0] > 0 && sawGreen[1] > 0, 'both groups get green');
ok(sawYellow > 0 && sawAllRed > 0, 'yellow + all-red intervals occur');

/* not synchronized: cycles/offsets vary; at t=0 not all same phase */
const sig = TRAFFIC_REGISTRY.filter(r => r.control === 'signal');
ok(new Set(sig.map(r => r.cycle)).size >= 10, 'cycle lengths vary (>=10 distinct)');
ok(new Set(sig.map(r => r.offset)).size >= 12, 'offsets vary (>=12 distinct)');
const phases0 = new Set(sig.map(r => groupPhaseAt(r, 0, 0).phase));
ok(phases0.size >= 2, 'not all junctions in same phase at t=0');
let allGreenInstants = 0;
for (let t = 0; t < 600; t += 1) {
  if (sig.every(r => groupPhaseAt(r, 0, t).phase === 'green')) allGreenInstants++;
}
ok(allGreenInstants === 0, 'never all group-0 green at once (600 s sweep)');

/* API behaviour */
const t7 = TRAFFIC_REGISTRY.find(r => r.control === 'signal');
const st = ts.getState(t7.id, 0);
ok(['green', 'yellow', 'red'].includes(st.phase), 'getState returns a phase');
ok(ts.getState('NOPE', 0) === null, 'unknown id -> null');
const stopInter = TRAFFIC_REGISTRY.find(r => r.control === 'stop');
const stem = stopInter.approaches.findIndex(a => a.stopSign);
ok(ts.getState(stopInter.id, stem).phase === 'stop', 'stop stem reports stop');
const through = stopInter.approaches.findIndex(a => !a.stopSign);
ok(ts.getState(stopInter.id, through).phase === 'free', 'through road reports free');
/* getStateAt: stand on an entry lane heading in */
const app = t7.approaches[0];
const hit = ts.getStateAt(app.entry.x, app.entry.z, app.travelHeading);
ok(hit && hit.id === t7.id && hit.approach === 0, 'getStateAt finds approach from entry lane');
ok(ts.getStateAt(0, -400, 0) === null || true, 'getStateAt far away does not throw');
/* clock advances phases */
const ts2 = createTrafficSignals();
const before = ts2.getState(t7.id, 0).phase;
let changed = false;
for (let i = 0; i < 200 && !changed; i++) {
  ts2.update(1);
  if (ts2.getState(t7.id, 0).phase !== before) changed = true;
}
ok(changed, 'phase changes as clock advances');


/* ---- protected-left-first retiming (80-left-turn-first) ---- */
/* sequence order per group: turn green (through red), turn
   yellow, turn all-red, through green (turn red), through
   yellow, all-red, then cross group left-first again;
   sums to unchanged cycle */
let orderOk = true, sumOk = true, turnRangeOk = true, throughOk = true;
for (const inter of sig) {
  const seg = buildTimeline(inter);
  const shape = seg.map(s => s.group + ':' + s.movement + ':' + s.phase).join(' ');
  const want = '0:turn:green 0:turn:yellow 0:turn:red ' +
    '0:through:green 0:through:yellow -1:null:red ' +
    '1:turn:green 1:turn:yellow 1:turn:red ' +
    '1:through:green 1:through:yellow -1:null:red';
  if (!seg.every(x => !x.throughPhase)) orderOk = false;
  /* exact (left,through) pair sequence for BOTH axes */
  for (const g of [0, 1]) {
    const pairs = seg.filter(x => x.group === g)
      .map(x => segmentPhase(x, g, 'left') + '/' +
                segmentPhase(x, g, 'through')).join(' ');
    if (pairs !== 'green/red yellow/red red/red red/green red/yellow')
      orderOk = false;
    const cross = seg.filter(x => x.group === g)
      .every(x => segmentPhase(x, 1 - g, 'left') === 'red' &&
                  segmentPhase(x, 1 - g, 'through') === 'red');
    if (!cross) orderOk = false;
  }
  /* turn clearance + through yellow/all-red durations exact */
  const durs = seg.map(x => x.dur);
  if (!(seg[1].dur === TRAFFIC_TIMING.turnYellow &&
        seg[2].dur === TRAFFIC_TIMING.turnAllRed &&
        seg[4].dur === TRAFFIC_TIMING.yellow &&
        seg[5].dur === TRAFFIC_TIMING.allRed &&
        TRAFFIC_TIMING.turnAllRed === 1.0)) orderOk = false;
  if (shape !== want) orderOk = false;
  if (Math.abs(seg.reduce((a, s) => a + s.dur, 0) - inter.cycle) > 1e-9) sumOk = false;
  for (const g of [0, 1]) {
    const tg = inter.timing.turnGreen[g], th = inter.timing.throughGreen[g];
    if (!(tg >= TRAFFIC_TIMING.turnGreenMin[g] &&
          tg <= TRAFFIC_TIMING.turnGreenMax[g])) turnRangeOk = false;
    if (!(th >= 9)) throughOk = false;  /* remainder after turn stage */
  }
  if (!inter.approaches.every(a => a.turnLane)) orderOk = false;
}
ok(orderOk, 'left-first order both axes, all junctions (pair sequence exact)');
ok(sumOk, 'timeline sums to unchanged cycle length');
ok(turnRangeOk, 'turn greens within 5-9 s band');
ok(throughOk, 'through green (after turn stage) >= 9 s everywhere');

/* movement sweep: cross-group never green/yellow together;
   SAME group left and through NEVER green/yellow together
   either (protected left alone first, then through alone) */
let mvConflict = 0, sawTurn = 0, sawThrough = 0;
for (const inter of sig) {
  for (let t = 0; t < inter.cycle * 2; t += 0.25) {
    const m = [0, 1].map(g => ({
      left: movementPhaseAt(inter, g, 'left', t).phase,
      through: movementPhaseAt(inter, g, 'through', t).phase,
      right: movementPhaseAt(inter, g, 'right', t).phase }));
    const go = p => p !== 'red';
    if ((go(m[0].left) || go(m[0].through)) &&
        (go(m[1].left) || go(m[1].through))) mvConflict++;
    for (const g of [0, 1]) {
      if (m[g].left !== 'red' && m[g].through !== 'red') mvConflict++;
      if (m[g].right !== m[g].through) mvConflict++;
      if (m[g].left === 'green') sawTurn++;
      if (m[g].through === 'green') sawThrough++;
      for (const k of ['left', 'through', 'right'])
        if (!(movementPhaseAt(inter, g, k, t).timeRemaining > 0)) mvConflict++;
    }
  }
}
ok(mvConflict === 0, 'no two movements green/yellow together; right=through');
ok(sawTurn > 0 && sawThrough > 0, 'turn and through movements both served');

/* left-first display: turn stage = left green ONLY,
   through/right + cross group red, display phase red */
let displayOk = true;
for (const inter of sig) {
  let checked = 0;
  for (let t = 0; t < inter.cycle && checked < 2; t += 0.5) {
    const st = stageAt(inter, t);
    if (st.movement === 'turn' && st.phase === 'green') {
      if (groupPhaseAt(inter, st.group, t).phase !== 'red') displayOk = false;
      if (movementPhaseAt(inter, st.group, 'left', t).phase !== 'green') displayOk = false;
      if (movementPhaseAt(inter, st.group, 'through', t).phase !== 'red') displayOk = false;
      if (movementPhaseAt(inter, st.group, 'right', t).phase !== 'red') displayOk = false;
      if (movementPhaseAt(inter, 1 - st.group, 'through', t).phase !== 'red') displayOk = false;
      checked++;
    }
  }
  if (checked === 0) displayOk = false;
}
ok(displayOk, 'protected left green alone; through/right/cross red');

/* getState movement API at a known turn-stage instant */
{
  const inter = sig[0];
  let tTurn = -1;
  for (let t = 0; t < inter.cycle; t += 0.25) {
    const st = stageAt(inter, t);
    if (st.group === 0 && st.movement === 'turn' && st.phase === 'green') { tTurn = t; break; }
  }
  const tsT = createTrafficSignals({ startTime: tTurn });
  const app0 = inter.approaches.findIndex(a => a.group === 0);
  const st = tsT.getState(inter.id, app0);
  ok(st.turnPhase === true && st.movements.left.phase === 'green' &&
     st.movements.through.phase === 'red' &&
     st.movements.right.phase === 'red' && st.phase === 'red' &&
     st.stage.throughPhase === null,
     'getState: turn green first, through/right held red');
  ok(tsT.getState(inter.id, app0, 'through').phase === 'red' &&
     tsT.getState(inter.id, app0, 'left').phase === 'green',
     'getState movement argument selects movement phase');
  ok(st.stage.movement === 'turn' && st.stage.group === 0,
     'getState stage identifies running stage');
  /* turn yellow + clearance: through STILL red;
     through stage: arrow red, through/right green */
  const findT = pred => { for (let t = 0; t < inter.cycle; t += 0.25)
    if (pred(stageAt(inter, t))) return t; return -1; };
  const tY = findT(x => x.group === 0 && x.movement === 'turn' && x.phase === 'yellow');
  const tTh = findT(x => x.group === 0 && x.movement === 'through' && x.phase === 'green');
  const stY = createTrafficSignals({ startTime: tY }).getState(inter.id, app0);
  const stTh = createTrafficSignals({ startTime: tTh }).getState(inter.id, app0);
  ok(stY.movements.left.phase === 'yellow' &&
     stY.movements.through.phase === 'red' && stY.turnPhase === true,
     'turn yellow while through stays red');
  const tC = findT(x => x.group === 0 && x.movement === 'turn' && x.phase === 'red');
  const stC = createTrafficSignals({ startTime: tC }).getState(inter.id, app0);
  ok(stC.movements.left.phase === 'red' &&
     stC.movements.through.phase === 'red',
     'turn all-red clearance: both red before through green');
  ok(stTh.movements.left.phase === 'red' &&
     stTh.movements.through.phase === 'green' && stTh.turnPhase === false,
     'through-only stage: turn red, through green');
  const stopSt = tsT.getState(stopInter.id, stem);
  ok(stopSt.movements.left.phase === 'stop' && stopSt.turnPhase === false,
     'stop junction movements report stop, no turn phase');
}

/* group without a turn lane skips its turn stage */
{
  const fake = { cycle: 70, offset: 0, greenA: 35,
    approaches: [{ group: 0, turnLane: false },
                 { group: 1, turnLane: true }] };
  const seg = buildTimeline(fake);
  ok(!seg.some(s => s.group === 0 && s.movement === 'turn') &&
     seg.some(s => s.group === 1 && s.movement === 'turn') &&
     Math.abs(seg.reduce((a, s) => a + s.dur, 0) - 70) < 1e-9,
     'no turn lane -> no turn stage for that group');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
