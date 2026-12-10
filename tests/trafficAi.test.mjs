// NPC traffic checks (Rev 33, task 99): spawn/zone weighting,
// red-light stop + green go (incl. protected-left holding
// through traffic), stop sign, queueing behind player, speed
// variance, bump recovery, wheel/steer sign, brake lights,
// horn trigger/cooldown, despawn, catalogue sanity.
import { createTrafficPaths } from '../js/systems/trafficPaths.js';
import { createTrafficSignals } from '../js/systems/trafficSignals.js';
import { createTrafficSim } from '../js/systems/trafficSim.js';
import { zoneAt, rollDriver } from '../js/systems/trafficSpawn.js';
import { TRAFFIC_CAR_MODELS } from '../js/data/trafficCarData.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else { fail++; console.log('FAIL', name, extra); }
};
let seed = 12345;
const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648; };
const paths = createTrafficPaths({});
const farPlayer = { x: 40, z: 330, heading: 0, vx: 0, vz: 0 };

// catalogue: 10 models, lane-fitting, wheels separate + sane
const names = Object.keys(TRAFFIC_CAR_MODELS);
ok('10 models', names.length === 10, names.length);
for (const n of names) {
  const m = TRAFFIC_CAR_MODELS[n];
  ok(`${n} fits 2.8m lane`, m.width < 2.0 && m.length > 2.4 && m.length < 4.6,
    `${m.width}x${m.length}`);
  ok(`${n} wheels`, ['FL','FR','RL','RR'].every(t =>
    m.wheels[t] && m.wheels[t][3] > 0.15));
  ok(`${n} front wheels ahead`, m.wheels.FL[2] > 0 && m.wheels.RL[2] < 0);
  ok(`${n} lamps`, m.head[0][2] > 0 && m.tail[0][2] < 0);
}
// zone classification + weighting
ok('beachfront zone', zoneAt(330, 100) === 'beachfront');
ok('downtown zone', zoneAt(100, 300) === 'downtown');
ok('marina zone', zoneAt(100, 640) === 'marina');
ok('industrial zone', zoneAt(-260, 400) === 'industrial');
const tally = (x, z) => { const t = {};
  for (let i = 0; i < 600; i++) { const d = rollDriver(x, z, rng);
    t[d.model] = (t[d.model] || 0) + 1; } return t; };
const beach = tally(330, 100), ind = tally(-260, 400), res = tally(-150, -100);
ok('beachfront sport/coupe/suv heavy',
  (beach.sport + beach.coupe + beach.suv) > 240, JSON.stringify(beach));
ok('industrial pickup/offroad heavy, no sport',
  (ind.pickup + ind.offroad) > 240 && !ind.sport, JSON.stringify(ind));
ok('residential family heavy',
  (res.sedan + res.wagon + res.hatchback + res.compact) > 300,
  JSON.stringify(res));
const speeds = new Set();
for (let i = 0; i < 200; i++) speeds.add(rollDriver(100, 300, rng).speedMul.toFixed(2));
ok('speed personalities vary', speeds.size > 40, speeds.size);

// helper: one agent on a chosen lane edge, player parked far
function soloSim(edgePred, movement) {
  const signals = createTrafficSignals();
  const sim = createTrafficSim({ paths, signals, rng, cap: 1 });
  const edge = paths.laneEdges.find(e => edgePred(e) &&
    paths.connectorsFrom(e.to).some(c => c.movement === movement));
  sim.spawn(edge.points[0].x + 60, edge.points[0].z, true);
  const a = sim.agents[0];
  // teleport onto the chosen edge, 55 m before the stop line
  const s0 = Math.max(5, edge.length - 55);
  const p = edge.points[Math.floor(edge.points.length / 2)];
  a.edge = edge; a.s = s0;
  const pt = (() => { let acc = 0;
    for (let i = 1; i < edge.points.length; i++) {
      const A = edge.points[i-1], B = edge.points[i];
      const L = Math.hypot(B.x-A.x, B.z-A.z);
      if (acc + L >= s0) { const t = (s0-acc)/L;
        return { x: A.x+(B.x-A.x)*t, z: A.z+(B.z-A.z)*t,
          heading: Math.atan2(B.x-A.x, B.z-A.z) }; }
      acc += L; } return p; })();
  a.x = pt.x; a.z = pt.z; a.heading = pt.heading; a.v = 8;
  a.next = paths.connectorsFrom(edge.to).find(c => c.movement === movement);
  a.speedMul = 1;
  return { sim, signals, a, edge };
}
const isSignal = e => paths.connectorsFrom(e.to)
  .some(c => c.control === 'signal');
const isStop = e => paths.connectorsFrom(e.to)
  .some(c => c.control === 'stop');

// red stop -> green go (through movement, signalized)
{
  const { sim, signals, a } = soloSim(isSignal, 'through');
  let sawRedStop = false, crossed = false, ranRed = false;
  for (let t = 0; t < 150; t += 1/30) {
    signals.update(1/30);
    const before = a.edge.kind;
    sim.update(1/30, { x: a.x + 90, z: a.z, heading: 0, vx: 0, vz: 0 });
    if (a.stopWhy === 'red' && a.v < 0.2) sawRedStop = true;
    if (before === 'lane' && a.edge.kind === 'connector') {
      crossed = true;
      const st = signals.getState(a.edge.inter, a.edge.approach, 'through');
      if (st.phase === 'red') ranRed = true;
      break;
    }
  }
  ok('stops at red', sawRedStop);
  ok('goes on green, never crosses on red', crossed && !ranRed);
}
// protected-left-first: through waits during left stage
{
  const { sim, signals, a } = soloSim(isSignal, 'through');
  let heldDuringLeft = false, leftWentFirst = false;
  for (let t = 0; t < 200; t += 1/30) {
    signals.update(1/30);
    const conn = a.next;
    if (conn && a.edge.kind === 'lane') {
      const st = signals.getState(conn.inter, conn.approach);
      if (st.movements.left.phase === 'green' &&
          st.movements.through.phase === 'red' && a.v < 0.3 &&
          a.edge.length - a.s < 6) heldDuringLeft = true;
    }
    sim.update(1/30, { x: a.x + 90, z: a.z, heading: 0, vx: 0, vz: 0 });
    if (a.edge.kind === 'connector') { leftWentFirst = heldDuringLeft; break; }
  }
  ok('through held during protected-left stage', heldDuringLeft || leftWentFirst);
}
// stop sign: full stop then proceed
{
  const { sim, signals, a } = soloSim(isStop, 'through');
  let stopped = false, crossed = false;
  for (let t = 0; t < 90; t += 1/30) {
    signals.update(1/30);
    sim.update(1/30, { x: a.x + 90, z: a.z, heading: 0, vx: 0, vz: 0 });
    if (a.stopWhy === 'stop-sign' && a.v < 0.15) stopped = true;
    if (a.edge.kind === 'connector') { crossed = true; break; }
  }
  ok('stop sign: stops then goes', stopped && crossed);
}
// queue behind stopped player + horn, then player moves
{
  const signals = createTrafficSignals();
  const sim = createTrafficSim({ paths, signals, rng, cap: 1 });
  const edge = paths.laneEdges.find(e => e.length > 160);
  sim.spawn(edge.points[0].x + 60, edge.points[0].z, true);
  const a = sim.agents[0];
  const mid = edge.points[Math.floor(edge.points.length / 3)];
  a.edge = edge; a.s = edge.length / 3; a.x = mid.x; a.z = mid.z;
  a.heading = Math.atan2(edge.points[5].x - edge.points[4].x,
    edge.points[5].z - edge.points[4].z);
  a.v = 9; a.patience = 0.8;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  const player = { x: a.x + fx * 26, z: a.z + fz * 26,
    heading: a.heading, vx: 0, vz: 0 };
  let honks = 0, minGap = 99, stoppedBehind = false;
  for (let t = 0; t < 25; t += 1/30) {
    signals.update(1/30); sim.update(1/30, player);
    honks += sim.drainHonks().length;
    const gap = Math.hypot(player.x - a.x, player.z - a.z);
    minGap = Math.min(minGap, gap);
    if (a.v < 0.2 && gap > 3.4 && gap < 9) stoppedBehind = true;
  }
  ok('queues behind player without hitting', stoppedBehind && minGap > 3.2,
    `minGap ${minGap.toFixed(2)}`);
  ok('horns at blocking player (with cooldown, not constant)',
    honks >= 1 && honks <= 5, honks);
  ok('brake light on while queued', a.brakeLight === true);
}
// bump recovery: shove agent 3.5 m sideways + yaw, must return
{
  const { sim, signals, a } = soloSim(e => e.length > 200, 'through');
  a.v = 7;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  a.x += fz * 3.5; a.z += -fx * 3.5; a.heading += 0.7; a.vx = fz * 2;
  let recovered = false, sawHazard = false;
  for (let t = 0; t < 30; t += 1/30) {
    signals.update(1/30);
    sim.update(1/30, { x: a.x + 90, z: a.z, heading: 0, vx: 0, vz: 0 });
    if (a.hazard) sawHazard = true;
    if (t > 3 && Math.abs(a.lateral) < 0.4 && a.v > 3) recovered = true;
  }
  ok('bumped car recovers to lane', recovered, `lat ${a.lateral.toFixed(2)}`);
  ok('hazards during recovery', sawHazard);
}
// wheel rotation + steer sign
{
  const { sim, signals, a } = soloSim(e => e.length > 200, 'left');
  const w0 = a.wheelAngle;
  for (let t = 0; t < 6; t += 1/30) {
    signals.update(1/30);
    sim.update(1/30, { x: a.x + 90, z: a.z, heading: 0, vx: 0, vz: 0 });
  }
  ok('wheels rotate forward (+v/r)', a.wheelAngle > w0 + 5,
    (a.wheelAngle - w0).toFixed(1));
  ok('indicator on for left turn approach', a.indicator === 'left' ||
    a.edge.kind === 'connector');
}
// population: cap, spawn ring, despawn far
{
  const signals = createTrafficSignals();
  const sim = createTrafficSim({ paths, signals, rng });
  for (let t = 0; t < 60; t += 1/30) {
    signals.update(1/30); sim.update(1/30, farPlayer); sim.drainHonks();
  }
  ok('population fills to near cap', sim.agents.length >= 12,
    sim.agents.length);
  ok('cap respected', sim.agents.length <= 18, sim.agents.length);
  const moving = sim.agents.filter(a => a.v > 1).length;
  ok('traffic actually flows', moving >= 4, moving);
  const away = { x: -300, z: -600, heading: 0, vx: 0, vz: 0 };
  for (let t = 0; t < 30; t += 1/30) {
    signals.update(1/30); sim.update(1/30, away); sim.drainHonks();
  }
  const nearAway = sim.agents.filter(a =>
    Math.hypot(a.x - away.x, a.z - away.z) < 340).length;
  ok('despawn far / respawn near player', nearAway === sim.agents.length,
    `${nearAway}/${sim.agents.length}`);
}
console.log(`trafficAi: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
