/* Trigger-logic tests for suspensionAudio (pure, no audio).
   Run: node tests/suspensionAudio.test.mjs */
import { createCreakTrigger, CREAK_DEFAULTS } from '../js/systems/suspensionAudio.js';

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; } else { fail++; console.log('FAIL:', name); }
}
function seqRng(vals) { let i = 0; return () => vals[i++ % vals.length]; }
const DT = 1 / 60;
function run(trig, seconds, inputFn) {
  const events = [];
  for (let t = 0; t < seconds; t += DT) {
    const ev = trig.update(DT, inputFn(t));
    if (ev) events.push({ t, ...ev });
  }
  return events;
}
const cruise = { heaveVel: 0.01, pitchVel: 0.01, rollVel: 0.01, speed: 20, grounded: true };

/* 1. steady cruise: silent */
{
  const tr = createCreakTrigger({ rng: seqRng([0.1]) });
  ok(run(tr, 10, () => cruise).length === 0, 'steady cruise silent');
}
/* 2. parked with rocking body: silent (speed gate) */
{
  const tr = createCreakTrigger({ rng: seqRng([0.1]) });
  const ev = run(tr, 5, t => ({ heaveVel: 0.4 * Math.sin(t * 6), pitchVel: 0, rollVel: 0, speed: 0, grounded: true }));
  ok(ev.length === 0, 'parked silent');
}
/* 3. airborne: no road creaks */
{
  const tr = createCreakTrigger({ rng: seqRng([0.1]) });
  const ev = run(tr, 5, t => ({ heaveVel: 0.4 * Math.sin(t * 6), pitchVel: 0.5, rollVel: 0, speed: 25, grounded: false }));
  ok(ev.length === 0, 'airborne silent');
}
/* 4. crest float: heaveVel pulse fires once, gain in range */
{
  const tr = createCreakTrigger({ rng: seqRng([0.2, 0.5]) });
  const ev = run(tr, 3, t => ({
    heaveVel: t > 1 && t < 1.6 ? 0.30 * Math.sin((t - 1) / 0.6 * Math.PI) : 0,
    pitchVel: 0, rollVel: 0, speed: 18, grounded: true }));
  ok(ev.length === 1, 'crest fires once (' + ev.length + ')');
  ok(ev[0] && ev[0].gain >= CREAK_DEFAULTS.gainMin && ev[0].gain <= CREAK_DEFAULTS.gainMax, 'crest gain in mix range');
  ok(ev[0] && ev[0].rate >= CREAK_DEFAULTS.rateMin && ev[0].rate <= CREAK_DEFAULTS.rateMax, 'rate randomised in range');
}
/* 5. sustained hard corner (activity stays high): one creak, no machine-gun */
{
  const tr = createCreakTrigger({ rng: seqRng([0.3]) });
  const ev = run(tr, 6, () => ({ heaveVel: 0, pitchVel: 0, rollVel: 0.5, speed: 15, grounded: true }));
  ok(ev.length >= 2 && ev.length <= 3, 'sustained load re-fires at sustain interval, no machine-gun (' + ev.length + ' in 6s)');
}
/* 6. repeated bumps: rate-limited to >= minInterval apart */
{
  const tr = createCreakTrigger({ rng: seqRng([0.1, 0.4, 0.7, 0.2, 0.9]) });
  const ev = run(tr, 10, t => ({
    heaveVel: (t % 0.4) < 0.15 ? 0.35 : 0, pitchVel: 0, rollVel: 0,
    speed: 12, grounded: true }));
  ok(ev.length >= 3, 'repeated bumps creak (' + ev.length + ')');
  let spaced = true;
  for (let i = 1; i < ev.length; i++)
    if (ev[i].t - ev[i - 1].t < CREAK_DEFAULTS.minInterval - DT) spaced = false;
  ok(spaced, 'min interval respected');
  let noRepeat = true;
  for (let i = 1; i < ev.length; i++)
    if (ev[i].variant === ev[i - 1].variant) noRepeat = false;
  ok(noRepeat, 'variant never repeats back-to-back');
}
/* 7. intensity -> gain monotonic */
{
  const gains = [0.15, 0.25, 0.40].map(hv => {
    const tr = createCreakTrigger({ rng: seqRng([0.5]) });
    const ev = run(tr, 1, () => ({ heaveVel: hv, pitchVel: 0, rollVel: 0, speed: 20, grounded: true }));
    return ev.length ? ev[0].gain : 0;
  });
  ok(gains[0] > 0 && gains[1] > gains[0] && gains[2] > gains[1],
     'gain scales with intensity ' + gains.map(g => g.toFixed(3)).join('/'));
}
/* 8. landing: deeper, louder, bypasses speed gate, seeded seq no fire */
{
  const tr = createCreakTrigger({ rng: seqRng([0.5, 0.5]) });
  let ev = run(tr, 0.5, () => ({ ...cruise, speed: 0, landingSeq: 3, landingFall: 5 }));
  ok(ev.length === 0, 'initial landingSeq seed does not fire');
  ev = run(tr, 0.5, () => ({ ...cruise, speed: 0, landingSeq: 4, landingFall: 5 }));
  ok(ev.length === 1 && ev[0].landing === true, 'landing fires');
  ok(ev[0] && ev[0].rate < 0.9, 'landing rate deep (' + (ev[0] && ev[0].rate.toFixed(2)) + ')');
  ok(ev[0] && ev[0].gain > CREAK_DEFAULTS.gainMax * 0.8, 'landing gain strong');
  const tr2 = createCreakTrigger({ rng: seqRng([0.5]) });
  run(tr2, 0.2, () => ({ ...cruise, landingSeq: 0, landingFall: 0 }));
  const soft = run(tr2, 0.5, () => ({ ...cruise, landingSeq: 1, landingFall: 0.5 }));
  ok(soft.length === 0, 'soft touchdown (<1.2 m/s) silent');
}
/* 9. wheel compression rate alone can trigger (kerb) */
{
  const tr = createCreakTrigger({ rng: seqRng([0.5]) });
  const ev = run(tr, 2, t => ({
    heaveVel: 0, pitchVel: 0, rollVel: 0, speed: 8, grounded: true,
    wheelCompression: [t > 1 ? 0.09 : 0, 0, 0, 0] }));
  ok(ev.length >= 1, 'compression step triggers');
}
/* 10. garbage input: no NaN, no throw */
{
  const tr = createCreakTrigger({ rng: seqRng([0.5]) });
  const ev = run(tr, 1, () => ({ heaveVel: NaN, pitchVel: undefined, speed: 'x', wheelCompression: [NaN, 0, 0, 0] }));
  ok(ev.length === 0, 'garbage input silent');
}

/* 11. slow corner lean: load displacement fires once on load-up */
{
  const tr = createCreakTrigger({ rng: seqRng([0.5]) });
  const ev = run(tr, 8, t => ({ heaveVel: 0, pitchVel: 0, rollVel: 0.03,
    roll: t < 2 ? 0.08 * t / 2 : (t < 6 ? 0.08 : 0.08 * (8 - t) / 2),
    speed: 15, grounded: true }));
  ok(ev.length >= 1 && ev.length <= 3, 'slow lean load-up creaks, sustain-limited (' + ev.length + ')');
}
/* 12. Rev22: gentle body rock (activity peak ~0.34) no longer
   creaks — threshold 0.50 requires real suspension work;
   cruise-level activity (~0.02) silent as before */
{
  const tr = createCreakTrigger({ rng: seqRng([0.5]) });
  const ev = run(tr, 20, t => ({ heaveVel: 0.05 * Math.sin(t * 1.7),
    pitchVel: 0.04 * Math.sin(t * 0.9), rollVel: 0.075 * Math.sin(t * 0.9 + 1),
    roll: 0.045 * Math.sin(t * 0.9), speed: 12, grounded: true }));
  ok(ev.length === 0, 'gentle body rock below threshold, silent (' + ev.length + ' in 20s)');
}
/* 13. Rev19: gain comes from captured peak, not rising edge —
   a hard pulse must exceed gainMin by a wide margin */
{
  const tr = createCreakTrigger({ rng: seqRng([0.5]) });
  const ev = run(tr, 2, t => ({
    heaveVel: t > 1 && t < 1.5 ? 0.30 * Math.sin((t - 1) / 0.5 * Math.PI) : 0,
    pitchVel: 0, rollVel: 0, speed: 18, grounded: true }));
  ok(ev.length === 1 && ev[0].gain > CREAK_DEFAULTS.gainMin + 0.06,
     'peak-capture gain well above minimum (' + (ev[0] && ev[0].gain.toFixed(3)) + ')');
}
/* 14. Rev22 sensitivity defaults: threshold well above gentle-rock
   peak (~0.34) so creaks require real work, intervals lengthened;
   gains stay an audible layer (Rev19 regression vs inaudible mix),
   anchored at gainRefIntensity; Rev28 gain assertions below */
ok(CREAK_DEFAULTS.threshold >= 0.45, 'threshold requires real suspension work');
ok(CREAK_DEFAULTS.minInterval >= 1.8 && CREAK_DEFAULTS.sustainInterval >= 3.5,
   'intervals lengthened, less eager');
/* Rev30: a little more audible — Rev28 curve x1.45 (+3.2 dB),
   still well under pre-Rev28 (0.38/0.95/1.15), threshold kept */
ok(Math.abs(CREAK_DEFAULTS.gainMin - 0.15 * 1.45) < 0.01 &&
   Math.abs(CREAK_DEFAULTS.gainMax - 0.38 * 1.45) < 0.01 &&
   Math.abs(CREAK_DEFAULTS.landingGainMax - 0.46 * 1.45) < 0.01,
   'Rev30 creak gains +3.2 dB over Rev28');
ok(CREAK_DEFAULTS.gainMax < 0.95 && CREAK_DEFAULTS.landingGainMax < 1.15,
   'still under pre-Rev28 creak level');
ok(CREAK_DEFAULTS.threshold === 0.50, 'threshold unchanged (volume, not sensitivity)');
ok(CREAK_DEFAULTS.gainRefIntensity < CREAK_DEFAULTS.threshold,
   'gain anchor below threshold (fired creaks keep Rev19 level)');
console.log(`suspensionAudio: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
