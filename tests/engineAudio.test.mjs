/* Headless checks for the pure drive model (no audio, no RevForge
   wasm): idle/crank, launch flare, gear shifts, cruise rpm, overrun,
   reverse, neutral rev, handbrake slip, limiter cut. Run:
   node tests/engineAudio.test.mjs */
import { createEngineDriveModel, ENGINE_AUDIO_CONFIG } from '../js/systems/engineAudio.js';

let pass = 0, fail = 0;
function check(name, cond, extra){
  if(cond){ pass++; console.log('ok  ', name); }
  else { fail++; console.log('FAIL', name, extra ?? ''); }
}
function run(model, seconds, car){
  let input;
  for(let t = 0; t < seconds; t += 1/60) input = model.update(1/60, car);
  return input;
}

/* crank -> idle at spawn */
let m = createEngineDriveModel();
let i = run(m, 0.4, { speedMs: 0, throttle: 0 });
check('cranking flag during start', i.cranking === true);
i = run(m, 2, { speedMs: 0, throttle: 0 });
check('settles at idle', Math.abs(i.rpm - ENGINE_AUDIO_CONFIG.idleRpm) < 60, i.rpm);
check('gear 1 at standstill', i.gear === 1);

/* launch flare then hook up */
i = run(m, 0.7, { speedMs: 1.5, throttle: 1 });
check('launch flare above 2000 rpm', i.rpm > 2000, i.rpm);
check('load high on throttle', i.load > 0.4, i.load);

/* full-throttle run through the gears to top speed */
let gearsSeen = new Set(), clutchDips = 0, prevClutch = 1;
for(let v = 0; v <= 22.35; v += 22.35/600){
  i = m.update(1/60, { speedMs: v, throttle: 1 });
  gearsSeen.add(i.gear);
  if(i.clutch === 0 && prevClutch === 1) clutchDips++;
  prevClutch = i.clutch;
}
check('reaches 8th by 50 mph (GTA endless gears)', i.gear === 8, i.gear);
check('visited gears 1-8', [1,2,3,4,5,6,7,8].every(g => gearsSeen.has(g)), [...gearsSeen]);
check('clutch dips on shifts', clutchDips >= 3, clutchDips);
i = run(m, 3, { speedMs: 22.35, throttle: 0.55 });
check('50 mph rpm mid-sawtooth in 8th (4300-5600)', i.rpm > 4300 && i.rpm < 5600, i.rpm);

/* lift-off: overrun load near zero, rpm follows road down */
i = run(m, 2, { speedMs: 12, throttle: 0 });
check('overrun load low', i.load < 0.1, i.load);
check('downshifted by 12 m/s', i.gear <= 4 && i.rpm > 3000, i.gear + ' @ ' + Math.round(i.rpm));

/* reverse */
i = run(m, 1.5, { speedMs: -5, throttle: 0.6 });
check('reverse gear -1', i.gear === -1, i.gear);
check('reverse rpm above idle', i.rpm > ENGINE_AUDIO_CONFIG.idleRpm + 300, i.rpm);

/* neutral rev: brake held, throttle blipped */
i = run(m, 1.5, { speedMs: 0, throttle: 0.9, brake: 1 });
check('neutral gear 0', i.gear === 0, i.gear);
check('neutral revs high', i.rpm > 4500, i.rpm);

/* handbrake slip + surface muting */
m = createEngineDriveModel(); run(m, 1.5, { speedMs: 15, throttle: 0.5 });
i = m.update(1/60, { speedMs: 15, throttle: 0, handbrake: 1, surface: 'asphalt' });
check('handbrake tyre slip', i.wheelSlipMs > 4, i.wheelSlipMs);
i = m.update(1/60, { speedMs: 15, throttle: 0, handbrake: 1, surface: 'grass' });
check('grass slip muted', i.wheelSlipMs < 2.5, i.wheelSlipMs);

/* rev limiter cut in neutral at full throttle */
m = createEngineDriveModel(); run(m, 1.5, { speedMs: 0, throttle: 0 });
i = run(m, 3, { speedMs: 0, throttle: 1, brake: 1 });
check('limiter cut at redline', i.cut === true && i.rpm > ENGINE_AUDIO_CONFIG.redlineRpm - 200, i.rpm);

/* straight-pipe config (23-straight-pipe) */
check('presetJson is straight pipe', ENGINE_AUDIO_CONFIG.presetJson.exhaust === 'straight');
check('presetJson pops strong', ENGINE_AUDIO_CONFIG.presetJson.pops === 'strong');
check('presetJson cross-plane V8', ENGINE_AUDIO_CONFIG.presetJson.cylinders === 8
  && ENGINE_AUDIO_CONFIG.presetJson.layout === 'cross_plane');
check('master gain loud (pre-clip drive)', ENGINE_AUDIO_CONFIG.masterGain >= 1.6, ENGINE_AUDIO_CONFIG.masterGain);
check('output gain Rev30 mix (0.44 = 2x Rev29 0.22, post-clip)',
  ENGINE_AUDIO_CONFIG.outputGain === 0.44, ENGINE_AUDIO_CONFIG.outputGain);
check('radio-on duck is 2/3 of doubled level',
  Math.abs(ENGINE_AUDIO_CONFIG.radioDuckGain - 2 / 3) < 1e-9 &&
  Math.abs(ENGINE_AUDIO_CONFIG.outputGain * ENGINE_AUDIO_CONFIG.radioDuckGain
    - 0.22 * 4 / 3) < 1e-9, ENGINE_AUDIO_CONFIG.radioDuckGain);
check('peak ceiling headroom (0.89*0.44 under limiter -2dBFS)',
  ENGINE_AUDIO_CONFIG.softClipCeiling * ENGINE_AUDIO_CONFIG.outputGain < 0.8);
check('soft clip ceiling -1dBFS-ish', ENGINE_AUDIO_CONFIG.softClipCeiling > 0.8
  && ENGINE_AUDIO_CONFIG.softClipCeiling < 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
