/* js/systems/crashWiring.js — crash FX wired together:
   trigger (crashFx) -> sound (crashAudio) + sparks
   (crashSparks) + camera jolt (injected addShake, camera.js
   addCrashShake). main.js owns: create at boot, initCrashFx()
   beside the other audio inits, setCrashFxMuted from the
   single N-mute toggleSound, updateCrashFx(dt, carState,
   camera) per frame; returned duck (0..1) folds into the
   radio duck (big hits duck radio briefly).
   Depends on: crashFx, crashAudio, crashSparks. */
import { createCrashTrigger } from './crashFx.js';
import { initCrashAudio, playCrashEvent, setCrashMuted,
  setScrapeLoop } from './crashAudio.js';
import { createCrashSparks } from './crashSparks.js';

export function createCrashFx(scene, deps) {
  deps = deps || {};
  var trigger = createCrashTrigger();
  var sparks = createCrashSparks({});
  if (scene) scene.add(sparks.group);
  var addShake = deps.addShake || function () {};
  return {
    init: initCrashAudio,
    setMuted: setCrashMuted,
    sparks: sparks,
    /* Per frame. feed = physics state (impact/scrape fields).
       Returns duck multiplier for radio (1 = no duck). */
    update: function (dt, feed, camera) {
      var out = trigger.update(dt, feed);
      if (out.event) {
        playCrashEvent(out.event);
        addShake(out.event.shake);
        if (out.event.sparks > 0) sparks.burst(out.event);
      }
      setScrapeLoop(out.scrapeGain);
      if (out.grindSparks > 0 && out.scrapePoint)
        sparks.burst({ x: out.scrapePoint.x, y: out.scrapePoint.y,
          z: out.scrapePoint.z, nx: out.scrapePoint.nx,
          nz: out.scrapePoint.nz, count: out.grindSparks,
          intensity: Math.min(1, out.scrapePoint.vt / 12) });
      sparks.update(dt, camera);
      return out.duck;
    }
  };
}
