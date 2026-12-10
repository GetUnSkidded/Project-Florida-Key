/* js/entities/carLights.js — working El Camino headlights +
   taillights with glare flares, auto-on at dusk (task 32).
   The mesh names its lamps (verified on shipped GLB):
   'WhiteHalogens' (Lights) nose, 'Tailight' [sic]
   (Taillights) + 'ReverseLights' tail; LeftDRL/RightDRL
   side markers left alone. This module drives those parts'
   emissive, adds halogen yellow-white head glare + red tail
   glare sprites (additive, depth-tested, view-angle faded:
   chase cam reads red rear, orbit/front reads halogen),
   and real illumination: 2 SpotLights (no shadows) + 1 red
   PointLight flaring under braking. Group parents under
   shellGroup, so boat pitch/roll/bump/airtime move lamps,
   glare and beam aim with the body.
   AUTO-ON: fed the same 0..1 street factor as lamp emissive
   + street glare (main.js setStreet), remapped: starts in
   golden hour, full by sunset, fades out through dawn, off
   in daytime (no DRL). Brake lamps work day or night;
   reverse lamps when reversing. Until the El Camino binds,
   emissive lens boxes + same glare/beams dress the box car.
   Depends on: global THREE (injectable); pure helpers
   autoLightLevel/angleFade/distanceFade are Node-testable. */
import { CAR_LIGHTS_DEFAULTS, EL_CAMINO_LIGHT_POSITIONS, BOX_LIGHT_POSITIONS,
  CAR_LIGHT_PARTS, autoLightLevel, angleFade, distanceFade, makeGlowTexture } from './carLightsMath.js';
export { CAR_LIGHTS_DEFAULTS, EL_CAMINO_LIGHT_POSITIONS, BOX_LIGHT_POSITIONS,
  CAR_LIGHT_PARTS, autoLightLevel, angleFade, distanceFade } from './carLightsMath.js';


/* createCarLights({THREE?, texture?, ...defaults overrides})
   -> {group, setLevel(streetFactor), update(camera, {dt,
       brake, reverse}), bindElCamino(shellGroup),
       getLevel(), dispose()}
   Parent group under the vehicle shellGroup. setLevel takes
   the raw street factor (same value as setStreetLightsOn);
   update() per frame for angle/distance glare fade + brake
   smoothing (camera may be null -> glare unfaded). */
export function createCarLights(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('carLights: THREE required');
  var o = {}, k;
  for (k in CAR_LIGHTS_DEFAULTS) o[k] = CAR_LIGHTS_DEFAULTS[k];
  for (k in deps) if (k in o) o[k] = deps[k];

  var group = new THREE.Group();
  group.name = 'carLights';
  var tex = deps.texture || makeGlowTexture(THREE);

  function glareSprite(color) {
    var mat = new THREE.SpriteMaterial({
      map: tex || undefined, color: color, transparent: true,
      opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: true, fog: false
    });
    var sp = new THREE.Sprite(mat);
    sp.renderOrder = 11; /* after street halos (10) */
    group.add(sp);
    return sp;
  }

  var headGlare = [glareSprite(o.headColor), glareSprite(o.headColor)];
  var tailGlare = [glareSprite(o.tailColor), glareSprite(o.tailColor)];
  var reverseGlare = [glareSprite(o.reverseColor), glareSprite(o.reverseColor)];

  /* Real beams: two spotlights, no shadows (sun rig owns
     shadows; car-light shadows would double the shadow cost
     for a pool of light). Targets parented to the group so
     aim follows shell pitch/roll/airtime attitude. */
  var spots = [0, 1].map(function () {
    var spot = new THREE.SpotLight(o.headColor, 0, o.spotDistance,
      o.spotAngle, o.spotPenumbra, o.spotDecay);
    spot.castShadow = false;
    group.add(spot);
    group.add(spot.target);
    return spot;
  });
  var tailPoint = new THREE.PointLight(o.tailColor, 0,
    o.tailPointDistance, 2);
  tailPoint.castShadow = false;
  tailPoint.position.set(0, 0.18, -2.55); /* well behind/below the
     tail: close in, physical falloff blows out the plate */
  group.add(tailPoint);

  /* Fallback lens boxes for the red box car; hidden on bind. */
  var fallback = new THREE.Group();
  fallback.name = 'carLightsFallbackLenses';
  var fbMats = {
    head: new THREE.MeshStandardMaterial({ color: 0xf5ead0,
      emissive: o.headColor, emissiveIntensity: 0, roughness: 0.3 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x7a0d08,
      emissive: o.tailColor, emissiveIntensity: 0, roughness: 0.3 }),
    reverse: new THREE.MeshStandardMaterial({ color: 0xe8e4da,
      emissive: o.reverseColor, emissiveIntensity: 0, roughness: 0.3 })
  };
  var fbSizes = { head: [0.30, 0.13, 0.03], tail: [0.34, 0.09, 0.03],
                  reverse: [0.12, 0.06, 0.03] };
  ['head', 'tail', 'reverse'].forEach(function (kind) {
    BOX_LIGHT_POSITIONS[kind].forEach(function (p) {
      var s = fbSizes[kind];
      var lens = new THREE.Mesh(new THREE.BoxGeometry(s[0], s[1], s[2]),
        fbMats[kind]);
      lens.position.set(p[0], p[1], p[2]);
      lens.castShadow = false; lens.receiveShadow = false;
      fallback.add(lens);
    });
  });
  group.add(fallback);

  /* El Camino lens materials, filled by bindElCamino. */
  var lensMats = { head: null, tail: null, reverse: null };
  var bound = false;

  function place(positions) {
    positions.head.forEach(function (p, i) {
      headGlare[i].position.set(p[0], p[1], p[2] + 0.10);
      spots[i].position.set(p[0], p[1], p[2]);
      spots[i].target.position.set(p[0] * 1.25, o.spotAimY, o.spotAimZ);
    });
    positions.tail.forEach(function (p, i) {
      tailGlare[i].position.set(p[0], p[1], p[2] - 0.08);
    });
    positions.reverse.forEach(function (p, i) {
      reverseGlare[i].position.set(p[0], p[1], p[2] - 0.08);
    });
  }
  place(BOX_LIGHT_POSITIONS);

  var level = 0;        /* auto-on level 0..1 */
  var brakeLevel = 0;   /* smoothed 0..1 */
  var reverseOn = false;
  var headFade = 1, tailFade = 1, distFade = 1;

  function apply() {
    var tailBase = Math.max(level, brakeLevel * 0.9);
    spots.forEach(function (s) { s.intensity = o.spotIntensity * level; });
    tailPoint.intensity = o.tailPointIntensity * level +
      (o.tailBrakePointIntensity - o.tailPointIntensity) * brakeLevel *
        Math.max(level, 0.55);
    var headEm = o.headEmissive * level;
    var tailEm = o.tailEmissive * tailBase +
      (o.tailBrakeEmissive - o.tailEmissive) * brakeLevel;
    var revEm = reverseOn ? o.reverseEmissive : 0;
    if (lensMats.head) lensMats.head.emissiveIntensity = headEm;
    if (lensMats.tail) lensMats.tail.emissiveIntensity = tailEm;
    if (lensMats.reverse) lensMats.reverse.emissiveIntensity = revEm;
    fbMats.head.emissiveIntensity = headEm;
    fbMats.tail.emissiveIntensity = tailEm;
    fbMats.reverse.emissiveIntensity = revEm;

    headGlare.forEach(function (sp) {
      sp.material.opacity = o.headGlareOpacity * level * headFade * distFade;
      var s = o.headGlareSize * (0.75 + 0.25 * level);
      sp.scale.set(s, s, 1);
      sp.visible = sp.material.opacity > 0.004;
    });
    tailGlare.forEach(function (sp) {
      var op = (o.tailGlareOpacity * tailBase +
        (o.tailBrakeGlareOpacity - o.tailGlareOpacity) * brakeLevel) *
        tailFade * distFade;
      sp.material.opacity = op;
      var s = o.tailGlareSize +
        (o.tailBrakeGlareSize - o.tailGlareSize) * brakeLevel;
      sp.scale.set(s, s * 0.72, 1); /* wide, short: lamp bar shape */
      sp.visible = op > 0.004;
    });
    reverseGlare.forEach(function (sp) {
      sp.material.opacity = reverseOn
        ? o.reverseGlareOpacity * tailFade * distFade : 0;
      sp.scale.set(o.reverseGlareSize, o.reverseGlareSize, 1);
      sp.visible = sp.material.opacity > 0.004;
    });
    group.visible = level > 0.004 || brakeLevel > 0.004 || reverseOn;
  }
  apply();

  var _wp = new THREE.Vector3(), _fwd = new THREE.Vector3(),
      _toCam = new THREE.Vector3();

  return {
    group: group,
    /* Raw street factor in (same as setStreetLightsOn). */
    setLevel: function (streetFactor) {
      level = autoLightLevel(streetFactor, o);
      apply();
      return level;
    },
    getLevel: function () { return level; },
    isBound: function () { return bound; },
    /* Find the named lamp meshes in the loaded El Camino
       shell, take over their emissive, move glare/beams to
       the measured lamp centres, hide fallback lenses.
       Returns true if head+tail parts were found. */
    bindElCamino: function (shell) {
      if (!shell || !shell.traverse) return false;
      var found = {};
      shell.traverse(function (obj) {
        if (!obj.isMesh) return;
        for (var kind in CAR_LIGHT_PARTS)
          if (obj.name === CAR_LIGHT_PARTS[kind]) found[kind] = obj;
      });
      if (!found.head || !found.tail) return false;
      var emissives = { head: o.headColor, tail: o.tailColor,
                        reverse: o.reverseColor };
      for (var kind2 in found) {
        var mat = found[kind2].material;
        if (mat && mat.emissive) {
          mat.emissive.setHex(emissives[kind2]);
          mat.emissiveIntensity = 0;
          lensMats[kind2] = mat;
        }
      }
      place(EL_CAMINO_LIGHT_POSITIONS);
      fallback.visible = false;
      bound = true;
      apply();
      return true;
    },
    /* Per frame: view-angle + distance glare fade, brake
       smoothing (filament-fast), reverse lamps. */
    update: function (camera, opts) {
      opts = opts || {};
      var dt = Math.min(Math.max(opts.dt || 0.016, 0), 0.1);
      var brakeTarget = opts.brake ? 1 : 0;
      brakeLevel += (brakeTarget - brakeLevel) *
        Math.min(1, dt * 14);
      if (Math.abs(brakeTarget - brakeLevel) < 0.002)
        brakeLevel = brakeTarget;
      reverseOn = !!opts.reverse;
      if (camera && camera.position) {
        group.getWorldPosition(_wp);
        group.getWorldDirection(_fwd); /* +z = nose */
        _toCam.copy(camera.position).sub(_wp);
        var dist = _toCam.length();
        if (dist > 0.001) {
          var dotF = _toCam.normalize().dot(_fwd);
          headFade = angleFade(dotF, true);
          tailFade = angleFade(dotF, false);
        }
        distFade = distanceFade(dist, o);
      }
      apply();
    },
    dispose: function () {
      group.traverse(function (obj) {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
      if (tex && !deps.texture) tex.dispose();
      group.removeFromParent();
    }
  };
}
