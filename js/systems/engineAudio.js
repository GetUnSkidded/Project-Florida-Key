/* js/systems/engineAudio.js — engine/car sound via RevForge
   (https://github.com/Wasabules/revforge, MIT, (c) 2026 Wasabules).
   RevForge is a real-time PHYSICAL engine simulation: no samples.
   Its C++20 core runs as WebAssembly and synthesises exhaust /
   intake / block / gearbox / tyre sound from engine state. We use
   its "sound-only" brick, built for games with their own physics:
   this module turns the game's speed/pedals into rpm/gear/load/
   clutch and feeds RevForge each frame; RevForge does all of the
   actual sound generation in the background.

   LOADING (revforge-fix, 2026-12-08): the previous version lazy-
   loaded RevForge's ES module from assets/revforge/index.js with a
   dynamic module import. Muse Spaces rewrites served asset URLs
   to blob: URLs through its tunnel, and dynamic-importing a blob:
   URL is unsupported there — that was the shipped uncaught error.
   So now:
     - RevForge's JS is VENDORED at js/vendor/revforge.js and
       statically imported here, so Bun bundles it into the classic
       IIFE game script. No dynamic module loading anywhere.
     - revforge.wasm and worklet.js stay as served assets and are
       fetched as bytes/text (fetch of assets works in Spaces: the
       road model, HDRI and textures already load that way).
     - Preferred path: AudioWorklet. The fetched worklet source is
       handed to audioWorklet.addModule() via a Blob URL we create
       ourselves (standard same-origin blob; the tunnel only broke
       its own rewritten module imports). If that is refused, the
       served worklet URL is tried directly.
     - Plan B if addModule is blocked entirely: RevForge renders
       on the main thread (loadRevforge + createSound + render())
       into a ScriptProcessorNode. Same physical model, same
       sound; ~5-8% of one core, 2048-frame buffer (~43 ms).
     - Every failure degrades to silence with a status, never an
       uncaught error. getEngineStatus() / options.onStatus report
       which path is live, for HUD/debug.
   Autoplay-safe (first gesture), mute-aware. Depends on: ./revforgeLoader.js, which depends on
   ../vendor/revforge.js (bundled). Assets: assets/revforge/
   {worklet.js, revforge.wasm, LICENSE} — index.js no longer ships
   as an asset. */
import { startRevforge } from './revforgeLoader.js';
import { ENGINE_AUDIO_CONFIG, createEngineDriveModel } from './engineDriveModel.js';
export { ENGINE_AUDIO_CONFIG, createEngineDriveModel } from './engineDriveModel.js';

/* ---- audio graph / lifecycle ---- */
var ctx = null, gainNode = null, outputNode = null, model = null, rfHandle = null;
var started = false, ready = false, muted = false, lastInput = null;
var outputDuck = 1;   /* Rev26 tuning sidechain multiplier (post-clip) */
var radioDuck = 1;    /* Rev30 radio-on multiplier: 2/3 of doubled level */
var status = { state: 'idle', detail: '' };
var onStatus = null, impl = null;   /* impl: test injection only */

function setStatus(state, detail){
  status = { state: state, detail: detail || '' };
  if(state === 'worklet' || state === 'mainthread')
    console.info('[engine] RevForge running (' + state + '), preset', ENGINE_AUDIO_CONFIG.preset);
  else if(state === 'failed' || state === 'unavailable')
    console.warn('[engine] RevForge ' + state + ':', status.detail);
  if(onStatus){ try { onStatus(status); } catch(e){ /* HUD must not break audio */ } }
  return status;
}

function applyGain(fadeS){
  if(!ctx || !gainNode) return;
  var target = muted ? 0 : ENGINE_AUDIO_CONFIG.masterGain;
  gainNode.gain.setTargetAtTime(target, ctx.currentTime, Math.max(fadeS, 0.01) / 3);
}

/* Rev26: duck on the POST-clip output node, so the dip is an exact
   dB offset with clip character unchanged (pre-clip ducking would
   also clean the exhaust up). Short fades: dip fast enough to clear
   the sweep's attack, release under its crossfade tail. */
function applyOutputDuck(fadeS){
  if(!ctx || !outputNode) return;
  var target = (ENGINE_AUDIO_CONFIG.outputGain ?? 1) * outputDuck * radioDuck;
  outputNode.gain.setTargetAtTime(target, ctx.currentTime, Math.max(fadeS, 0.01) / 3);
}

function start(){
  if(started) return; started = true;
  try {
    var AC = (impl && impl.AudioContext) || window.AudioContext || window.webkitAudioContext;
    if(!AC){ setStatus('unavailable', 'no AudioContext'); started = false; return; }
    try { ctx = new AC({ sampleRate: 48000 }); } catch(e){ ctx = new AC(); }
    gainNode = ctx.createGain(); gainNode.gain.value = 0;
    /* tanh soft-clip: loud without hard clipping. Curve is
       ceiling*tanh(x/ceiling), identity near 0, asymptote at the
       ceiling; 2x oversampling keeps aliasing down. */
    var shaper = ctx.createWaveShaper();
    var ceil = ENGINE_AUDIO_CONFIG.softClipCeiling, curve = new Float32Array(1024);
    for(var i = 0; i < 1024; i++){
      var x = i / 511.5 - 1;
      curve[i] = ceil * Math.tanh(x / ceil);
    }
    shaper.curve = curve;
    try { shaper.oversample = '2x'; } catch(e){ /* older engines */ }
    var comp = ctx.createDynamicsCompressor();   /* safety limiter only */
    comp.threshold.value = -2; comp.ratio.value = 20;
    comp.attack.value = 0.001; comp.release.value = 0.12; comp.knee.value = 0;
    /* Half volume (user): fixed post-clip output gain. After the
       shaper so it is exactly outputGain x amplitude (-6.02 dB
       for 0.5) with the soft-clip character unchanged; mute/fade
       still ride gainNode (pre-clip) via applyGain. */
    outputNode = ctx.createGain();
    outputNode.gain.value = (ENGINE_AUDIO_CONFIG.outputGain ?? 1) * outputDuck * radioDuck;
    gainNode.connect(shaper); shaper.connect(outputNode);
    outputNode.connect(comp); comp.connect(ctx.destination);
    if(ctx.state === 'suspended') ctx.resume();
  } catch(err){
    setStatus('failed', 'audio graph: ' + (err && err.message || err));
    started = false; armGesture(); return;
  }
  setStatus('loading', 'starting RevForge');
  startRevforge({
    ctx: ctx, destination: gainNode, config: ENGINE_AUDIO_CONFIG, impl: impl,
    onStage: function(detail){ setStatus('loading', detail); },
    onRenderError: function(e){
      ready = false;
      setStatus('failed', 'main-thread render: ' + (e && e.message || e));
    }
  }).then(function(handle){
    rfHandle = handle;
    if(lastInput) rfHandle.setInput(lastInput);
    ready = true;
    applyGain(0.6);                           /* gentle fade-in, no pop */
    setStatus(handle.mode, handle.detail);
  }).catch(function(err){
    /* Never uncaught, never breaks the game; next gesture retries. */
    setStatus('failed', String(err && err.message || err));
    started = false; armGesture();
  });
}

var gestureArmed = false;
function armGesture(){
  if(gestureArmed) return; gestureArmed = true;
  var kick = function(){
    gestureArmed = false;
    window.removeEventListener('pointerdown', kick);
    window.removeEventListener('keydown', kick);
    window.removeEventListener('touchstart', kick);
    start();
  };
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', kick);
  window.addEventListener('touchstart', kick);
}

/* Call once from js/main.js boot. options.config overrides config
   keys; options.onStatus(status) fires on every state change
   (HUD/debug); options.impl injects fakes for tests.
   Mute is NOT wired here: one mute must control ambient + engine,
   so main.js wires N / #btnSound to toggle both. */
export function initEngineAudio(options){
  options = options || {};
  if(options.config) Object.assign(ENGINE_AUDIO_CONFIG, options.config);
  if(options.onStatus) onStatus = options.onStatus;
  if(options.impl) impl = options.impl;
  model = createEngineDriveModel(ENGINE_AUDIO_CONFIG);
  armGesture();
  document.addEventListener('visibilitychange', function(){
    if(!ctx) return;
    if(document.hidden) ctx.suspend();
    else if(started) ctx.resume();
  });
}

/* Per-frame hook from the main loop. car = { speedMs (signed),
   throttle 0..1, brake 0..1, handbrake 0..1, surface, driftMs }.
   Safe before start / after failure: model still tracks state. */
export function updateEngineAudio(dt, car){
  if(!model) model = createEngineDriveModel(ENGINE_AUDIO_CONFIG);
  lastInput = model.update(dt, car || {});
  if(ready && rfHandle){
    try { rfHandle.setInput(lastInput); }
    catch(e){ /* a dead audio node must not break the frame loop */ }
  }
  return lastInput;
}

export function setEngineMuted(m){ muted = !!m; applyGain(0.45); return muted; }
/* Tuning sidechain: active=true dips engine to tuneDuckGain while the
   station-change sweep plays; false releases it. Transition-only
   (sequence notifies edges), never per-frame. Returns the factor. */
export function setEngineTuningDuck(active){
  outputDuck = active ? (ENGINE_AUDIO_CONFIG.tuneDuckGain ?? 0.3) : 1;
  applyOutputDuck(active ? 0.12 : 0.4);
  return outputDuck;
}
export function getEngineOutputDuck(){ return outputDuck; }
/* Rev30: radio ON -> engine at 2/3 of its (doubled) level,
   radio OFF -> full level. Smooth 0.6 s ride on the post-clip
   node, composing with the tuning sidechain above. The
   station-side throttle duck (RADIO_THROTTLE_DUCK_DEPTH in
   carRadio, applied to the station in main.js) is separate
   and unchanged. Returns the factor. */
export function setEngineRadioDuck(on){
  radioDuck = on ? (ENGINE_AUDIO_CONFIG.radioDuckGain ?? 2 / 3) : 1;
  applyOutputDuck(0.6);
  return radioDuck;
}
export function getEngineRadioDuck(){ return radioDuck; }
export function toggleEngineMute(){ return setEngineMuted(!muted); }
export function isEngineMuted(){ return muted; }
export function isEngineReady(){ return ready; }
/* { state: idle|loading|worklet|mainthread|failed|unavailable, detail } */
export function getEngineStatus(){ return status; }
/* Latest rpm/gear/load for HUD/debug; null before first update. */
export function getEngineState(){ return lastInput; }

/* Test-only: drop all singleton state so suites can re-init. */
export function _resetEngineAudioForTests(){
  if(rfHandle) rfHandle.disconnect();
  ctx = gainNode = outputNode = rfHandle = model = null;
  started = ready = muted = gestureArmed = false; outputDuck = 1; radioDuck = 1;
  lastInput = null; impl = null; onStatus = null;
  status = { state: 'idle', detail: '' };
}
