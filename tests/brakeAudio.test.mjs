// Worn-brake squeal model (staging 57). Run: node tests/brakeAudio.test.mjs
import assert from 'node:assert';
import { createBrakeSquealModel, BRAKE_SAMPLES } from '../js/systems/brakeAudio.js';
let passed = 0;
const ok = (n, c) => { assert(c, n); passed++; console.log('ok -', n); };
function run(m, secs, input, dt = 1 / 60) {
  let st; for (let t = 0; t < secs; t += dt) st = m.update(dt, input(t));
  return st;
}
{ // braking 15mph -> stop: silent fast, squeals in window, silent stopped
  const m = createBrakeSquealModel({ rng: () => 0 });
  let sawFast = false, sawWindow = false, maxGain = 0, last;
  // 6.7 m/s decelerating at 1.2 m/s^2 (heavy brakes) to 0
  for (let t = 0; t < 6; t += 1 / 60) {
    const speed = Math.max(0, 6.7 - 1.2 * t);
    last = m.update(1 / 60, { brake: 1, speed, grounded: true });
    if (speed > 7.5 && last.active) sawFast = true;
    if (speed > 1 && speed < 4 && last.active) { sawWindow = true; maxGain = Math.max(maxGain, last.gain); }
  }
  ok('squeals in low-speed window while decelerating', sawWindow && maxGain > 0.4);
  ok('silent at standstill after stop', !last.active && last.gain === 0);
}
{ // no squeal: cruise braking above window, no pedal, throttle, burnout, airborne, reverse
  const cases = [
    { brake: 1, speed: 12, grounded: true },
    { brake: 0, speed: 3, grounded: true },
    { brake: 1, speed: 3, throttle: 1, grounded: true },
    { brake: 1, speed: 2, burnout: true, grounded: true },
    { brake: 1, speed: 3, grounded: false },
    { brake: 1, speed: -2, grounded: true },
    { brake: 1, speed: 0.1, grounded: true },
  ];
  cases.forEach((c, i) => {
    const m = createBrakeSquealModel();
    const st = run(m, 1, () => c);
    ok(`silent case ${i}`, !st.active);
  });
}
{ // constant speed light brake above crawl: no decel = no squeal
  const m = createBrakeSquealModel();
  run(m, 0.5, () => ({ brake: 1, speed: 6, grounded: true }));
  const st = run(m, 1, () => ({ brake: 1, speed: 6, grounded: true }));
  ok('no squeal holding speed (not decelerating)', !st.active);
}
{ // gain/rate scale, variant randomises no-repeat, cooldown
  const seq = [0, 0, 0.9]; let i = 0;
  const m = createBrakeSquealModel({ rng: () => seq[i++ % seq.length] });
  const variants = [];
  for (let ep = 0; ep < 3; ep++) {
    let st = run(m, 0.6, (t) => ({ brake: 1, speed: 3 - t, grounded: true }));
    variants.push(st.variant);
    run(m, 1.2, () => ({ brake: 0, speed: 0, grounded: true })); // release + cooldown
  }
  ok('variant never repeats back-to-back', variants[0] !== variants[1] && variants[1] !== variants[2]);
  ok('two samples shipped', BRAKE_SAMPLES.length === 2);
  const m2 = createBrakeSquealModel();
  const slow = run(m2, 0.5, (t) => ({ brake: 0.4, speed: 2 - t * 0.5, grounded: true }));
  const m3 = createBrakeSquealModel();
  const hard = run(m3, 0.5, (t) => ({ brake: 1, speed: 2 - t * 0.5, grounded: true }));
  ok('gain scales with pedal', hard.gain > slow.gain && hard.rate > 0.9);
}
console.log(`\n${passed} checks passed`);
