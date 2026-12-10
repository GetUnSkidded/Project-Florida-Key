/* js/systems/engineDriveModel.js — RevForge preset config +
   pure drive model: game state -> RevForge SoundInput
   (split from engineAudio.js Rev 18; re-exported there). */
import { selectGear, rpmFracForGear } from './gearing.js';
/* ---- config (move to js/core/config.js on integration if desired) ---- */
export var ENGINE_AUDIO_CONFIG = {
  preset: 'v8_cross_plane',   /* fallback id / status label (see presetJson) */
  /* STRAIGHT PIPE (2026-12-08, user: "loud, straight pipe, pretty
     quiet now"): the compiled v8_cross_plane preset has a SPORT
     exhaust (free-flowing muffler). RevForge accepts a full preset
     as JSON (createSound/createRevforgeNode {json}, worklet +
     main-thread), so we ship the same cross-plane V8 with the
     physical exhaust line swapped: exhaust 'straight' = straight-
     through pipe, no muffler/resonator/cat volumes in the transfer-
     matrix line (upstream docs/model.md: +21.5 dB vs stock,
     +12.6 dB vs sport at the tailpipe, before its output limiter);
     pops 'strong' = crackle/bangs on lift-off; insulation
     'stripped'; 5.7 L / 102 mm bore / OHV pushrod valvetrain
     (350 small-block character for the El Camino). Everything else
     identical to v8_cross_plane. Measured offline (tools/
     renderLevels.mjs): +16 dB(A) idle, +13 cruise, +17 WOT at the
     listener vs sport; 8 lift-off pops vs 0. */
  presetJson: {
    id: 'v8_straight_pipe', name: 'Cross-plane V8 straight pipe',
    description: 'Big, deep, rough. No muffler.',
    cylinders: 8, layout: 'cross_plane', displacementCc: 5700,
    boreMm: 102, redlineRpm: 6000, exhaust: 'straight',
    pops: 'strong', body: 'coupe', massKg: 1700, rimInch: 19,
    drive: 'rear', placement: 'front', insulation: 'stripped',
    routing: 'dual', camshaft: 'ohv'
  },
  workletUrl: 'assets/revforge/worklet.js',
  /* One entry = fetch it. Several = fetched and concatenated
     (chunked delivery if revforge.wasm ever exceeds the host's
     single-file cap, same pattern as the road model). Bytes are
     always fetched explicitly and magic-checked. */
  wasmUrls: ['assets/revforge/revforge.wasm'],
  /* Worklet loading order: 'blob' (fetched source via Blob URL),
     then 'url' (served URL straight to addModule), then the
     main-thread renderer. Set to [] to force main-thread. */
  workletAttempts: ['blob', 'url'],
  workletTimeoutMs: 4000,      /* per attempt; then fall through */
  mainThreadBuffer: 2048,      /* ScriptProcessor frames (plan B) */
  listener: 'outside',        /* behind the car, matching chase cam; 'cabin' also works */
  /* LOUD chain (Rev 13): drive 1.8 into a tanh soft-clip ceiling
     (0.89 = -1 dBFS) + safety limiter below. RevForge's own output
     limiter already caps raw peaks near 0 dBFS with a huge crest
     factor, so a plain compressor just squashed RMS (the old
     -12 dB / 6:1 stage is why it sounded quiet: WOT RMS -17 dBFS
     shipped). Soft-clip preserves RMS.
     HALF VOLUME (user, post-Rev 19): outputGain 0.5 AFTER the
     soft-clip, masterGain drive unchanged. Halving the pre-clip
     drive (1.8 -> 0.9) would only give -5.1..-5.9 dB out (the
     tanh gives some back) and would soften the clip character;
     post-clip x0.5 is exactly -6.02 dB at every level with the
     waveform/character bit-identical, just half amplitude.
     Measured offline (tools/measureLevels.mjs, real wasm):
     idle -20.7 -> -26.8 / cruise -9.5 -> -15.5 / WOT -10.5 ->
     -16.5 dBFS RMS, peaks <= -7.4, lift-off pops unchanged (8).
     Engine now sits under the radio at cruise instead of over
     it; radio/creaks/static relatively +6 dB (see INTEGRATION).
     REV26 (user: car still overpowers radio + tune inaudible):
     outputGain 0.5 -> 0.28, another -5.0 dB post-clip. Measured
     chain becomes idle -31.8 / cruise -20.5 / WOT -21.6 dBFS RMS,
     at/under a typical station at the new 0.62 station volume.
     REV27: outputGain 0.28 -> 0.22 (-2.1 dB more; user: station
     still not loud, tune still inaudible). Cruise -22.6, idle -33.9.
     tuneDuckGain: while the tuning sweep plays, engine output is
     sidechained. Rev28 shallower 0.30 -> 0.50 (-6.0 dB): tune is
     now -15.0 dBFS, still ~13 dB over ducked cruise engine.
     REV30 (user): engine 2x LOUDER — outputGain 0.22 -> 0.44
     (+6.02 dB post-clip, character unchanged; cruise -16.6,
     WOT -17.6, idle -27.9 RMS; peak ceiling 0.89*0.44 = -8.2
     dBFS, limiter at -2 still never engaged). With the radio
     ON the engine ducks to radioDuckGain = 2/3 of that NEW
     level (effective 0.293 = 1.33x the Rev29 level, cruise
     -20.1) via setEngineRadioDuck; radio off = full 0.44.
     tuneDuckGain deepened 0.50 -> 0.35 so the quartered tune
     bed (-27.0 RMS) stays ~2 dB over the sidechained engine
     even with the radio-on duck stacked. */
  masterGain: 1.8,
  outputGain: 0.44,
  radioDuckGain: 2 / 3,
  tuneDuckGain: 0.35,
  softClipCeiling: 0.89,
  idleRpm: 750,
  redlineRpm: 6000,           /* v8_cross_plane redline */
  launchRpm: 3200,            /* clutch-slip flare pulling away */
  /* GTA gearing (Rev 17): endless gears from gearing.js — shift
     speeds converge toward 52.7 mph, gear number keeps counting
     (6,7,8,...), RPM sawtooth preserved per gear. Physics uses
     the same selectGear(), so sound/HUD/physics agree. */
  reverseTopSpeed: 9,
  shiftClutchS: 0.22,         /* clutch-out dip on a gear change */
  crankS: 0.8                 /* starter-motor sound on first start */
};

/* ---- pure drive model: game state -> RevForge SoundInput ----
   Exported separately so it can be unit-tested without audio. */
export function createEngineDriveModel(cfg){
  cfg = cfg || ENGINE_AUDIO_CONFIG;
  var s = { time:0, rpm:0, gear:1, load:0, clutch:1, crankLeft:cfg.crankS, shiftLeft:0 };
  function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
  return {
    state: s,
    update: function(dt, car){
      dt = clamp(dt || 0, 0, 0.1);
      s.time += dt;
      var speed = car.speedMs || 0;              /* signed, + forward */
      var absSpeed = Math.abs(speed);
      var throttle = clamp(car.throttle || 0, 0, 1);
      var brake = clamp(car.brake || 0, 0, 1);
      var handbrake = clamp(car.handbrake || 0, 0, 1);
      /* --- gear selection with hysteresis (endless, gearing.js) --- */
      var prevGear = s.gear;
      if(speed < -0.3) s.gear = -1;
      else if(s.gear < 1) s.gear = 1;
      else s.gear = selectGear(s.gear, absSpeed);
      /* brake-standstill revving reads as neutral */
      var neutralRev = absSpeed < 0.5 && brake > 0.3 && throttle > 0.05;
      if(neutralRev) s.gear = 0;
      if(s.gear !== prevGear && s.gear > 0 && prevGear > 0) s.shiftLeft = cfg.shiftClutchS;
      s.shiftLeft = Math.max(0, s.shiftLeft - dt);
      s.clutch = s.shiftLeft > 0 ? 0 : 1;

      /* --- rpm target --- */
      var span = cfg.redlineRpm - cfg.idleRpm, target;
      if(s.gear === 0){
        target = cfg.idleRpm + throttle * span;
      } else if(s.gear === -1){
        target = cfg.idleRpm + span * 0.7 * Math.min(absSpeed / cfg.reverseTopSpeed, 1)
               + throttle * 500;
      } else {
        target = cfg.idleRpm + span * rpmFracForGear(s.gear, absSpeed);
        /* clutch-slip flare pulling away, fading as the car hooks up */
        var flare = cfg.idleRpm + throttle * (cfg.launchRpm - cfg.idleRpm)
                  * Math.exp(-absSpeed / 6);
        target = Math.max(target, flare);
      }
      target = clamp(target, cfg.idleRpm, cfg.redlineRpm);

      /* --- crank, then ease rpm toward target (falls slower: engine braking) --- */
      var cranking = s.crankLeft > 0;
      if(cranking){
        s.crankLeft -= dt;
        s.rpm += (cfg.idleRpm - s.rpm) * Math.min(1, dt * 2.5);
      } else {
        var rate = target > s.rpm ? 3.5 : (throttle > 0.05 ? 2.2 : 1.6);
        s.rpm += (target - s.rpm) * (1 - Math.exp(-rate * dt));
      }
      s.rpm = clamp(s.rpm, 0, cfg.redlineRpm + 150);

      /* --- load: share of full-load torque (drives exhaust bark/pops) --- */
      var loadTarget = throttle;
      if(s.clutch === 0) loadTarget *= 0.25;
      if(absSpeed < 1 && s.gear > 0) loadTarget *= 0.65;   /* slipping away */
      if(throttle < 0.05 && absSpeed > 3) loadTarget = 0.04; /* overrun */
      s.load += (loadTarget - s.load) * (1 - Math.exp(-6 * dt));

      /* --- tyre slip for squeal: handbrake + drift, muted off-asphalt --- */
      var surfaceFactor = (car.surface === 'grass' || car.surface === 'sand'
                        || car.surface === 'water') ? 0.25 : 1;
      var slip = Math.max(handbrake * Math.min(absSpeed * 0.55, 8),
                          Math.abs(car.driftMs || 0)) * surfaceFactor;

      return {
        time: s.time,
        rpm: s.rpm,
        throttle: throttle,
        load: clamp(s.load, 0, 1),
        gear: s.gear,
        clutch: s.clutch,
        speedMs: speed,
        wheelSlipMs: slip,
        cut: s.rpm > cfg.redlineRpm - 150 && throttle > 0.8,  /* rev limiter */
        cranking: cranking
      };
    }
  };
}

