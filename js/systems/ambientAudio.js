/* js/systems/ambientAudio.js — layered Florida-sunset ambience
   (ocean waves / beach wind / seagulls / evening crickets).
   WebAudio only, no dependencies, no THREE. Every asset is a
   CC0 field recording sourced via Openverse (Freesound) with a
   seamless loop baked in (tail crossfaded into head), so plain
   BufferSource.loop=true is click-free — see INTEGRATION.md /
   ARCHITECTURE.md for titles, creators and license lines.
   Autoplay policy: nothing is fetched or played until the first
   user gesture (pointerdown / keydown / touchstart); then layers
   decode in parallel and fade in gently. N toggles mute; a HUD
   button with id="btnSound" is wired automatically if present.
   Depends on: nothing (assets under assets/audio/). */

/* ---- config (move to js/core/config.js on integration if desired) ---- */
export var AMBIENT_MASTER_GAIN = 0.9;   /* overall level 0..1 */
export var AMBIENT_FADE_IN_S   = 4.0;   /* gentle fade-in after first gesture */
export var AMBIENT_MUTE_KEY    = 'n';   /* M/C/B are taken by camera modes */
/* Per-layer balance, set from measured mean levels of the baked
   files (ocean -27.4 dB, wind -26.0, gulls -32.1, crickets -30.1):
   waves are the bed, wind under them, gulls/crickets as detail. */
export var AMBIENT_LAYERS = [
  { id:'ocean',    url:'assets/audio/ocean-waves.mp3', gain:0.55, offset:0 },
  { id:'wind',     url:'assets/audio/beach-wind.mp3',  gain:0.26, offset:13 },
  { id:'gulls',    url:'assets/audio/seagulls.mp3',    gain:0.42, offset:29 },
  { id:'crickets', url:'assets/audio/crickets.mp3',    gain:0.30, offset:7 }
];

var ctx = null, master = null, started = false, muted = false;
var layers = {};        /* id -> {gainNode, baseGain} */
var shoreGain = 1;      /* ocean proximity multiplier, eased in update */
var lastOceanGain = -1; /* Rev30: automation-change guard */
var gullTimer = 0;
/* REVISION 11: per-layer time-of-day multipliers, driven by the
   time cycle (crickets own the night, gulls the day). Master gain
   and the mute stay here; scales only multiply layer gains. Set
   before the first gesture they are stored and picked up when the
   layers start. */
var layerScales = { ocean:1, wind:1, gulls:1, crickets:1 };
export function setAmbientLayerScales(s){
  if(!s) return;
  for (var id in layerScales) if (s[id] !== undefined) layerScales[id] = s[id];
  if (!ctx) return;
  ['wind','crickets'].forEach(function(lid){
    var L = layers[lid];
    if (L) L.gainNode.gain.setTargetAtTime(L.baseGain * layerScales[lid], ctx.currentTime, 0.8);
  });
}

function buildGraph(){
  var AC = window.AudioContext || window.webkitAudioContext;
  if(!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0;
  /* safety limiter so layered peaks never clip harshly */
  var comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12; comp.ratio.value = 6;
  master.connect(comp); comp.connect(ctx.destination);
  return true;
}

function startLayer(def){
  return fetch(def.url)
    .then(function(r){ if(!r.ok) throw new Error(def.url+' HTTP '+r.status); return r.arrayBuffer(); })
    .then(function(buf){ return ctx.decodeAudioData(buf); })
    .then(function(audio){
      var src = ctx.createBufferSource();
      src.buffer = audio; src.loop = true;   /* loop baked seamless */
      var g = ctx.createGain(); g.gain.value = def.gain * (layerScales[def.id] !== undefined ? layerScales[def.id] : 1);
      src.connect(g); g.connect(master);
      src.start(0, def.offset % audio.duration);
      layers[def.id] = { gainNode:g, baseGain:def.gain };
    })
    .catch(function(err){ console.warn('[ambient] layer skipped:', def.id, err); });
}

function start(){
  if(started) return; started = true;
  if(!ctx && !buildGraph()) return;
  if(ctx.state === 'suspended') ctx.resume();
  Promise.all(AMBIENT_LAYERS.map(startLayer)).then(function(){
    if(!muted) master.gain.setTargetAtTime(AMBIENT_MASTER_GAIN, ctx.currentTime, AMBIENT_FADE_IN_S/3);
    /* Rev 12: #btnSound is the GTA-HUD icon button; hud.setMuted owns it. */
  });
}

export function toggleAmbientMute(){
  muted = !muted;
  if(ctx && master) master.gain.setTargetAtTime(muted ? 0 : AMBIENT_MASTER_GAIN, ctx.currentTime, 0.25);
  return muted; /* Rev 12: button UI owned by hud.setMuted (main) */
}
export function isAmbientMuted(){ return muted; }
export function setAmbientVolume(v){           /* 0..1, live */
  AMBIENT_MASTER_GAIN = Math.max(0, Math.min(1, v));
  if(ctx && master && !muted) master.gain.setTargetAtTime(AMBIENT_MASTER_GAIN, ctx.currentTime, 0.1);
}

/* Call once from js/main.js boot. Registers the first-gesture start
   and tab-visibility pause. REVISION 11: the N key and the Sound
   button are NO LONGER bound here — main.js owns the single mute
   toggle that silences ambient + RevForge engine together (a
   second binding here would double-fire). */
export function initAmbientAudio(){
  var kick = function(){
    window.removeEventListener('pointerdown', kick);
    window.removeEventListener('keydown', kick);
    window.removeEventListener('touchstart', kick);
    start();
  };
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', kick);
  window.addEventListener('touchstart', kick);
  document.addEventListener('visibilitychange', function(){
    if(!ctx) return;
    if(document.hidden) ctx.suspend(); else if(started) ctx.resume();
  });
}

/* Optional per-frame hook from the main loop (safe to skip).
   shoreDist = car distance to waterline in metres if the caller
   knows it (else pass null): waves swell near the beach and ease
   off inland. Gulls drift in/out slowly so they feel occasional
   rather than constant. Both are smoothed, allocation-free. */
export function updateAmbientAudio(dt, shoreDist){
  if(!ctx || !started || muted) return;
  var ocean = layers.ocean;
  if(ocean){
    /* shore swell (when the caller passes a distance) x time scale */
    if(shoreDist !== null && shoreDist !== undefined){
      var target = 0.55 + 0.75 * Math.exp(-Math.max(shoreDist, 0) / 90); /* 1.30 at shore -> 0.55 inland */
      shoreGain += (target - shoreGain) * Math.min(1, dt * 0.5);
    }
    var oceanGain = ocean.baseGain * shoreGain * layerScales.ocean;
    /* Rev30: was setTargetAtTime every frame (60/s) even at a
       constant level; schedule only on a real change. */
    if (Math.abs(oceanGain - lastOceanGain) > 0.002) {
      lastOceanGain = oceanGain;
      ocean.gainNode.gain.setTargetAtTime(oceanGain, ctx.currentTime, 0.4);
    }
  }
  var gulls = layers.gulls;
  if(gulls){
    gullTimer -= dt;
    if(gullTimer <= 0){
      gullTimer = 6 + Math.random() * 9;
      var level = gulls.baseGain * (0.25 + Math.random() * 0.95) * layerScales.gulls;
      gulls.gainNode.gain.setTargetAtTime(level, ctx.currentTime, 2.5);
    }
  }
}
