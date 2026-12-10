/* js/systems/trafficHorns.js — NPC horn playback (Rev 33,
   task 99). Sounds found via Openverse, all CC0 (Freesound):
   car-a "car_horn.wav" KRAFTWERK2K1, car-b "Beep Beep.mp3"
   DigPro120, car-c "Car Horn" danlucaz, truck "Truck Horn"
   danlucaz. Trimmed + peak-normalised to ogg in assets/audio.
   Short honk = brief tap (gain envelope cuts the clip),
   long = full clip. Positional: distance gain + stereo pan
   relative to the player heading; pitch by car size
   (hornPitch in trafficCarData). Own AudioContext, created
   lazily on first honk attempt after a user gesture (the
   game already gates audio on gesture); volume sits under
   the radio (radio station volume 0.9, horns peak ~0.5 at
   5 m, inaudible past ~90 m). Mute follows the N key via
   setMuted from the wiring. */
import { TRAFFIC_CAR_MODELS, TRAFFIC_HORN_URLS }
  from '../data/trafficCarData.js';

export function createTrafficHorns() {
  var ctx = null, master = null, buffers = {}, loading = false;
  var muted = false, played = 0;
  function ensureCtx() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    var AC = typeof window !== 'undefined' &&
      (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    if (!loading) {
      loading = true;
      var urls = TRAFFIC_HORN_URLS.car.concat([TRAFFIC_HORN_URLS.truck]);
      urls.forEach(function (url) {
        fetch(url).then(function (r) { return r.arrayBuffer(); })
          .then(function (buf) { return ctx.decodeAudioData(buf); })
          .then(function (audio) { buffers[url] = audio; })
          .catch(function () { /* horn stays silent, no crash */ });
      });
    }
    return true;
  }
  /* event {x,z,model,variant,long}; listener {x,z,heading} */
  function honk(ev, listener) {
    if (muted || !listener || !ensureCtx()) return false;
    var dx = ev.x - listener.x, dz = ev.z - listener.z;
    var dist = Math.hypot(dx, dz);
    if (dist > 95) return false;
    var spec = TRAFFIC_CAR_MODELS[ev.model] || {};
    var big = spec.cls === 'work' || ev.model === 'suv' ||
      ev.model === 'minivan';
    var url = big ? TRAFFIC_HORN_URLS.truck
      : TRAFFIC_HORN_URLS.car[ev.variant % 3];
    var buf = buffers[url];
    if (!buf) return false;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (spec.hornPitch || 0.9) *
      (0.96 + Math.random() * 0.08);
    var gain = ctx.createGain();
    var vol = Math.min(0.55, 3.2 / (3.2 + dist)) *
      (ev.long ? 1 : 0.8);
    var t = ctx.currentTime;
    var dur = ev.long ? Math.min(buf.duration, 1.1) : 0.22;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.setValueAtTime(vol, t + Math.max(0.03, dur - 0.06));
    gain.gain.linearRampToValueAtTime(0, t + dur);
    var node = gain;
    if (ctx.createStereoPanner) {
      var pan = ctx.createStereoPanner();
      var fx = Math.sin(listener.heading), fz = Math.cos(listener.heading);
      var right = dist > 0.1 ? (dx * fz - dz * fx) / dist : 0;
      pan.pan.value = Math.max(-0.85, Math.min(0.85, right));
      gain.connect(pan); node = pan;
    }
    src.connect(gain);
    node.connect(master);
    src.start(t);
    src.stop(t + dur + 0.05);
    /* dispose nodes on end (Rev 30 leak lesson) */
    src.onended = function () {
      try { src.disconnect(); gain.disconnect(); node.disconnect(); }
      catch (e) { /* already gone */ }
    };
    played++;
    return true;
  }
  return { honk: honk,
    setMuted: function (m) { muted = !!m; },
    unlock: function () { ensureCtx(); },
    counts: function () { return { played: played,
      loaded: Object.keys(buffers).length }; } };
}
