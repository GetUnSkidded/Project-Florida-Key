/* Rev14 chassis stiffness: physical body softer (bump/kerb jolt
   down, ramp tracking + tyre contact preserved), visual boat
   layer stiffer/more damped (settles ~1 oscillation).
   Run: node tests/chassisStiffness.test.mjs */
import { createSuspension } from '../js/systems/suspension.js';
import { createBodyDynamics } from '../js/systems/bodyDynamics.js';

let pass = 0, fail = 0;
function ok(cond, name, extra = '') {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('FAIL  ' + name + ' ' + extra); }
}
const DEG = 180 / Math.PI, h = 1 / 240;
const rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
const peak = a => Math.max(...a.map(Math.abs));
function ground(fn) {
  return { sample(x, z, r, out) { out = out || {}; out.y = fn(x, z);
    out.grip = 1; out.drag = 0; out.rough = 0; out.surface = 'road';
    out.rayHit = true; return out; } };
}
function drive(profile, z0, z1, speed) {
  const susp = createSuspension({ ground: ground(profile) });
  const st = { x: 0, z: z0, y: profile(0, z0), bodyY: profile(0, z0),
    heading: 0, pitch: 0, roll: 0, pitchVel: 0, rollVel: 0,
    bodyYVel: 0, grounded: true };
  susp.reset(st);
  const rows = [];
  for (let z = z0; z < z1; z += speed * h) {
    st.z = z; const info = susp.update(st, h, false);
    rows.push({ z, bodyY: st.bodyY, pitch: st.pitch,
      tY: info.y, tP: info.pitch, res: info.maxResidual,
      contacts: info.contactCount });
  }
  return rows;
}

/* 1. bump strip: 3 cm bumps @10 m/s. Shipped Rev13: pitch-rate
      RMS 11.3 deg/s, pitch peak 0.33 deg. */
console.log('bump strip jolt (physical chassis softer)');
{
  const prof = (x, z) => { const m = ((z % 3) + 3) % 3, e = 0.12;
    return 0.03 * Math.min(Math.min(1, Math.max(0, m / e)),
      Math.min(1, Math.max(0, (0.55 - m) / e))) * (x > 0 ? 1 : 0.75); };
  const rows = drive(prof, -6, 60, 10).filter(r => r.z > 0);
  const pr = rows.slice(1).map((r, i) => (r.pitch - rows[i].pitch) / h);
  const acc = rows.slice(2).map((r, i) =>
    (r.bodyY - 2 * rows[i + 1].bodyY + rows[i].bodyY) / (h * h));
  console.log(`  pitchRateRMS ${(rms(pr) * DEG).toFixed(1)} deg/s, ` +
    `pitchPeak ${(peak(rows.map(r => r.pitch)) * DEG).toFixed(2)} deg, ` +
    `bodyYaccelRMS ${rms(acc).toFixed(2)} m/s^2`);
  ok(rms(pr) * DEG < 4, 'pitch-rate RMS < 4 deg/s (was 11.3)');
  ok(peak(rows.map(r => r.pitch)) * DEG < 0.2, 'pitch peak < 0.2 deg (was 0.33)');
  ok(peak(rows.map(r => r.res)) === 0, 'tyres planted: residual 0');
  ok(Math.min(...rows.map(r => r.contacts)) === 4, '4/4 contacts');
}

/* 2. kerb step 14 cm @3 m/s. Shipped: bodyY accel peak
      2304 m/s^2 (clamp teleport). Must be a spread-out rise. */
console.log('kerb step (no clamp teleport)');
{
  const rows = drive((x, z) => z > 0 ? 0.14 : 0, -6, 20, 3);
  const acc = rows.slice(2).map((r, i) =>
    (r.bodyY - 2 * rows[i + 1].bodyY + rows[i].bodyY) / (h * h));
  console.log(`  bodyYaccelPeak ${peak(acc).toFixed(1)} m/s^2, ` +
    `pitchPeak ${(peak(rows.map(r => r.pitch)) * DEG).toFixed(2)} deg`);
  ok(peak(acc) < 60, 'bodyY accel peak < 60 m/s^2 (was 2304)');
  ok(peak(rows.map(r => r.res)) === 0, 'tyres planted: residual 0');
}

/* 3. steep ramp still tracked, levels on top, no latch.
      30 deg @6: residual 0. @12: transient residual < 3.5 cm
      (extreme grade/speed; game bridge is ~13 deg). */
console.log('ramp tracking preserved');
for (const speed of [6, 12]) {
  const g = Math.tan(30 / DEG);
  const rows = drive((x, z) => z < 0 ? 0 : (z > 20 ? 20 * g : g * z),
    -8, 55, speed);
  const end = rows[rows.length - 1];
  console.log(`  30deg@${speed}: endPitch ${(end.pitch * DEG).toFixed(3)} deg, ` +
    `maxResidual ${(peak(rows.map(r => r.res)) * 100).toFixed(2)} cm, ` +
    `minContacts ${Math.min(...rows.map(r => r.contacts))}`);
  ok(Math.abs(end.pitch) < 0.1 / DEG, `levels on flat top @${speed} (no latch)`);
  ok(Math.min(...rows.map(r => r.contacts)) === 4, `4/4 contacts @${speed}`);
  ok(peak(rows.map(r => r.res)) < (speed === 6 ? 0.001 : 0.035),
    `tyre residual bounded @${speed}`);
}

/* 4. boat layer settles fast: roll/dive release + landing.
      Shipped settle-after-release: roll 1.50 s, dive 1.32 s. */
console.log('boat layer settle (stiffer + more damped)');
{
  const flat = { alignmentY: 1.73, alignmentPitch: 0, alignmentRoll: 0,
    speed: 16, yawRate: 0, grounded: true };
  function settle(input, key, thresh) {
    const dyn = createBodyDynamics({}); let peakV = 0, last = 2;
    for (let i = 0; i < 240 * 7; i++) {
      const t = i * h, o = dyn.update(h, input(t));
      peakV = Math.max(peakV, Math.abs(o[key]));
      if (t > 2 && Math.abs(o[key]) > thresh) last = t;
    }
    return { peakV, settle: last - 2 };
  }
  const roll = settle(t => ({ ...flat, latAccel: t < 2 ? 7 : 0 }),
    'roll', 0.5 / DEG);
  const dive = settle(t => ({ ...flat, longAccel: t < 2 ? -24 : 0 }),
    'pitch', 0.5 / DEG);
  console.log(`  roll peak ${(roll.peakV * DEG).toFixed(2)} deg settle ` +
    `${roll.settle.toFixed(2)}s; dive peak ${(dive.peakV * DEG).toFixed(2)} ` +
    `deg settle ${dive.settle.toFixed(2)}s`);
  ok(roll.peakV * DEG > 4 && roll.peakV * DEG < 6.5,
    'roll still boat-like (was 7.22 deg)');
  ok(roll.settle < 0.9, 'roll settles < 0.9 s after release (was 1.50)');
  ok(dive.settle < 0.7, 'dive settles < 0.7 s after release (was 1.32)');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
