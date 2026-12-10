/* js/systems/crashAudio.js — crash one-shots + grinding scrape
   loop. Samples: the user's own collision sounds (Drive folder
   1PXTFRB-ltCnOd6EXymL2mS5oGm6YrKeX, CollisionSounds.zip,
   7 ogg variants) under assets/audio/crash/crash-1..7.mp3,
   peak-normalised -3.4 dBFS. All seven are low metal thumps;
   crash-5 (15548486636) and crash-7 (15548488277) carry the
   most high-frequency/metallic content, so they double as the
   scrape + clang pools at higher playback rates, and the
   scrape loop is derived from crash-5's metallic ringing tail
   (0.20-0.48 s, high-passed, ping-pong crossfaded, RMS -25).
   Every pool is randomised per hit, never the same variant
   twice in a row, plus +-6% playback-rate jitter.
     crash   thump + big + landing (big lower rate + clang)
     scrape  glancing one-shots (crash-5/7/1 at scrapeRate)
     clang   pole layer for metal thump/big (crash-5/7)
     loop    crossfaded grind, gain follows contact
   Same pattern as suspensionAudio: own AudioContext, nothing
   fetched until first gesture, compressor ceiling, single
   mute owner in main.js (setCrashMuted from toggleSound).
   Depends on: nothing (assets under assets/audio/crash/). */

export var CRASH_SAMPLES = {
  crash: ['assets/audio/crash/crash-1.mp3',
          'assets/audio/crash/crash-2.mp3',
          'assets/audio/crash/crash-3.mp3',
          'assets/audio/crash/crash-4.mp3',
          'assets/audio/crash/crash-5.mp3',
          'assets/audio/crash/crash-6.mp3',
          'assets/audio/crash/crash-7.mp3'],
  scrape: ['assets/audio/crash/crash-5.mp3',
           'assets/audio/crash/crash-7.mp3',
           'assets/audio/crash/crash-1.mp3'],
  clang: ['assets/audio/crash/crash-5.mp3',
          'assets/audio/crash/crash-7.mp3'],
  loop: ['assets/audio/crash/scrape-loop.mp3']
};
export var CRASH_AUDIO_DEFAULTS = {
  masterGain: 0.95,
  bigRate: 0.82,       /* big hits pitched down = heavier */
  thumpRate: 0.95,
  scrapeRate: 1.18,    /* glancing: same thumps pitched up */
  clangRate: 1.45,     /* metallic layer pitched up off crash-5/7 */
  landingRate: 0.78,   /* ground thump, no metal */
  clangGain: 0.35,     /* layer level vs main sample */
  loopFade: 0.09       /* s scrape-loop gain smoothing */
};

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function finite(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }

var ctx = null, master = null, buffers = {}, started = false;
var muted = false, lastVariant = { crash: -1, scrape: -1, clang: -1 };
var loopSrc = null, loopGain = null, lastLoopTarget = -1;

function buildGraph() {
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : CRASH_AUDIO_DEFAULTS.masterGain;
  var comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10; comp.ratio.value = 8;
  master.connect(comp); comp.connect(ctx.destination);
  return true;
}
function load(url) {
  fetch(url)
    .then(function (r) { if (!r.ok) throw new Error(url + ' HTTP ' + r.status); return r.arrayBuffer(); })
    .then(function (buf) { return ctx.decodeAudioData(buf); })
    .then(function (audio) { buffers[url] = audio; })
    .catch(function (err) { console.warn('[crash] sample skipped:', url, err); });
}
function start() {
  if (started) return; started = true;
  if (!ctx && !buildGraph()) return;
  if (ctx.state === 'suspended') ctx.resume();
  Object.keys(CRASH_SAMPLES).forEach(function (k) {
    CRASH_SAMPLES[k].forEach(load);
  });
}
/* Call once from main.js boot (next to initSuspensionAudio). */
export function initCrashAudio() {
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
export function setCrashMuted(m) {
  muted = !!m;
  if (ctx && master)
    master.gain.setTargetAtTime(muted ? 0 :
      CRASH_AUDIO_DEFAULTS.masterGain, ctx.currentTime, 0.05);
}
/* Random variant from a pool, never the same twice in a row.
   rng injectable for tests. */
export function pickCrashSample(kind, rng) {
  var list = CRASH_SAMPLES[kind];
  var i = Math.floor((rng || Math.random)() * list.length) % list.length;
  if (list.length > 1 && i === lastVariant[kind]) i = (i + 1) % list.length;
  lastVariant[kind] = i;
  return list[i];
}
function playUrl(url, gain, rate) {
  if (!ctx || muted || !buffers[url]) return false;
  var src = ctx.createBufferSource();
  src.buffer = buffers[url];
  src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  var g = ctx.createGain(); g.gain.value = gain;
  src.connect(g); g.connect(master);
  /* Rev30 leak fix: disconnect the one-shot chain on end, else
     every hit leaves +2 nodes in the render graph forever. */
  src.onended = function () {
    try { src.disconnect(); } catch (e) {}
    try { g.disconnect(); } catch (e) {}
  };
  src.start();
  return true;
}
/* Play one classified crash event (crashFx classifyImpact
   output). Returns true if a sample actually sounded. */
export function playCrashEvent(ev) {
  if (!ev || muted || !ctx) return false;
  var d = CRASH_AUDIO_DEFAULTS, gain = clamp(finite(ev.gain, 0.4), 0, 1);
  if (ev.kind === 'scrape')
    return playUrl(pickCrashSample('scrape'), gain, d.scrapeRate);
  if (ev.kind === 'landing')
    return playUrl(pickCrashSample('crash'), gain, d.landingRate);
  var ok = playUrl(pickCrashSample('crash'), gain,
    ev.kind === 'big' ? d.bigRate : d.thumpRate);
  if (ev.metal) /* pole/railing clang rides on top */
    playUrl(pickCrashSample('clang'), gain * d.clangGain, d.clangRate);
  return ok;
}
/* Grinding scrape loop: call every frame with the trigger's
   scrapeGain (0 = silent). Starts/stops the loop source as
   needed; gain smoothed so contact edges don't click. */
export function setScrapeLoop(gain01) {
  if (!ctx || muted) gain01 = 0;
  var target = clamp(finite(gain01, 0), 0, 1);
  if (target > 0.003 && !loopSrc && buffers[CRASH_SAMPLES.loop[0]]) {
    loopSrc = ctx.createBufferSource();
    loopSrc.buffer = buffers[CRASH_SAMPLES.loop[0]];
    loopSrc.loop = true;
    loopGain = ctx.createGain(); loopGain.gain.value = 0;
    loopSrc.connect(loopGain); loopGain.connect(master);
    loopSrc.start();
  }
  if (loopGain && Math.abs(target - lastLoopTarget) > 0.004) {
    lastLoopTarget = target;
    loopGain.gain.setTargetAtTime(target, ctx.currentTime,
      CRASH_AUDIO_DEFAULTS.loopFade);
  }
  if (target <= 0.003 && loopSrc) {
    var src = loopSrc, g = loopGain;
    loopSrc = null; loopGain = null; lastLoopTarget = -1;
    /* Rev30: stop AND disconnect (was: gain node leaked per scrape) */
    setTimeout(function () {
      try { src.stop(); } catch (e) {}
      try { src.disconnect(); } catch (e) {}
      if (g) try { g.disconnect(); } catch (e) {}
    }, 350);
    if (g) g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  }
}
