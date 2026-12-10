/* Airtime: ballistic launch on crests/ledges, no false air.
   Analytic ground height(z) driven through REAL vehiclePhysics +
   suspension. Run: node tests/airtime.test.mjs */
import assert from 'node:assert';
import { createVehiclePhysics } from '../js/systems/vehiclePhysics.js';

let passed = 0;
function ok(c, m) { assert.ok(c, m); passed++; console.log('ok -', m); }

function groundOf(heightFn) {
  return { sample(x, z, refY, out) {
    out = out || {};
    out.y = heightFn(z);
    out.gradX = 0;
    out.gradZ = (heightFn(z + 0.05) - heightFn(z - 0.05)) / 0.1;
    out.surface = 'road'; out.grip = 1; out.drag = 0; out.rough = 0;
    out.rayHit = true;
    return out;
  } };
}
function drive(heightFn, { z0 = -30, speed = 15, secs = 6, throttle = 1 } = {}) {
  const phys = createVehiclePhysics({
    ground: groundOf(heightFn),
    spawn: { x: 0, z: z0, heading: 0 } });
  const st = phys.state;
  st.vz = speed;
  const trace = [];
  let maxAir = 0, launchVy = null, epVy = null, wasAir = false, minY = 1e9, prevAir = 0;
  const dt = 1 / 240;
  for (let t = 0; t < secs; t += dt) {
    phys.step(dt, { throttle, brake: 0, steer: 0, handbrake: false });
    if (!st.grounded && !wasAir) epVy = st.vy;
    if (st.grounded && wasAir && prevAir >= maxAir) launchVy = epVy;
    wasAir = !st.grounded;
    prevAir = st.airTime;
    maxAir = Math.max(maxAir, st.airTime);
    minY = Math.min(minY, st.y - heightFn(st.z));
    trace.push({ t, z: st.z, y: st.y, vy: st.vy, grounded: st.grounded,
      pitch: st.pitch, air: st.airTime, gap: st.y - heightFn(st.z) });
  }
  return { st, trace, maxAir, launchVy, minY };
}

/* 1. Ledge drop 5 m at 15 m/s: real air, lands, drives on */
{
  const h = z => (z < 0 ? 5 : 0);
  const r = drive(h, { speed: 15, secs: 5 });
  console.log('ledge:', JSON.stringify({ maxAir: +r.maxAir.toFixed(2),
    launchVy: r.launchVy && +r.launchVy.toFixed(2), endZ: +r.st.z.toFixed(1),
    minGap: +r.minY.toFixed(3) }));
  ok(r.maxAir > 0.35, 'ledge: airtime > 0.35 s');
  ok(r.st.grounded && r.st.z > 20, 'ledge: landed and drove on');
  ok(r.minY > -0.06, 'ledge: no deck tunnelling (min gap > -6 cm)');
  const air = r.trace.filter(p => !p.grounded);
  const peak = Math.max(...air.map(p => p.y));
  ok(peak >= 4.9, 'ledge: arc starts at deck height, peak ' + peak.toFixed(2));
}

/* 2. Sharp crest (50% up, 50% down) at 18 m/s: launch with +vy */
{
  const h = z => Math.max(-8, 5 - 0.35 * Math.abs(z));
  const r = drive(h, { z0: -20, speed: 18, secs: 5, throttle: 1 }); /* Rev22: 18 as comment says; heavy engine no longer gains up the 35% face */
  console.log('crest:', JSON.stringify({ maxAir: +r.maxAir.toFixed(2),
    launchVy: r.launchVy && +r.launchVy.toFixed(2),
    maxGap: +Math.max(...r.trace.map(p => p.gap)).toFixed(2) }));
  ok(r.maxAir > 0.25, 'sharp crest: catches air');
  ok(r.launchVy > 1.5, 'sharp crest: upward vy preserved at launch');
  ok(r.st.grounded, 'sharp crest: lands again');
}

/* 3. Gentle rolling road: NO false air */
{
  const h = z => 0.3 * Math.sin(z / 8);
  const r = drive(h, { z0: -40, speed: 15, secs: 6 });
  console.log('rolling maxAir', r.maxAir.toFixed(3));
  ok(r.maxAir === 0, 'gentle rolling: never airborne');
}

/* 4. Steep planar descent 30 deg: glued, no false air */
{
  const h = z => -0.577 * z;
  const r = drive(h, { z0: -20, speed: 12, secs: 2.5, throttle: 0 });
  console.log('descent maxAir', r.maxAir.toFixed(3), 'endZ', r.st.z.toFixed(1));
  ok(r.maxAir === 0, 'steep planar descent: never airborne');
}

/* 5. Bump strip 3 cm at 10 m/s: absorbed, no launch */
{
  const h = z => (Math.floor(z / 1.5) % 2 === 0 ? 0.03 : 0);
  const r = drive(h, { z0: -20, speed: 10, secs: 4 });
  console.log('bumps maxAir', r.maxAir.toFixed(3));
  ok(r.maxAir === 0, 'bump strip: no false air');
}

/* 6. Slow ledge crawl 2 m/s: falls, lands, not stuck */
{
  const h = z => (z < 0 ? 3 : 0);
  const r = drive(h, { z0: -8, speed: 2, secs: 8 });
  console.log('crawl:', JSON.stringify({ maxAir: +r.maxAir.toFixed(2),
    endZ: +r.st.z.toFixed(1), grounded: r.st.grounded }));
  ok(r.st.grounded && r.st.z > 5, 'slow ledge: drops, lands, drives on');
  ok(r.minY > -0.06, 'slow ledge: no tunnelling');
}

/* 7. Landing pitch does not snap in one frame */
{
  const h = z => Math.max(-8, 5 - 0.35 * Math.abs(z));
  const r = drive(h, { z0: -20, speed: 18, secs: 5, throttle: 1 }); /* Rev22: 18 as comment says; heavy engine no longer gains up the 35% face */
  let worst = 0;
  for (let i = 1; i < r.trace.length; i++)
    worst = Math.max(worst, Math.abs(r.trace[i].pitch - r.trace[i - 1].pitch));
  console.log('worst pitch step rad', worst.toFixed(4));
  ok(worst < 0.06, 'pitch continuity through launch/landing');
}
console.log(passed + ' passed');
