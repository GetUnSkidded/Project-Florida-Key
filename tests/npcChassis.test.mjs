// NPC chassis grounding (Rev 34, task 104): per-wheel raycast
// suspension (player model) on inclines/crests/camber/kerb/
// bridge deck, bump re-grounding, world collision, perf tiers.
import { createNpcChassis, initAgentChassis, collideNpcWorld }
  from '../js/systems/trafficChassis.js';
import { createTrafficSim } from '../js/systems/trafficSim.js';
import { createTrafficPaths } from '../js/systems/trafficPaths.js';
import { createTrafficSignals } from '../js/systems/trafficSignals.js';
import { createCollisionWorld } from '../js/systems/collision.js';
import { TRAFFIC_CAR_MODELS } from '../js/data/trafficCarData.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else { fail++; console.log('FAIL', name, extra); }
};
const spec = TRAFFIC_CAR_MODELS.sedan;
const TAGS = ['FL', 'FR', 'RL', 'RR'];
function groundOf(fn) {
  return { sample(x, z, refY, out) {
    out = out || {}; out.y = fn(x, z);
    out.grip = 1; out.drag = 0; out.rough = 0.01;
    out.surface = 'road'; out.rayHit = true; return out; } };
}
function agent(x, z, heading, v) {
  const a = { x, z, y: 0, heading, v, vx: 0, vz: 0, steer: 0,
    yawRate: 0, halfW: spec.width / 2, halfL: spec.length / 2,
    mass: spec.mass, accNow: 0 };
  return a;
}
/* Tyre gap per wheel: contact-plane height at wheel + travel
   offset - sampled ground. 0 = planted. */
function gaps(a) {
  return TAGS.map((t, i) => {
    const w = spec.wheels[t];
    const planeY = a.y + w[0] * Math.sin(a.roll) -
      w[2] * Math.sin(a.pitch);
    return planeY + a.wheelOff[i] - a.wheelGround[i];
  });
}
const maxGapCm = a => Math.max(...gaps(a).map(g => Math.abs(g))) * 100;
/* Drive a chassis agent along +z at speed for T seconds. */
function drive(groundFn, v, T, heading = 0) {
  const a = agent(0, -v * T / 2, heading, v);
  initAgentChassis(a, spec, groundOf(groundFn));
  a._hintY = groundFn(a.x, a.z); a.chassis.snap(a, a._hintY);
  let worst = 0, worstPitchErr = 0;
  const dt = 1 / 60;
  for (let t = 0; t < T; t += dt) {
    a.z += Math.cos(heading) * v * dt;
    a.x += Math.sin(heading) * v * dt;
    a._hintY = groundFn(a.x, a.z);
    a.chassis.update(a, dt, 0);
    if (t > 0.5) {
      worst = Math.max(worst, maxGapCm(a));
      worstPitchErr = Math.max(worstPitchErr,
        Math.abs(a.pitch - a.pitchTarget));
    }
  }
  return { a, worst, worstPitchErr };
}

// 1. Incline 12% at 8 and 16 m/s: pitch = -atan(0.12) nose-up,
//    all tyres planted. BEFORE (flat at centre height): rear
//    hover = slope*wheelbase/2 = 13.3 cm.
for (const v of [8, 16]) {
  const r = drive((x, z) => 0.12 * z, v, 6);
  console.log(`incline12% v=${v} worstGap=${r.worst.toFixed(2)}cm ` +
    `pitch=${(r.a.pitch * 57.3).toFixed(2)}deg contacts=${r.a.contacts}`);
  ok(`incline v${v} gap<1cm`, r.worst < 1, r.worst);
  ok(`incline v${v} pitch matches slope`,
    Math.abs(r.a.pitch + Math.atan(0.12)) < 0.01, r.a.pitch);
  ok(`incline v${v} 4 contacts`, r.a.contacts === 4);
}
const beforeHover = 0.12 * (spec.wheels.FL[2] - spec.wheels.RL[2]) / 2 * 100;
console.log(`before: flat-root rear hover on 12% = ${beforeHover.toFixed(1)}cm`);
ok('before hover was >10cm (bug reproduced analytically)', beforeHover > 10);

// 2. Steep ramp 25% (bridge approach class) at 12 m/s.
{
  const r = drive((x, z) => 0.25 * z, 12, 5);
  console.log(`ramp25% worstGap=${r.worst.toFixed(2)}cm pitch=${(r.a.pitch * 57.3).toFixed(2)}deg`);
  ok('ramp25 gap<1.5cm', r.worst < 1.5, r.worst);
  ok('ramp25 pitch', Math.abs(r.a.pitch + Math.atan(0.25)) < 0.015);
}
// 3. Crest: smooth hill, pitch swings +/-, tyres stay planted.
{
  const hill = (x, z) => 1.6 * Math.exp(-(z * z) / (2 * 9 * 9));
  const r = drive(hill, 14, 4);
  console.log(`crest worstGap=${r.worst.toFixed(2)}cm pitchErr=${(r.worstPitchErr * 57.3).toFixed(2)}deg`);
  ok('crest gap<2cm', r.worst < 2, r.worst);
  ok('crest contacts', r.a.contacts === 4);
}
// 4. Dip/valley (nose-clip check): inverted hill.
{
  const dip = (x, z) => -1.4 * Math.exp(-(z * z) / (2 * 8 * 8));
  const r = drive(dip, 14, 4);
  console.log(`dip worstGap=${r.worst.toFixed(2)}cm`);
  ok('dip gap<2cm', r.worst < 2, r.worst);
}
// 5. Camber 8% cross-slope: roll matches, planted.
{
  const r = drive((x, z) => 0.08 * x, 10, 4);
  console.log(`camber8% worstGap=${r.worst.toFixed(2)}cm roll=${(r.a.roll * 57.3).toFixed(2)}deg`);
  ok('camber gap<1cm', r.worst < 1, r.worst);
  ok('camber roll', Math.abs(Math.abs(r.a.roll) - Math.atan(0.08)) < 0.01, r.a.roll);
}
// 6. One wheel on a 0.15 m kerb (right side up): travel absorbs.
{
  const r = drive((x, z) => x > 0.3 ? 0.15 : 0, 6, 4);
  console.log(`kerb worstGap=${r.worst.toFixed(2)}cm off=[${r.a.wheelOff.map(o => o.toFixed(3))}]`);
  ok('kerb gap<2.5cm', r.worst < 2.5, r.worst);
  ok('kerb body rolls toward raised side', Math.abs(r.a.roll) > 0.03, r.a.roll);
}
// 7. Bridge deck: elevated flat 8 m, then ramp down; refY rule
//    via per-wheel prev contact keeps deck (no snap to terrain).
{
  const deck = (x, z) => z < 0 ? 8 : Math.max(0, 8 - 0.2 * z);
  const r = drive(deck, 12, 7);
  console.log(`bridge worstGap=${r.worst.toFixed(2)}cm endY=${r.a.y.toFixed(2)}`);
  ok('bridge gap<2cm', r.worst < 2, r.worst);
  ok('bridge descends to ground', r.a.y < 1.5, r.a.y);
}
// 8. Shell dynamics: braking dives shell, tyres unaffected.
{
  const a = agent(0, 0, 0, 10);
  initAgentChassis(a, spec, groundOf(() => 0));
  a.accNow = -4;
  for (let i = 0; i < 60; i++) a.chassis.update(a, 1 / 60, 0);
  console.log(`brake shellPitch=${(a.shellPitch * 57.3).toFixed(2)}deg heave=${a.shellHeave.toFixed(3)}`);
  ok('brake shell dive >0.5deg', a.shellPitch > 0.009, a.shellPitch);
  ok('shell does not move tyres', maxGapCm(a) < 0.5, maxGapCm(a));
  a.accNow = 0; a.steer = 0.4;
  for (let i = 0; i < 90; i++) a.chassis.update(a, 1 / 60, 0);
  ok('steer shell roll', Math.abs(a.shellRoll) > 0.01, a.shellRoll);
}
// 9. Perf tiers: far agent samples less, still tracks slope.
{
  const mk = dist => {
    const a = agent(0, -40, 0, 12);
    initAgentChassis(a, spec, groundOf((x, z) => 0.1 * z));
    a._hintY = -4; a.chassis.snap(a, -4);
    for (let i = 0; i < 300; i++) {
      a.z += 12 / 60; a._hintY = 0.1 * a.z;
      a.chassis.update(a, 1 / 60, dist);
    }
    return a;
  };
  const near = mk(10), mid = mk(100), far = mk(250);
  console.log(`tier samples near=${near.chassis.samples} mid=${mid.chassis.samples} far=${far.chassis.samples}`);
  ok('mid tier ~half samples', mid.chassis.samples < near.chassis.samples * 0.65);
  ok('far tier ~quarter samples', far.chassis.samples < near.chassis.samples * 0.4);
  ok('far still pitched on slope', Math.abs(far.pitch + Math.atan(0.1)) < 0.02, far.pitch);
  ok('far y tracks', Math.abs(far.y - 0.1 * far.z) < 0.15, `${far.y} vs ${0.1 * far.z}`);
}
// 10. World collision: solid divider segment stops NPC;
//     slow kerb step mounts (player rule).
{
  const world = createCollisionWorld({});
  world.addAll([{ kind: 'segment', x1: -5, z1: 10, x2: 5, z2: 10,
    r: 0.25, y0: 0, y1: 1, step: 0, tag: 'divider', id: 1 }]);
  const a = agent(0, 6, 0, 8);
  initAgentChassis(a, spec, groundOf(() => 0));
  let impact = 0;
  for (let i = 0; i < 180; i++) {
    a.z += a.v / 60; a.chassis.update(a, 1 / 60, 0);
    impact = Math.max(impact, collideNpcWorld(a, world, 1 / 60));
  }
  console.log(`divider stop z=${a.z.toFixed(2)} v=${a.v.toFixed(2)} impact=${impact.toFixed(2)}`);
  ok('divider: no penetration past face', a.z + a.halfL < 10.05, a.z + a.halfL);
  ok('divider: forward speed killed (restitution bounce ok)', a.v < 0.5, a.v);
  const world2 = createCollisionWorld({});
  world2.addAll([{ kind: 'segment', x1: -5, z1: 10, x2: 5, z2: 10,
    r: 0.2, y0: 0, y1: 0.18, step: 0.18, tag: 'kerb', id: 2 }]);
  const b = agent(0, 6, 0, 1.2);
  initAgentChassis(b, spec, groundOf(() => 0));
  for (let i = 0; i < 360; i++) {
    b.z += b.v / 60; b.chassis.update(b, 1 / 60, 0);
    collideNpcWorld(b, world2, 1 / 60);
  }
  console.log(`kerb mount z=${b.z.toFixed(2)}`);
  ok('kerb: slow NPC mounts and crosses', b.z > 11, b.z);
}
// 11. Sim integration: real lane graph + analytic incline
//     ground; agents pitch, stay planted, bump re-grounds.
{
  let seed = 999;
  const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648; };
  const paths = createTrafficPaths({});
  const signals = createTrafficSignals();
  const ground = groundOf((x, z) => 0.06 * z);
  const sim = createTrafficSim({ paths, signals, rng, cap: 6, ground });
  const player = { x: 40, z: 330, heading: 0, vx: 0, vz: 0 };
  let worst = 0, pitched = 0;
  // true gap vs analytic ground under each wheel NOW (sampled
  // wheelGround is stale between far-tier updates by design)
  const trueGapCm = a => {
    const sp = TRAFFIC_CAR_MODELS[a.model];
    const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    return Math.max(...TAGS.map((t, j) => {
      const w = sp.wheels[t];
      const plane = a.y + w[0] * Math.sin(a.roll) -
        w[2] * Math.sin(a.pitch);
      const wz = a.z - fx * w[0] + fz * w[2];
      return Math.abs(plane + a.wheelOff[j] - 0.06 * wz) * 100;
    }));
  };
  for (let i = 0; i < 60 * 30; i++) {
    sim.update(1 / 60, player);
    for (const a of sim.agents) {
      if (i > 300) worst = Math.max(worst, trueGapCm(a));
      if (Math.abs(a.pitch) > 0.01) pitched++;
    }
  }
  console.log(`sim agents=${sim.agents.length} worstGap=${worst.toFixed(2)}cm pitchedSamples=${pitched}`);
  ok('sim spawns agents', sim.agents.length >= 3, sim.agents.length);
  ok('sim worst gap <3cm', worst < 3, worst);
  ok('sim agents pitch on grade', pitched > 100, pitched);
  // bump: shove first agent sideways+spin, watch recovery
  const a = sim.agents[0];
  a.x += 3.5; a.heading += 0.7; a.vx += 2;
  let recovered = false;
  for (let i = 0; i < 60 * 20; i++) {
    sim.update(1 / 60, player);
    if (sim.agents.includes(a) && Math.abs(a.lateral) < 0.45 &&
        a.state === 'drive') { recovered = true; break; }
  }
  console.log(`bump recovered=${recovered} lateral=${a.lateral.toFixed(2)} gap=${trueGapCm(a).toFixed(2)}cm`);
  ok('bump recovery to lane', recovered);
  ok('bump re-grounded gap<3cm', trueGapCm(a) < 3, trueGapCm(a));
}
// 12. Perf soak: 18 NPCs, 60 s sim, analytic ground.
{
  let seed = 4242;
  const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648; };
  const paths = createTrafficPaths({});
  const signals = createTrafficSignals();
  const sim = createTrafficSim({ paths, signals, rng, cap: 18,
    ground: groundOf((x, z) => 0.03 * Math.sin(z / 40) + 0.02 * x / 10) });
  const player = { x: 40, z: 330, heading: 0, vx: 0, vz: 0 };
  for (let i = 0; i < 60 * 20; i++) sim.update(1 / 60, player);
  const t0 = performance.now();
  const frames = 60 * 60;
  for (let i = 0; i < frames; i++) sim.update(1 / 60, player);
  const ms = (performance.now() - t0) / frames;
  console.log(`soak agents=${sim.agents.length} ${ms.toFixed(3)}ms/frame sim+chassis`);
  ok('soak keeps traffic', sim.agents.length >= 8, sim.agents.length);
  ok('soak <2ms/frame', ms < 2, ms);
}
console.log(`npcChassis: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
