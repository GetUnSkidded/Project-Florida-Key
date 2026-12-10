/* Rev 22 heavy boat car: lazy launch, long braking.
   Run: node tests/heavyCar.test.mjs */
import assert from 'node:assert';
import { createGroundSampler } from '../js/systems/groundSampler.js';
import { createVehiclePhysics } from '../js/systems/vehiclePhysics.js';
let pass = 0;
function ok(c, m) { assert.ok(c, m); pass++; console.log('ok -', m); }
const MPH = 2.23694;
const flat = () => createGroundSampler(
  { deckAt: () => 1.73, distToRoad: () => 0, terrainHeight: () => 1.43 });
const mk = (ground) => createVehiclePhysics(
  { ground: ground || flat(), spawn: { x: 0, z: 0, heading: Math.PI / 2 } });
const FWD = { throttle: 1, brake: 0, steer: 0, handbrake: false };
const BRK = { throttle: 0, brake: 1, steer: 0, handbrake: false };

/* launch: throttle tip-in ramp + heavy curve */
{
  const p = mk(); let t30 = null, t50 = null, t = 0, smoothEarly = null;
  for (let i = 0; i < 60 * 30; i++) {
    p.step(1 / 60, FWD); t += 1 / 60;
    if (smoothEarly === null && t >= 0.1) smoothEarly = p.state.throttleSmooth;
    if (t30 === null && p.state.speed * MPH >= 30) t30 = t;
    if (t50 === null && p.state.speed * MPH >= 50) t50 = t;
  }
  ok(smoothEarly > 0.1 && smoothEarly < 0.5,
    'throttle tip-in ramps (0.1s: ' + smoothEarly.toFixed(2) + ')');
  ok(t30 > 2.4 && t30 < 3.3, '0-30 mph heavy ~2.85s: ' + t30.toFixed(2));
  ok(t50 > 12 && t50 < 16.5, '0-50 mph heavy ~14.3s: ' + t50.toFixed(2));
}
/* braking distances flat */
for (const [mph, lo, hi] of [[30, 12, 19], [40, 22, 32], [50, 33, 46]]) {
  const p = mk();
  for (let i = 0; i < 60 * 60 && p.state.speed * MPH < mph; i++) p.step(1 / 60, FWD);
  const x0 = p.state.x; let t = 0;
  while (p.state.speed > 0.05 && t < 20) { p.step(1 / 60, BRK); t += 1 / 60; }
  const d = p.state.x - x0;
  ok(d > lo && d < hi, `brake ${mph}-0 mph long stop ${d.toFixed(1)}m in ${t.toFixed(2)}s`);
}
/* weak brakes still stop facing DOWN a 20-degree slope
   (slope-compensation in driveForces), and brake+handbrake holds */
{
  const g = -Math.tan(20 * Math.PI / 180);
  const ground = { sample(x, z, r, out) { out = out || {};
    out.y = g * z; out.gradX = 0; out.gradZ = g;
    out.surface = 'road'; out.grip = 1; out.drag = 0; out.rough = 0;
    return out; } };
  const p = createVehiclePhysics({ ground, spawn: { x: 0, z: 0, heading: 0 } });
  p.state.vz = 40 / MPH; p.state.speed = p.state.vz;
  let t = 0;
  while (p.state.speed > 0.5 && t < 20) { p.step(1 / 60, BRK); t += 1 / 60; }
  ok(t < 6 && p.state.speed <= 0.5,
    'brakes stop downhill 20deg from 40mph in ' + t.toFixed(2) + 's, z=' + p.state.z.toFixed(1));
  const z0 = p.state.z;
  for (let i = 0; i < 60 * 3; i++)
    p.step(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: true });
  ok(Math.abs(p.state.z - z0) < 1.5,
    'brake+handbrake holds downhill, drift ' + Math.abs(p.state.z - z0).toFixed(2) + 'm');
}
/* reverse: gentle, capped ~15.7 mph */
{
  const p = mk();
  for (let i = 0; i < 60 * 6; i++) p.step(1 / 60, BRK);
  ok(p.state.speed * MPH < -13 && p.state.speed * MPH > -17,
    'reverse capped ~-15.7mph: ' + (p.state.speed * MPH).toFixed(1));
}
/* burnout still works, launch heavier */
{
  const p = mk();
  for (let i = 0; i < 60 * 2; i++)
    p.step(1 / 60, { throttle: 1, brake: 1, steer: 0, handbrake: false });
  ok(p.state.burnout && p.state.rearSlip > 15 && Math.abs(p.state.speed) < 0.1,
    'burnout holds, rearSlip ' + p.state.rearSlip.toFixed(1));
  for (let i = 0; i < 60; i++) p.step(1 / 60, FWD);
  const mph = p.state.speed * MPH;
  ok(mph > 12 && mph < 24, 'burnout launch 1s ~18mph (was 28.7): ' + mph.toFixed(1));
}
/* Rev30 boat steering: slower lock-to-lock, wider radius.
   Analytic lock curve + sim yaw at speed, vs Rev29 numbers. */
{
  const { PHYSICS_DEFAULTS } = await import('../js/systems/physicsDefaults.js')
    .catch(() => ({}));
  const cfg = PHYSICS_DEFAULTS;
  ok(cfg.steerLockLow === 0.52 && cfg.steerLockHigh === 0.13 &&
     cfg.steerRate === 2.2 && cfg.steerReturn === 3.4 && cfg.yawResponse === 5,
     'boat steering constants (lock .52/.13, rate 2.2, return 3.4, yaw 5)');
  const lockAt = (v, lo, hi) => hi + (lo - hi) * Math.exp(-v / 9);
  const yawAt = (v, lo, hi) => v / 2.25 * Math.tan(lockAt(v, lo, hi));
  for (const v of [8, 15]) {
    const oldYaw = yawAt(v, 0.62, 0.16), newYaw = yawAt(v, 0.52, 0.13);
    ok(newYaw < oldYaw * 0.85,
      `steady yaw at ${v} m/s slower: ${oldYaw.toFixed(2)} -> ${newYaw.toFixed(2)} rad/s, ` +
      `radius ${(v / oldYaw).toFixed(1)} -> ${(v / newYaw).toFixed(1)} m`);
  }
  ok(0.52 / cfg.steerRate > 0.62 / 3.6 * 1.3,
    'time to full lock at crawl +30% (' + (0.62 / 3.6).toFixed(2) +
    's -> ' + (0.52 / cfg.steerRate).toFixed(2) + 's)');
  // sim: at ~15 m/s, 0.5 s of full lock turns measurably less
  const p = mk();
  for (let i = 0; i < 60 * 12 && p.state.speed < 15; i++) p.step(1 / 60, FWD);
  const h0 = p.state.heading;
  for (let i = 0; i < 30; i++)
    p.step(1 / 60, { throttle: 0.6, brake: 0, steer: 1, handbrake: false });
  const dh = Math.abs(p.state.heading - h0);
  ok(dh > 0.15 && dh < 0.55,
    'sim 0.5s full lock at speed turns ' + dh.toFixed(2) + ' rad (boat, not twitchy)');
  ok(Math.abs(p.state.yawRate) < 1.45,
    'sim yaw rate capped by boat lock: ' + Math.abs(p.state.yawRate).toFixed(2));
}
console.log(`\n${pass} checks passed`);
