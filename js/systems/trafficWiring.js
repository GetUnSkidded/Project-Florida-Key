/* js/systems/trafficWiring.js — main.js glue for traffic
   control (Revision 22; road paint deferred Revision 23),
   kept out of main.js (300-line rule, same pattern as
   radioWiring/crashWiring).
   createTrafficWiring(scene, deckAt, patchMaterial) starts the
   kit load and
   adds furniture when ready. Lane markings + road patches are
   built by buildRoadPaint(ground) — main calls it once the
   raycast ground index exists, so decal/patch vertices sample
   the EXACT deck instead of the coarse baked grid (the Rev 22
   floating-paint root cause). If main never calls it (ground
   build failure), a 25 s fallback builds markings from deckAt
   and skips patches. Registry ids/positions unchanged.
   Returns {signals, update(dt,camera,streetLevel),
   addColliders(world), buildRoadPaint(ground)}.
   The controller API is exposed as window.__traffic for
   verification and future traffic AI. */

import { createTrafficSignals } from './trafficSignals.js';
import { createTrafficFurniture } from './trafficFurniture.js';
import { createSignalLights } from './signalLights.js';
import { createLaneMarkings } from './laneMarkings.js';
import { createRoadPatches } from './roadPatches.js';
import { createTrafficPaths } from './trafficPaths.js';
import { createTrafficDebug } from './trafficDebug.js';

export function createTrafficWiring(scene, deckAt, patchMaterial) {
  var signals = createTrafficSignals();
  /* invisible lane-path graph + F2 debug lines (off by default) */
  var paths = createTrafficPaths({ deckAt: deckAt });
  var pathsDebug = createTrafficDebug(scene, paths);
  if (typeof window !== 'undefined') {
    window.__traffic = signals;
    window.__trafficPaths = paths;
    window.__trafficDebug = pathsDebug;
  }
  var furniture = null, paintBuilt = false, signalLights = null;
  function buildRoadPaint(ground) {
    if (paintBuilt) return null;
    paintBuilt = true;
    var lm = createLaneMarkings(
      { signals: signals, deckAt: deckAt, ground: ground || null });
    scene.add(lm.mesh);
    /* patchMaterial = shared asphalt PBR (roadMats.materials.asphalt)
       so junction fill matches the road texture/env (Rev 24). */
    var rp = createRoadPatches({ signals: signals, ground: ground || null,
                                 material: patchMaterial || null });
    scene.add(rp.mesh);
    if (typeof window !== 'undefined') {
      window.__laneMarkings = lm;
      window.__roadPatches = rp;
    }
    return { markings: lm, patches: rp };
  }
  if (typeof setTimeout !== 'undefined')
    setTimeout(function () { buildRoadPaint(null); }, 25000);
  var ready = createTrafficFurniture({ signals: signals, deckAt: deckAt })
    .then(function (tf) {
      furniture = tf;
      scene.add(tf.group);
      /* pooled real lights: lit signals emit onto ground/car */
      signalLights = createSignalLights({ heads: tf.heads, signals: signals });
      scene.add(signalLights.group);
      if (typeof window !== 'undefined') {
        window.__trafficFurniture = tf;
        window.__signalLights = signalLights;
      }
      return tf;
    })
    .catch(function (err) {
      console.warn('Traffic furniture failed', err);
      return null;
    });
  return {
    signals: signals,
    paths: paths,
    pathsDebug: pathsDebug,
    ready: ready,
    buildRoadPaint: buildRoadPaint,
    update: function (dt, camera, streetLevel) {
      if (furniture) furniture.update(dt, camera, streetLevel);
      else signals.update(dt);
      if (signalLights) signalLights.update(dt, camera, streetLevel);
    },
    addColliders: async function (world) {
      var tf = await ready;
      if (tf && world) world.addAll(tf.colliders);
      return tf ? tf.colliders.length : 0;
    }
  };
}
