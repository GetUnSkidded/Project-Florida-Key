/* js/systems/suspensionAudio.js — old land-yacht suspension
   creaks/groans, triggered by the boat bodyDynamics layer.

   Samples: the user's own suspension sounds (Drive folder
   1PXTFRB-ltCnOd6EXymL2mS5oGm6YrKeX, SuspensionSounds.zip,
   9 ogg variants) under assets/audio/creaks/creak-1..9.mp3,
   peak-normalised -3.4 dBFS. Variant is randomised per creak
   (never the same twice in a row) + playback rate randomised.
   Rev19 audit: it was mixed SO low (~37 dB under the engine,
   gain pinned at minimum by rising-edge math, gentle body rock
   below threshold) the user could not hear it at all; gains were
   raised so a creak that fires is audible. Rev22 (staging 54):
   the user then found them too SENSITIVE — threshold back up to
   0.50 (gentle rock peaks ~0.34 in sim, so it no longer creaks;
   crests/kerbs/rough/landings still do), sustain/min intervals
   lengthened. Gain curve anchored at intensity 0.30 so raising
   the threshold does not quieten the creaks that do fire.
   Rev28 (staging 78): user — still too LOUD (sensitivity fine,
   threshold unchanged 0.50). Whole gain curve scaled x0.4
   (-8 dB): hard-event peaks ~-12 dBFS, still audible over the
   Rev27 engine (cruise RMS ~-22.6), no longer a lead sound.
   Rev30: a little MORE audible (engine now 2x): curve x1.45
   (+3.2 dB, still ~4.8 dB under pre-Rev28), threshold 0.50.
   Rate-limited, randomised variant + playback-rate so it never
   machine-guns or repeats obviously.

   Trigger model (pure logic in createCreakTrigger, unit-tested):
   "activity" is a normalised blend of bodyDynamics offset
   velocities (heave m/s, pitch/roll rad/s) plus optional
   per-wheel compression rate. A creak fires on the RISING edge
   of activity through a threshold — i.e. when the suspension
   starts working (crest float, corner lean load-up, brake
   dive, kerb) — not continuously while it stays loaded.
   Volume + playback rate scale with intensity. A landing
   (input.landingSeq change with landingFall m/s, fed from
   vehiclePhysics) forces a deeper, lower-pitched creak whose
   gain scales with fall speed — this composes with airtime:
   bigger drop = bigger groan on touchdown.

   Audio: own AudioContext (same pattern as ambientAudio),
   nothing fetched until first user gesture. Single mute owner
   stays in main.js: call setSuspensionMuted(muted) from the
   same toggleSound() that drives ambient/engine/radio.
   Depends on: nothing (assets under assets/audio/creaks/). */

export var CREAK_SAMPLES = [
  'assets/audio/creaks/creak-1.mp3',
  'assets/audio/creaks/creak-2.mp3',
  'assets/audio/creaks/creak-3.mp3',
  'assets/audio/creaks/creak-4.mp3',
  'assets/audio/creaks/creak-5.mp3',
  'assets/audio/creaks/creak-6.mp3',
  'assets/audio/creaks/creak-7.mp3',
  'assets/audio/creaks/creak-8.mp3',
  'assets/audio/creaks/creak-9.mp3'
];

export var CREAK_DEFAULTS = {
  /* activity normalisation: velocity that counts as 1.0.
     Typical bodyDynamics peaks: heaveVel ~0.3 m/s (crest),
     pitchVel/rollVel ~0.4-0.55 rad/s (dive/lean). */
  heaveVelRef: 0.25,     /* m/s */
  pitchVelRef: 0.35,     /* rad/s */
  rollVelRef: 0.28,      /* rad/s */
  compressionRateRef: 0.45, /* m/s, max |d(wheelCompression)/dt| */
  /* load-displacement refs: slow corner lean / brake dive have
     low offset VELOCITY but real spring load; |offset|/ref,
     weighted, lets load-up crossing fire once (re-arms on unload) */
  heaveRef: 0.08, pitchRef: 0.07, rollRef: 0.09, loadWeight: 0.75,
  threshold: 0.50,       /* rising-edge activity to fire (Rev22: was 0.30, too sensitive — gentle rock peaks ~0.34, real crest/kerb/rough activity 0.65-1.7) */
  rearmLevel: 0.28,      /* activity must fall below this to re-arm */
  minInterval: 2.0,      /* s between creaks (anti machine-gun; Rev22 was 1.3) */
  peakHold: 0.07,        /* s to capture activity peak before firing (gain from peak, not edge) */
  sustainInterval: 4.0,  /* s; repeat creak while activity stays high (Rev22 was 2.2, less eager) */
  landingMinInterval: 0.35, /* s; landings may interrupt sooner */
  minSpeed: 1.5,         /* m/s; silent parked / crawling */
  /* mix: samples are peak-normalised ~-3 dBFS; these gains keep
     creaks a low realism layer under engine/radio. */
  gainMin: 0.22,         /* at gainRefIntensity (Rev30: 0.15 -> 0.22, +3.3 dB; Rev28 cut 0.38 -> 0.15) */
  gainRefIntensity: 0.30, /* gain-curve anchor, fixed: Rev22 threshold rise must not quieten fired creaks */
  gainMax: 0.55,         /* at intensity >= 1.6 (Rev30: 0.38 -> 0.55, +3.2 dB; pre-Rev28 0.95) */
  landingGainMax: 0.67,  /* hard landing ceiling (Rev30: 0.46 -> 0.67, +3.3 dB; pre-Rev28 1.15) */
  rateMin: 0.88, rateMax: 1.12,  /* randomised playback rate */
  landingRate: 0.78,     /* deeper groan on touchdown */
  masterGain: 1.0
};

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function finite(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }

/* Pure trigger logic — no audio, no DOM. rng injectable for tests.
   update(dt, input) -> null | {intensity, gain, rate, variant,
   landing:boolean}. input fields (all optional except dt):
     heaveVel, pitchVel, rollVel   bodyDynamics offset velocities
     heave, pitch, roll            bodyDynamics offsets (load)
     wheelCompression[4]           metres, + compressed (rate derived)
     speed                         m/s signed
     grounded                      bool (default true)
     landingFall, landingSeq       touchdown event (seq increments)
   Variant is an index into CREAK_SAMPLES, never the same twice
   in a row. */
export function createCreakTrigger(opts) {
  opts = opts || {};
  var cfg = {}, k;
  for (k in CREAK_DEFAULTS) cfg[k] = CREAK_DEFAULTS[k];
  if (opts.config) for (k in opts.config) cfg[k] = opts.config[k];
  var rng = opts.rng || Math.random;
  var variantCount = opts.variantCount || CREAK_SAMPLES.length;

  var time = 0, lastFire = -1e9, armed = true;
  var prevCompression = null, lastLandingSeq = null, lastVariant = -1;
  var activity = 0;
  var pending = null; /* {fireAt, peak} peak-capture before firing */

  function pickVariant() {
    if (variantCount <= 1) return 0;
    var v = Math.floor(rng() * variantCount) % variantCount;
    if (v === lastVariant) v = (v + 1) % variantCount;
    lastVariant = v;
    return v;
  }
  function gainFor(intensity, landing) {
    var t = clamp((intensity - cfg.gainRefIntensity) / 0.8, 0, 1);
    var g = cfg.gainMin + (cfg.gainMax - cfg.gainMin) * t;
    return landing ? Math.min(cfg.landingGainMax, g * 1.5) : g;
  }

  function update(dt, input) {
    input = input || {};
    dt = clamp(finite(dt, 0), 0, 0.1);
    time += dt;

    /* --- activity from suspension velocities --- */
    var h = finite(input.heaveVel, 0) / cfg.heaveVelRef;
    var p = finite(input.pitchVel, 0) / cfg.pitchVelRef;
    var r = finite(input.rollVel, 0) / cfg.rollVelRef;
    var compRate = 0;
    if (input.wheelCompression && dt > 0) {
      if (prevCompression) {
        for (var i = 0; i < 4; i++) {
          var d = Math.abs((finite(input.wheelCompression[i], 0) -
                            prevCompression[i]) / dt);
          if (d > compRate) compRate = d;
        }
      }
      prevCompression = [finite(input.wheelCompression[0], 0),
                         finite(input.wheelCompression[1], 0),
                         finite(input.wheelCompression[2], 0),
                         finite(input.wheelCompression[3], 0)];
    }
    var c = compRate / cfg.compressionRateRef;
    var lh = finite(input.heave, 0) / cfg.heaveRef;
    var lp = finite(input.pitch, 0) / cfg.pitchRef;
    var lr = finite(input.roll, 0) / cfg.rollRef;
    var load = cfg.loadWeight * Math.sqrt(lh * lh + lp * lp + lr * lr);
    activity = Math.sqrt(h * h + p * p + r * r + 0.5 * c * c + load * load);

    var speed = Math.abs(finite(input.speed, 0));
    var grounded = input.grounded !== false;

    /* --- landing event (airtime touchdown) --- */
    if (input.landingSeq !== undefined && input.landingSeq !== null) {
      if (lastLandingSeq === null) {
        lastLandingSeq = input.landingSeq; /* seed, don't fire */
      } else if (input.landingSeq !== lastLandingSeq) {
        lastLandingSeq = input.landingSeq;
        var fall = Math.abs(finite(input.landingFall, 0));
        if (fall >= 1.2 && time - lastFire >= cfg.landingMinInterval) {
          lastFire = time; armed = false;
          var li = clamp(0.6 + fall / 6, 0.6, 1.8);
          return { intensity: li, gain: gainFor(li, true),
                   rate: cfg.landingRate * (0.95 + rng() * 0.1),
                   variant: pickVariant(), landing: true };
        }
      }
    }

    /* --- rising-edge creak with peak capture ---
       Rev19: gain used to be computed AT the rising edge, where
       intensity ~= threshold by construction, so gain was pinned
       near gainMin forever. Now the edge starts a short peakHold
       window and the creak fires with gain from the captured peak.
       Sustained activity (long rock / rough road) re-fires every
       sustainInterval without needing a full re-arm. */
    if (activity < cfg.rearmLevel) armed = true;
    if (pending) {
      if (activity > pending.peak) pending.peak = activity;
      if (time >= pending.fireAt) {
        var peak = pending.peak; pending = null;
        lastFire = time;
        return { intensity: peak, gain: gainFor(peak, false),
                 rate: cfg.rateMin + rng() * (cfg.rateMax - cfg.rateMin),
                 variant: pickVariant(), landing: false };
      }
      return null;
    }
    var edge = armed && time - lastFire >= cfg.minInterval;
    var sustain = !armed && time - lastFire >= cfg.sustainInterval;
    if (grounded && speed >= cfg.minSpeed &&
        activity >= cfg.threshold && (edge || sustain)) {
      armed = false;
      pending = { fireAt: time + cfg.peakHold, peak: activity };
    }
    return null;
  }

  return { update: update, config: cfg,
           get activity() { return activity; },
           reset: function () {
             time = 0; lastFire = -1e9; armed = true;
             prevCompression = null; lastLandingSeq = null; pending = null;
           } };
}

/* ---------------- WebAudio player ---------------- */
var ctx = null, master = null, buffers = [], started = false;
var muted = false, trigger = createCreakTrigger();
var duck = 1; /* engine duck multiplier, set via setSuspensionDuck */

function buildGraph() {
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : CREAK_DEFAULTS.masterGain;
  var comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 6;
  master.connect(comp); comp.connect(ctx.destination);
  return true;
}

function start() {
  if (started) return; started = true;
  if (!ctx && !buildGraph()) return;
  if (ctx.state === 'suspended') ctx.resume();
  CREAK_SAMPLES.forEach(function (url, i) {
    fetch(url)
      .then(function (r) { if (!r.ok) throw new Error(url + ' HTTP ' + r.status); return r.arrayBuffer(); })
      .then(function (buf) { return ctx.decodeAudioData(buf); })
      .then(function (audio) { buffers[i] = audio; })
      .catch(function (err) { console.warn('[creaks] sample skipped:', url, err); });
  });
}

/* Call once from main.js boot (next to initAmbientAudio). */
export function initSuspensionAudio() {
  var kick = function () {
    window.removeEventListener('pointerdown', kick);
    window.removeEventListener('keydown', kick);
    window.removeEventListener('touchstart', kick);
    start();
  };
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', kick);
  window.addEventListener('touchstart', kick);
  document.addEventListener('visibilitychange', function () {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else if (started) ctx.resume();
  });
}

/* Single mute owner is main.js toggleSound(): forward its state. */
export function setSuspensionMuted(m) {
  muted = !!m;
  if (ctx && master)
    master.gain.setTargetAtTime(muted ? 0 : CREAK_DEFAULTS.masterGain,
                                ctx.currentTime, 0.1);
}
/* Optional: duck under hard engine load, 0..1 multiplier. */
export function setSuspensionDuck(v) { duck = clamp(finite(v, 1), 0, 1); }

/* Per-frame from main loop. input = trigger input (see above);
   build it from carState shell velocities + wheelCompression. */
export function updateSuspensionAudio(dt, input) {
  var ev = trigger.update(dt, input);
  if (!ev || muted || !ctx || !buffers[ev.variant]) return ev;
  var src = ctx.createBufferSource();
  src.buffer = buffers[ev.variant];
  src.playbackRate.value = ev.rate;
  var g = ctx.createGain();
  g.gain.value = ev.gain * duck;
  /* gentle stereo wander so creaks don't sit dead-centre */
  var out = g;
  if (ctx.createStereoPanner) {
    var pan = ctx.createStereoPanner();
    pan.pan.value = (Math.random() * 2 - 1) * 0.35;
    g.connect(pan); out = pan;
  }
  src.connect(g); out.connect(master);
  /* Rev30 leak fix: disconnect on end (was +3 graph nodes/creak). */
  src.onended = function () {
    try { src.disconnect(); } catch (e) {}
    try { g.disconnect(); } catch (e) {}
    if (out !== g) try { out.disconnect(); } catch (e) {}
  };
  src.start();
  return ev;
}
