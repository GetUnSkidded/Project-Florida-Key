// Rev30 mix: station 0.9, engine 0.44 (2x Rev29 0.22), radio-on
// engine duck 2/3 of doubled level (eff. 0.293), tune 0.1625.
// Engine RMS measured offline on real wasm at outputGain 0.5
// (idle -26.75 / cruise -15.47 / WOT -16.52 dBFS, staging 48);
// station source RMS assumptions from staging 57 (hot -8..-14).
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { RADIO_STATION_VOLUME, RADIO_THROTTLE_DUCK_DEPTH } from '../js/systems/carRadio.js';
import { ENGINE_AUDIO_CONFIG, setEngineTuningDuck, getEngineOutputDuck,
  setEngineRadioDuck, getEngineRadioDuck,
  _resetEngineAudioForTests } from '../js/systems/engineAudio.js';
import { createTuningSequence, RADIO_TUNE_GAIN, RADIO_STATIC_VOLUME,
  TUNING_CROSSFADE_MS, TUNING_STATION_DELAY_MS } from '../js/systems/radioStatic.js';

let passed = 0;
const ok = (name, cond) => { assert(cond, name); passed++; console.log('ok -', name); };
const db = (x) => 20 * Math.log10(x);
const engineAt = (rmsAtHalf) => rmsAtHalf + db(ENGINE_AUDIO_CONFIG.outputGain / 0.5);
const stationAt = (srcRms, throttle) =>
  srcRms + db(RADIO_STATION_VOLUME) + db(1 - RADIO_THROTTLE_DUCK_DEPTH * throttle);
const TUNE_RMS = -11.2 + db(RADIO_TUNE_GAIN); // asset mean + WebAudio gain

const idle = engineAt(-26.75), cruise = engineAt(-15.47), wot = engineAt(-16.52);
const radioDb = db(ENGINE_AUDIO_CONFIG.radioDuckGain);
const cruiseRadio = cruise + radioDb, wotRadio = wot + radioDb;
ok('engine doubled: outputGain 0.44, cruise ~-16.6 radio off',
  ENGINE_AUDIO_CONFIG.outputGain === 0.44 && Math.abs(cruise + 16.6) < 0.2);
ok('radio-on engine = 2/3 of doubled (eff 0.293, cruise ~-20.1)',
  Math.abs(ENGINE_AUDIO_CONFIG.radioDuckGain - 2 / 3) < 1e-9 &&
  Math.abs(cruiseRadio + 20.1) < 0.2);
ok('typical station (-16 src) over radio-ducked cruise engine (>2 dB)',
  stationAt(-16, 0.35) > cruiseRadio + 2);
ok('typical station foreground at WOT with radio duck',
  stationAt(-16, 1) > wotRadio + 2);
ok('hot station (-11 src) clearly foreground at cruise',
  stationAt(-11, 0.35) > cruiseRadio + 5);
ok('station foreground at idle (radio ducked)',
  stationAt(-16, 0) > idle + radioDb + 8);
ok('peak ceiling headroom: 0.89*0.44 = -8.2 dBFS, limiter idle',
  Math.abs(db(ENGINE_AUDIO_CONFIG.softClipCeiling *
    ENGINE_AUDIO_CONFIG.outputGain) + 8.2) < 0.2);
ok('throttle duck shallow (WOT cut < 1.5 dB)',
  -db(1 - RADIO_THROTTLE_DUCK_DEPTH) < 1.5);
// Tune separation with sidechain vs without.
const duckDb = db(ENGINE_AUDIO_CONFIG.tuneDuckGain);
ok('tune gain exactly quarter of Rev28 0.65', RADIO_TUNE_GAIN === 0.65 / 4);
ok('tune RMS in -28..-26 window (background bed, user: quarter it)', TUNE_RMS > -28 && TUNE_RMS < -26);
ok('tune ~10 dB under typical station (station held 0 while tuning anyway)',
  stationAt(-16, 0) - TUNE_RMS > 8 && stationAt(-16, 0) - TUNE_RMS < 12);
ok('tune still over sidechained+radio-ducked cruise engine',
  TUNE_RMS - (cruiseRadio + duckDb) > 0.5 &&
  TUNE_RMS - (cruiseRadio + duckDb) < 4);
ok('tune still over sidechained+radio-ducked WOT engine',
  TUNE_RMS - (wotRadio + duckDb) > 0.5 &&
  TUNE_RMS - (wotRadio + duckDb) < 5);
ok('sidechain deepened for doubled engine (0.3..0.45x)',
  ENGINE_AUDIO_CONFIG.tuneDuckGain >= 0.3 && ENGINE_AUDIO_CONFIG.tuneDuckGain <= 0.45);
ok('element fallback matched to WebAudio gain', RADIO_STATIC_VOLUME === RADIO_TUNE_GAIN);
ok('fade-out overlaps station fade-in (900ms tune, 150ms delay)',
  TUNING_CROSSFADE_MS === 900 && TUNING_STATION_DELAY_MS === 150 &&
  TUNING_STATION_DELAY_MS < TUNING_CROSSFADE_MS);

// Engine duck API: edge values, reset restores.
_resetEngineAudioForTests();
ok('duck starts at 1', getEngineOutputDuck() === 1);
ok('tuning duck engages', setEngineTuningDuck(true) === ENGINE_AUDIO_CONFIG.tuneDuckGain);
ok('tuning duck releases', setEngineTuningDuck(false) === 1);
ok('radio duck starts at 1 (full doubled level)', getEngineRadioDuck() === 1);
ok('radio on ducks engine to 2/3',
  Math.abs(setEngineRadioDuck(true) - 2 / 3) < 1e-9);
ok('radio off restores full doubled level', setEngineRadioDuck(false) === 1);
_resetEngineAudioForTests();
ok('reset clears radio duck', getEngineRadioDuck() === 1);

// Sequence notifies edges only; retarget keeps one dip; cancel/finish release.
{
  const edges = []; const calls = [];
  const seq = createTuningSequence({
    radioStatic: { durationSec: 3.07, start: () => calls.push('start'), stop: () => calls.push('stop') },
    radio: { setTuneDuck: () => {}, fadeTuneDuck: () => {} },
    onActiveChange: (a) => edges.push(a),
  });
  seq.tune(1); seq.tune(2); // rapid retarget: still one dip
  ok('one sidechain dip across retarget', edges.join() === 'true');
  seq.connected(2);
  ok('dip held through dramatic minimum', edges.join() === 'true');
  seq.cancel();
  ok('cancel releases sidechain', edges.join() === 'true,false');
  seq.tune(3); seq.cancel();
  ok('second tune dips/releases again', edges.join() === 'true,false,true,false');
}

// Per-frame clobber audit: main writes only station duck (shallow
// constant), never the tune element; sidechain wired via callback.
{
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  ok('main uses shallow duck constant', main.includes('1-RADIO_THROTTLE_DUCK_DEPTH'));
  ok('main never writes radioStatic volume', !/radioStatic\.volume/.test(main));
  ok('main wires engine sidechain', main.includes('setEngineTuningDuck'));
  ok('main wires radio-on engine duck', main.includes('setEngineRadioDuck') &&
    main.includes('onRadioActive'));
  const wiring = readFileSync(new URL('../js/systems/radioWiring.js', import.meta.url), 'utf8');
  ok('radioWiring reports radio active on station select',
    wiring.includes('onRadioActive(index>=0)'));
}
console.log(`\n${passed} checks passed`);
