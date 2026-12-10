/* js/systems/brakeAudio.js — worn-brake squeal while braking
   to a stop (user request Rev23): high-pitched pad squeal in
   the final metres, not tyre screech at speed.

   Samples (Openverse/Freesound, CC BY — credit in help footer
   + ARCHITECTURE.md; processed into seamless loops by
   tools/make-brake-squeal.py in staging 57):
     brake-squeal-1.mp3  "Squeaky_Brakes.wav" by
       tiredoldwhiteman, CC BY 3.0,
       freesound.org/people/tiredoldwhiteman/sounds/95376 —
       sustained ~3.2 kHz squeal segment 2.45-4.65 s.
     brake-squeal-2.mp3  "squeaky brakes dry.aif" by IEDLabs,
       CC BY 4.0, freesound.org/people/IEDLabs/sounds/82321 —
       14.8 kHz tone pitched down x0.45 to ~6.7 kHz.
   No suitable CC0 car-brake squeal exists on Openverse
   (searched brake squeal/squeak/squeaky brakes, CC0: only
   handbrake ratchets, bus air brakes, tyre skid, speech).
   Variant randomised per braking episode, never same twice.

   Model (pure, unit-tested): squeal only with brake pedal
   pressed, grounded, forward speed in the worn-pad window
   (~0.8-17 mph, strongest 2-9 mph), actually decelerating
   (or in the final crawl), no throttle/burnout. Gain by
   pedal + speed envelope; pitch rises slightly with speed.
   Stops at standstill; episode cooldown stops creep-squeal
   machine-gunning. Own AudioContext, gesture-started,
   single N mute owner in main.js (setBrakeMuted). */

export var BRAKE_SAMPLES = [
  'assets/audio/brakes/brake-squeal-1.mp3',
  'assets/audio/brakes/brake-squeal-2.mp3'
];
export var BRAKE_DEFAULTS = {
  minSpeed: 0.35,       /* m/s: silent at standstill/crawl */
  peakSpeedLo: 0.9,     /* m/s: full envelope from here... */
  peakSpeedHi: 4.0,     /* ...to here (~2-9 mph strongest) */
  maxSpeed: 7.5,        /* m/s (~17 mph): no squeal above */
  minBrake: 0.15,       /* pedal threshold */
  minDecel: 0.4,        /* m/s^2 unless in final crawl */
  crawlSpeed: 3.0,      /* m/s: below this pedal alone counts */
  gainMin: 0.22, gainMax: 0.72,
  rateBase: 0.94, ratePerSpeed: 0.016, /* pitch by speed */
  cooldown: 0.8,        /* s between episodes */
  masterGain: 0.9, fadeTau: 0.07
};
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function finite(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
function smooth(a, b, v) {
  var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t);
}

/* Pure model: update(dt, {brake, speed, throttle, handbrake,
   grounded, burnout}) -> {active, gain, rate, episode} where
   episode increments on each new squeal episode (player picks
   a fresh random variant then). rng only for variant pick. */
export function createBrakeSquealModel(opts) {
  opts = opts || {};
  var cfg = {}, k;
  for (k in BRAKE_DEFAULTS) cfg[k] = BRAKE_DEFAULTS[k];
  if (opts.config) for (k in opts.config) cfg[k] = opts.config[k];
  var rng = opts.rng || Math.random;
  var time = 0, prevSpeed = null, decel = 0;
  var active = false, episode = 0, lastEnd = -1e9, variant = -1;

  function pickVariant() {
    if (BRAKE_SAMPLES.length <= 1) return 0;
    var v = Math.floor(rng() * BRAKE_SAMPLES.length) % BRAKE_SAMPLES.length;
    if (v === variant) v = (v + 1) % BRAKE_SAMPLES.length;
    variant = v; return v;
  }
  function update(dt, input) {
    input = input || {};
    dt = clamp(finite(dt, 0), 0, 0.1); time += dt;
    var speed = finite(input.speed, 0); /* signed forward m/s */
    if (prevSpeed !== null && dt > 0) {
      var raw = (prevSpeed - speed) / dt;
      decel += (clamp(raw, -8, 12) - decel) * Math.min(1, dt * 8);
    }
    prevSpeed = speed;
    var brake = clamp(finite(input.brake, 0), 0, 1);
    var want = brake >= cfg.minBrake &&
      speed > cfg.minSpeed && speed < cfg.maxSpeed &&
      input.grounded !== false && !input.burnout &&
      finite(input.throttle, 0) < 0.5 &&
      (decel >= cfg.minDecel || speed < cfg.crawlSpeed);
    if (want && !active && time - lastEnd >= cfg.cooldown) {
      active = true; episode += 1; pickVariant();
    } else if (!want && active) {
      active = false; lastEnd = time;
    }
    if (!active) return { active: false, gain: 0, rate: 1,
                           episode: episode, variant: variant };
    var env = smooth(cfg.minSpeed, cfg.peakSpeedLo, speed) *
              (1 - smooth(cfg.peakSpeedHi, cfg.maxSpeed, speed));
    var gain = (cfg.gainMin + (cfg.gainMax - cfg.gainMin) *
                clamp(brake, 0, 1)) * (0.35 + 0.65 * env);
    return { active: true, gain: gain, episode: episode,
             variant: variant,
             rate: cfg.rateBase + cfg.ratePerSpeed * speed };
  }
  return { update: update, config: cfg,
           reset: function () { time = 0; prevSpeed = null; decel = 0;
             active = false; lastEnd = -1e9; } };
}

/* ---------------- WebAudio loop player ---------------- */
var ctx = null, master = null, buffers = [], started = false;
var muted = false, model = createBrakeSquealModel();
var src = null, srcGain = null, srcEpisode = -1;
var lastRate = -1, lastGain = -1; /* automation-change guards (Rev30) */

function buildGraph() {
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : BRAKE_DEFAULTS.masterGain;
  var comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12; comp.ratio.value = 8;
  master.connect(comp); comp.connect(ctx.destination);
  return true;
}
function start() {
  if (started) return; started = true;
  if (!ctx && !buildGraph()) return;
  if (ctx.state === 'suspended') ctx.resume();
  BRAKE_SAMPLES.forEach(function (url, i) {
    fetch(url)
      .then(function (r) { if (!r.ok) throw new Error(url + ' HTTP ' + r.status); return r.arrayBuffer(); })
      .then(function (buf) { return ctx.decodeAudioData(buf); })
      .then(function (audio) { buffers[i] = audio; })
      .catch(function (err) { console.warn('[brakes] sample skipped:', url, err); });
  });
}
export function initBrakeAudio() {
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
export function setBrakeMuted(m) {
  muted = !!m;
  if (ctx && master)
    master.gain.setTargetAtTime(muted ? 0 : BRAKE_DEFAULTS.masterGain,
                                ctx.currentTime, 0.05);
}
function stopSrc() {
  if (!src) return;
  var s = src, g = srcGain; src = null; srcGain = null; srcEpisode = -1;
  lastRate = -1; lastGain = -1;
  if (g) g.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
  /* Rev30 leak fix: stop AND disconnect both nodes. Before, every
     braking episode left its gain node wired into master forever,
     so the render graph (and its per-quantum CPU) grew with every
     stop — the user's lag-over-time, worst when braking. */
  setTimeout(function () {
    try { s.stop(); } catch (e) {}
    try { s.disconnect(); } catch (e) {}
    if (g) try { g.disconnect(); } catch (e) {}
  }, 300);
}
/* Per-frame from main loop: {brake, speed, throttle, grounded,
   burnout} from drive input + carState. Returns model state. */
export function updateBrakeAudio(dt, input) {
  var st = model.update(dt, input);
  if (!ctx || muted || !st.active || !buffers[st.variant]) {
    if (src && (!st.active || muted)) stopSrc();
    return st;
  }
  if (!src || srcEpisode !== st.episode) {
    stopSrc();
    src = ctx.createBufferSource();
    src.buffer = buffers[st.variant]; src.loop = true;
    srcGain = ctx.createGain(); srcGain.gain.value = 0;
    src.connect(srcGain); srcGain.connect(master);
    src.start(); srcEpisode = st.episode;
    lastRate = -1; lastGain = -1;
  }
  /* Only schedule automation on a real change: per-frame
     setTargetAtTime (120/s) churns the param timeline for an
     inaudible delta (Rev30). */
  if (Math.abs(st.rate - lastRate) > 0.002) {
    lastRate = st.rate;
    src.playbackRate.setTargetAtTime(st.rate, ctx.currentTime, 0.08);
  }
  if (Math.abs(st.gain - lastGain) > 0.004) {
    lastGain = st.gain;
    srcGain.gain.setTargetAtTime(st.gain, ctx.currentTime,
                                 BRAKE_DEFAULTS.fadeTau);
  }
  return st;
}
