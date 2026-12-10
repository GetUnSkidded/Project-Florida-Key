/* js/systems/timeCycle.js — day/night time cycle (task 6).
   Owns the clock + keyframe interpolation + audio/street-light
   gating. Agent 5 owns the sunset LOOK: their preset drops into
   the 18.75 'Sunset' keyframe below (same field names), every
   other keyframe is a sensible placeholder to reconcile.
   Agent 4 owns street-light emissive: we only call the supplied
   setStreetLights(0..1) hook. Ambient audio: we only call the
   supplied setAudioScales({ocean,wind,gulls,crickets}) hook with
   0..1 multipliers; ambientAudio.js keeps master gain / N mute.
   Pure math at import (no THREE, no DOM) so it unit-tests in
   Node; apply() duck-types scene/renderer/lights when given.
   Compass azimuth: 0=N(-Z), 90=E(+X), 180=S(+Z), 270=W(-X),
   matching shadows.js. Depends on: nothing. */

export var TIME_CYCLE_DEFAULTS = {
  /* Rev 20: user asked 1.5x faster — 16 min -> 10.67 min per
     full 24 h cycle; 1 game-hour = 26.67 s. Everything else
     (keyframes, audio/street ramps, HUD clock) is hour-based,
     so it all scales with this one constant. T scrub stays a
     fixed 1.5 s real-time tween. */
  cycleMinutes: 16 / 1.5,
  startHour: 18.55,     /* 18:33 — start in the sunset showcase */
  bindKeys: true        /* T = advance 1 h (smooth), Shift+T = pause */
};

/* Keyframe fields (agent 5: replace the Sunset row's values):
   t hour, az/el key-light compass deg, light colour/intensity,
   shadowI shadow darkness 0..1, hemi sky/ground/intensity,
   bg/env HDRI background/environment intensity, exposure,
   fog colour + FogExp2 density, street 0..1.
   At night the key light IS the moon (dim blue, high) so shadows
   keep working, softer via shadowI. Azimuth lerps directly (no
   shortest-path): dusk->night and night->dawn swings happen
   while intensity is near zero, so they are invisible. */
/* REVISION 26 (night brightness): night exposure 0.88->1.00,
   hemi 0.20->0.30, env 0.012->0.022, moon up — road/buildings
   readable; bg UNCHANGED so sky stays black (Rev 19). Plus
   directional eye adaptation (nightAdaptation.js) on top.
   REVISION 19 (night sky, second pass): Rev 18 quantified the
   ZENITH (luminance ~0.94) and missed the horizon sun strip —
   measured on the shipped HDRI, horizon-band luminance is p90
   ~10.8 / p99 ~23 / max ~29.6, and the red channel there runs
   ~40. At Rev 18's night bg 0.008 that strip still rendered
   ~155/255 orange at 01:16 (user screenshot) even with a dark
   zenith. Deep-night bg is now 0.00035 (horizon red ~11/255,
   zenith ~0 — essentially black, faintest warm remnant), dusk
   0.002, dawn 0.04. bg/env also interpolate in LOG space
   (sampleTimeCycle): they span ~3000x sunset->night, and linear
   lerp spent most of dusk near sunset brightness. Sunset/
   golden/noon rows untouched. Stars stay OFF (Rev 12). */
/* REVISION 11 (integration): the Sunset row carries agent 5's
   SUNSET_KEYFRAME values verbatim (lightingPresets.js), and every
   row gained the extended look fields the integrator maps onto
   lightingPresets' 24-field contract in main.js: fogNear/fogFar
   (linear fog range), sat/con (canvas CSS grade), blob (contact
   blob opacity), oceanEnv/oceanRough (ocean glint). */
export var TIME_KEYFRAMES = [
  { t:0,    label:'Night',     az:215, el:42, light:0x8fb4ff, lightI:0.48, shadowI:0.50, hemiSky:0x24365c, hemiGround:0x111a2a, hemiI:0.30, bg:0.0003, env:0.022, exposure:1.00, fog:0x070d18, fogDensity:0.0016, street:1.0,  fogNear:220, fogFar:1700, sat:1.02, con:1.04, blob:0.30, oceanEnv:0.22, oceanRough:0.30 },
  { t:5,    label:'Night',     az:275, el:16, light:0x8fb4ff, lightI:0.20, shadowI:0.40, hemiSky:0x24365c, hemiGround:0x111a2a, hemiI:0.30, bg:0.00035, env:0.024, exposure:1.00, fog:0x0a1220, fogDensity:0.0016, street:1.0,  fogNear:220, fogFar:1700, sat:1.02, con:1.04, blob:0.30, oceanEnv:0.25, oceanRough:0.30 },
  { t:6,    label:'Dawn',      az:72,  el:2,  light:0xffb37a, lightI:0.90, shadowI:0.80, hemiSky:0x8fa8c8, hemiGround:0x5a5a4a, hemiI:0.45, bg:0.04, env:0.12, exposure:1.00, fog:0xd9a08e, fogDensity:0.0011, street:0.35, fogNear:240, fogFar:1600, sat:1.08, con:1.03, blob:0.45, oceanEnv:0.90, oceanRough:0.20 },
  { t:7.5,  label:'Morning',   az:105, el:24, light:0xffe3b3, lightI:2.60, shadowI:1.0,  hemiSky:0xbfe3ff, hemiGround:0x8a9a6a, hemiI:0.70, bg:1.00, env:0.50, exposure:1.05, fog:0xcfe4ee, fogDensity:0.0007, street:0,    fogNear:400, fogFar:2600, sat:1.05, con:1.02, blob:0.42, oceanEnv:0.90, oceanRough:0.22 },
  { t:12,   label:'Noon',      az:180, el:68, light:0xfff4e0, lightI:3.20, shadowI:1.0,  hemiSky:0xcfeaff, hemiGround:0x9aa87a, hemiI:0.85, bg:1.10, env:0.60, exposure:1.05, fog:0xd7ecf5, fogDensity:0.00055,street:0,    fogNear:500, fogFar:3200, sat:1.04, con:1.02, blob:0.40, oceanEnv:0.90, oceanRough:0.25 },
  { t:16,   label:'Afternoon', az:242, el:38, light:0xffe0b0, lightI:2.90, shadowI:1.0,  hemiSky:0xbfe0f2, hemiGround:0x9a9a72, hemiI:0.75, bg:1.05, env:0.55, exposure:1.03, fog:0xe8d9c0, fogDensity:0.00065,street:0,    fogNear:450, fogFar:2800, sat:1.06, con:1.02, blob:0.42, oceanEnv:1.00, oceanRough:0.20 },
  { t:18.2, label:'Golden hour',az:282,el:12, light:0xffa257, lightI:3.00, shadowI:1.0,  hemiSky:0xc9a0b8, hemiGround:0x6a5a4a, hemiI:0.55, bg:0.90, env:0.55, exposure:1.00, fog:0xc9a0a8, fogDensity:0.0009, street:0.15,    fogNear:280, fogFar:1800, sat:1.12, con:1.04, blob:0.50, oceanEnv:1.10, oceanRough:0.16 },
  /* Agent 5 SUNSET_KEYFRAME (lightingPresets.js), verbatim values. */
  { t:18.75,label:'Sunset',    az:290, el:7.5,light:0xff8f4d, lightI:5.20, shadowI:1.0,  hemiSky:0xe390ae, hemiGround:0x4a2c3a, hemiI:0.12, bg:1.15, env:0.28, exposure:1.12, fog:0xd98a92, fogDensity:0.00055,street:0.85, fogNear:260, fogFar:1650, sat:1.16, con:1.05, blob:0.55, oceanEnv:1.25, oceanRough:0.14 },
  { t:19.4, label:'Dusk',      az:298, el:-3, light:0xff7a5c, lightI:0.08, shadowI:0.40, hemiSky:0x4a4a7a, hemiGround:0x2a2438, hemiI:0.34, bg:0.002, env:0.038, exposure:0.98, fog:0x2c2a44, fogDensity:0.0013, street:1.0, fogNear:230, fogFar:1650, sat:1.05, con:1.04, blob:0.35, oceanEnv:0.40, oceanRough:0.25 },
  { t:20.5, label:'Night',     az:150, el:30, light:0x8fb4ff, lightI:0.42, shadowI:0.50, hemiSky:0x24365c, hemiGround:0x111a2a, hemiI:0.30, bg:0.0003, env:0.022, exposure:1.00, fog:0x080e1a, fogDensity:0.0016, street:1.0,  fogNear:220, fogFar:1700, sat:1.02, con:1.04, blob:0.30, oceanEnv:0.22, oceanRough:0.30 },
  { t:24,   label:'Night',     az:215, el:42, light:0x8fb4ff, lightI:0.48, shadowI:0.50, hemiSky:0x24365c, hemiGround:0x111a2a, hemiI:0.30, bg:0.0003, env:0.022, exposure:1.00, fog:0x070d18, fogDensity:0.0016, street:1.0,  fogNear:220, fogFar:1700, sat:1.02, con:1.04, blob:0.30, oceanEnv:0.22, oceanRough:0.30 }
];

var NUM_FIELDS = ['az','el','lightI','shadowI','hemiI','bg','env',
  'exposure','fogDensity','street',
  'fogNear','fogFar','sat','con','blob','oceanEnv','oceanRough'];
var COL_FIELDS = ['light','hemiSky','hemiGround','fog'];

function clamp01(v){ return v < 0 ? 0 : v > 1 ? 1 : v; }
function smooth(v){ v = clamp01(v); return v * v * (3 - 2 * v); }
function lerp(a, b, f){ return a + (b - a) * f; }
function lerpColor(a, b, f){
  var r = lerp((a >> 16) & 255, (b >> 16) & 255, f);
  var g = lerp((a >> 8) & 255, (b >> 8) & 255, f);
  var bl = lerp(a & 255, b & 255, f);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}
export function wrapHour(h){ h = h % 24; return h < 0 ? h + 24 : h; }

/* Pure: interpolated state at a game hour. Smoothstep easing
   between keyframes = no pops anywhere in the cycle. */
export function sampleTimeCycle(hour, keyframes){
  var kf = keyframes || TIME_KEYFRAMES, h = wrapHour(hour);
  var a = kf[0], b = kf[kf.length - 1];
  for (var i = 0; i < kf.length - 1; i++)
    if (h >= kf[i].t && h <= kf[i + 1].t){ a = kf[i]; b = kf[i + 1]; break; }
  var f = smooth((h - a.t) / Math.max(0.0001, b.t - a.t));
  var s = { hour: h, label: f < 0.5 ? a.label : b.label };
  NUM_FIELDS.forEach(function(k){
    /* bg/env span ~3000x between sunset and deep night; linear
       lerp keeps the sky near sunset brightness for most of dusk
       then drops off a cliff. Log-space lerp = perceptually even
       fade (equal ratios per equal time). Both are >0 in every
       keyframe, so log is safe. */
    s[k] = (k === 'bg' || k === 'env')
      ? Math.exp(lerp(Math.log(a[k]), Math.log(b[k]), f))
      : lerp(a[k], b[k], f);
  });
  COL_FIELDS.forEach(function(k){ s[k] = lerpColor(a[k], b[k], f); });
  var az = s.az * Math.PI / 180, el = s.el * Math.PI / 180;
  s.sunDir = { x: Math.sin(az) * Math.cos(el), y: Math.sin(el),
               z: -Math.cos(az) * Math.cos(el) }; /* toward key light */
  /* HDRI orientation is FIXED (skyOrientation.js): rotating the
     photographed sky to chase azimuth made clouds visibly spin,
     worst across the dusk->night jump and during T scrubs. */
  s.audio = audioScalesAt(h);
  return s;
}

/* Pure: ambient layer multipliers by hour. Crickets own the
   night (in at dusk 18.9->19.8, out at dawn 5.2->6.3), gulls own
   the day, waves always, wind eases off at night. Multipliers
   only — ambientAudio base gains + N mute stay in charge. */
export function audioScalesAt(hour){
  var h = wrapHour(hour);
  var crickets = h >= 12 ? smooth((h - 18.9) / 0.9)
                         : 1 - smooth((h - 5.2) / 1.1);
  var gulls = smooth((h - 6.0) / 1.5) * (1 - smooth((h - 18.0) / 1.2));
  var night = Math.max(crickets, 1 - smooth((h - 5.5) / 1.5)) *
              (h >= 12 ? smooth((h - 18.5) / 1.0) : 1);
  return { ocean: lerp(1, 0.9, night), wind: lerp(1, 0.65, night),
           gulls: gulls, crickets: crickets };
}

export function formatClock(hour){
  var h = wrapHour(hour), hh = Math.floor(h);
  var mm = Math.floor((h - hh) * 60);
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
}

/* createTimeCycle(options) — all hooks optional:
   scene, renderer, sunRig (shadows.js return value; needs the
   setSunDirection(azDeg, elDeg) patch in INTEGRATION.md, else
   colour/intensity still apply and direction stays fixed),
   hemisphere (THREE.HemisphereLight), setStreetLights(v),
   setAudioScales(scales), hudEl (element for "18:33 · Sunset"),
   cycleMinutes, startHour, bindKeys, onUpdate(s).
   Returns {update(dt), setHour(h), advance(hours), pause(),
   resume(), togglePause(), setSpeed(mult), getState(), dispose()} */
export function createTimeCycle(options){
  options = options || {};
  var cycleMin = options.cycleMinutes || TIME_CYCLE_DEFAULTS.cycleMinutes;
  var hour = wrapHour(options.startHour !== undefined
    ? options.startHour : TIME_CYCLE_DEFAULTS.startHour);
  var paused = false, speed = 1, scrub = null; /* {from,to,t} tween */
  var lastHud = '', state = sampleTimeCycle(hour);

  /* REVISION 11 (integration): the LOOK (sun colour/intensity/
     direction, fog, exposure, IBL, CSS grade, lamp emissive, ocean)
     is applied by ONE owner — lightingPresets.applyLightingKeyframe
     via the integrator's onUpdate hook in main.js, which maps this
     state onto the 24-field keyframe contract. This module keeps:
     the clock, the street-light and
     audio-scale hooks, and the HUD clock. No double-applying. */
  function apply(s){
    if (options.setStreetLights) options.setStreetLights(s.street);
    if (options.setAudioScales) options.setAudioScales(s.audio);
    if (options.hudEl){
      var txt = formatClock(s.hour) + ' · ' + s.label;
      if (txt !== lastHud){ lastHud = txt; options.hudEl.textContent = txt; }
    }
    if (options.onUpdate) options.onUpdate(s);
  }
  apply(state); /* start exactly on the sunset look, frame one */

  function onKey(e){
    if (!e.key || e.key.toLowerCase() !== 't' || e.repeat) return;
    if (e.shiftKey) paused = !paused; else api.advance(1);
  }
  var bind = options.bindKeys !== undefined ? options.bindKeys
                                            : TIME_CYCLE_DEFAULTS.bindKeys;
  if (bind && typeof window !== 'undefined')
    window.addEventListener('keydown', onKey);

  var api = {
    update: function(dt){
      if (scrub){ /* smooth 1.5 s scrub, no lighting pop */
        scrub.t += dt / 1.5;
        hour = wrapHour(lerp(scrub.from, scrub.to, smooth(scrub.t)));
        if (scrub.t >= 1) scrub = null;
      } else if (!paused){
        hour = wrapHour(hour + dt * speed * 24 / (cycleMin * 60));
      } else return state;
      state = sampleTimeCycle(hour); apply(state); return state;
    },
    setHour: function(h){ scrub = null; hour = wrapHour(h);
      state = sampleTimeCycle(hour); apply(state); return state; },
    advance: function(hours){ scrub = { from: hour, to: hour + hours, t: 0 }; },
    pause: function(){ paused = true; },
    resume: function(){ paused = false; },
    togglePause: function(){ paused = !paused; return paused; },
    isPaused: function(){ return paused; },
    setSpeed: function(m){ speed = m; },   /* e.g. 20 = fast-forward */
    getState: function(){ return state; },
    dispose: function(){ if (typeof window !== 'undefined')
      window.removeEventListener('keydown', onKey); }
  };
  return api;
}
