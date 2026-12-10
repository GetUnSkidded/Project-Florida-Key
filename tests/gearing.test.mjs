/* Rev 17 GTA gearing; Rev 22 heavy-boat power curve. 
   Run: node tests/gearing.test.mjs */
import assert from 'node:assert';
import { shiftOutSpeed, shiftInSpeed, downshiftSpeed, selectGear,
  rpmFracForGear, netAccelAt, engineForceAt, GEARING_DEFAULTS }
  from '../js/systems/gearing.js';
import { createGroundSampler } from '../js/systems/groundSampler.js';
import { createVehiclePhysics } from '../js/systems/vehiclePhysics.js';
import { createEngineDriveModel } from '../js/systems/engineAudio.js';

let pass = 0;
function ok(c, m) { assert.ok(c, m); pass++; console.log('ok -', m); }
const MPH = 2.23694;
const flat = () => createGroundSampler(
  { deckAt: () => 1.73, distToRoad: () => 0, terrainHeight: () => 1.43 });

/* --- shift speeds: low gears unchanged, then converge --- */
ok(Math.abs(shiftOutSpeed(1) - 5.98) < 1e-9, 'gear1 shift unchanged 5.98 m/s');
ok(Math.abs(shiftOutSpeed(4) - 17.94) < 1e-9, 'gear4 shift unchanged 17.94 m/s');
ok(shiftOutSpeed(5) > 19.9 && shiftOutSpeed(5) < 20.2,
  'gear5 shift ~44.9 mph: ' + (shiftOutSpeed(5) * MPH).toFixed(1));
let prevGap = Infinity, mono = true, gapsShrink = true;
for (let g = 5; g <= 20; g++) {
  const gap = shiftOutSpeed(g) - shiftInSpeed(g);
  if (shiftOutSpeed(g) <= shiftInSpeed(g)) mono = false;
  if (gap >= prevGap) gapsShrink = false;
  prevGap = gap;
}
ok(mono, 'shift speeds strictly increase through gear 20');
ok(gapsShrink, 'gear speed spans shrink geometrically');
ok(shiftOutSpeed(50) < GEARING_DEFAULTS.shiftAsymptote &&
   shiftOutSpeed(50) > 23.5, 'shift asymptote 52.7 mph never crossed');
ok(selectGear(1, 22.35) === 8, 'gear 8 at 50 mph (was 5)');
ok(selectGear(8, 23.1) >= 9, 'keeps shifting past 50 mph');
ok(selectGear(9, 10) < 9 && selectGear(9, 10) >= 3,
  'downshifts walking down: ' + selectGear(9, 10));
ok(downshiftSpeed(8) < shiftInSpeed(8), 'downshift hysteresis below entry');

/* --- RPM sawtooth preserved in high gears --- */
const fracTop = rpmFracForGear(8, shiftOutSpeed(8));
const fracIn9 = rpmFracForGear(9, shiftInSpeed(9));
ok(Math.abs(fracTop - 0.92) < 1e-9, 'rpm frac 0.92 at shift point');
ok(fracTop - fracIn9 > 0.15,
  'high-gear shift rpm drop >15% span: ' + (fracTop - fracIn9).toFixed(2));

/* --- power curve shape --- */
ok(Math.abs(netAccelAt(13.41) - (7.0 * (1 - 13.41 / 38) - 0.0038 * 13.41 ** 2)) < 1e-9,
  'net accel exact Rev22 heavy curve at 30 mph');
ok(netAccelAt(45 / MPH) > 0.7 && netAccelAt(45 / MPH) < 1.3,
  'accel at 45 mph ~1.0: ' + netAccelAt(45 / MPH).toFixed(2));
ok(netAccelAt(50 / MPH) > 0.05 && netAccelAt(50 / MPH) < 0.2,
  'accel at 50 mph creep ~0.12: ' + netAccelAt(50 / MPH).toFixed(3));
ok(netAccelAt(51 / MPH) < netAccelAt(50 / MPH), 'accel keeps decaying past 50');
ok(engineForceAt(30) === 0, 'engine force zero well past asymptote (downhill drag-limited)');

/* --- full-throttle run: times, shifts, asymptote --- */
{
  const p = createVehiclePhysics({ ground: flat(), spawn: { x: 0, z: 0, heading: Math.PI / 2 } });
  const marks = {}, shifts = [];
  let prevGear = 1, t = 0;
  const targets = [30, 40, 45, 48, 50, 51, 52];
  for (let i = 0; i < 60 * 70; i++) {
    p.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    t += 1 / 60;
    for (const m of targets)
      if (!(m in marks) && p.state.speed * MPH >= m) marks[m] = t;
    if (p.state.gear !== prevGear) {
      shifts.push({ gear: p.state.gear, t, mph: p.state.speed * MPH });
      prevGear = p.state.gear;
    }
  }
  console.log('  marks s:', Object.fromEntries(
    Object.entries(marks).map(([k, v]) => [k + 'mph', v.toFixed(2)])));
  console.log('  shifts:', shifts.map(s =>
    `->${s.gear} @${s.t.toFixed(1)}s/${s.mph.toFixed(1)}mph`).join(' '));
  console.log('  speed@70s mph:', (p.state.speed * MPH).toFixed(2), 'gear', p.state.gear);
  ok(marks[30] > 2.4 && marks[30] < 3.3, '0-30 mph heavy launch ~2.85s: ' + marks[30].toFixed(2) + 's');
  ok(marks[45] > 5 && marks[45] < 6.8, '0-45 heavy ~5.9s: ' + marks[45].toFixed(2) + 's');
  ok(marks[50] > 12 && marks[50] < 16.5, '0-50 heavy ~14.3s: ' + marks[50].toFixed(2) + 's');
  ok(marks[51] - marks[50] > 3, '50->51 mph creep >3s: ' + (marks[51] - marks[50]).toFixed(1) + 's');
  ok(p.state.speed * MPH > 52 && p.state.speed * MPH < 54.1,
    'still creeping toward 54.1 asymptote at 70s: ' + (p.state.speed * MPH).toFixed(2));
  ok(p.state.gear >= 9, 'gear keeps counting: ' + p.state.gear);
  const intervals = shifts.slice(1).map((s, i) => s.t - shifts[i].t);
  ok(intervals[intervals.length - 1] > intervals[3] * 2,
    'shift intervals lengthen: ' + intervals.map(x => x.toFixed(1)).join(','));
  /* brake to stop: downshifts, no hunting/stuck gear */
  for (let i = 0; i < 60 * 4; i++) /* Rev22 weak brakes need ~4s */
    p.step(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: false });
  ok(p.state.gear === 1 || p.state.speed < 0, 'downshifted to 1st braking: gear ' + p.state.gear);
}

/* --- engine model agrees: gear + rpm at creep speeds --- */
{
  const m = createEngineDriveModel();
  let inp;
  for (let v = 0; v <= 22.35; v += 22.35 / 1200)
    inp = m.update(1 / 60, { speedMs: v, throttle: 1 });
  ok(inp.gear === 8, 'engine model gear 8 at 50 mph: ' + inp.gear);
  ok(inp.rpm > 4300 && inp.rpm < 5600, 'rpm mid-sawtooth at 50: ' + Math.round(inp.rpm));
  for (let i = 0; i < 180; i++) inp = m.update(1 / 60, { speedMs: 23.1, throttle: 1 });
  ok(inp.gear >= 9, 'engine model gear 9+ creeping: ' + inp.gear);
}
console.log(`\n${pass} checks passed`);
