/* js/systems/tyreSmoke.js — tyre smoke particles.
   Billboard puffs emitted at slipping contact patches: big
   billowing white cloud for a burnout, lighter wisps for
   drift/handbrake. Soft look from an fbm-noise puff texture
   (assets/textures/tyre/smoke.png, procedural/original — see
   tools/make_textures.py in staging, CC0 by construction),
   alpha fade in/out, growth, buoyant rise, drift with the
   car's velocity + a light wind. Rev28 (staging 78): night
   smoke read PURE WHITE — unlit MeshBasicMaterial + near-white
   texture (RGB ~241) + instance tint set in linear space
   (0.42 linear displays ~0.68 sRGB) + day alpha tiers against
   a black sky. Night tint is now genuinely dark in linear
   terms and alpha scales down after dusk (smokeNightAlphaScale);
   day/sunset values unchanged. Rev29 (staging 79): still too
   bright white at night on the user's PC, so nightAlphaScale
   halves again (0.45 -> 0.22), tintNight halves in linear
   terms, AND the night scale now multiplies the tier MATERIAL
   opacities instead of the pre-tier alpha — nearest-tier
   assignment floored every faint puff at the 0.012 tier and
   rounded the night peak up (0.0217 -> 0.025), so halving the
   alpha alone would not have halved the rendered brightness.
   Material scaling is exact for every puff; at day/dusk the
   scale is 1, so day rendering is bit-identical. Deliberately FAINT
   (opacityScale): a wispy suggestion of smoke, car clearly
   visible through a burnout — Rev17 still read way too
   visible/solid on the user's PC, so Rev18 cuts hard.

   Rendering: pooled InstancedMesh quads in 5 alpha tiers
   (per-instance alpha is not portable to the WebGPU node path;
   tier assignment by current alpha gives the same fade with
   plain MeshBasicMaterial on both backends — same reasoning
   as lightGlare.js). Depth test ON (smoke occludes behind the
   car/bridge), depth write OFF, fog ON (smoke should haze
   with distance like everything else). Cap is hard: emission
   stops at the pool size, oldest puffs are recycled first.

   Feed per frame:
     smoke.update(dt, camera, {
       slip,    // computeWheelSlip() result (tyreSlip.js)
       wheels,  // wheelWorldPositions() [4]
       vx, vz, heading, speed })
     smoke.setLightLevel(street01)  // same dusk factor as lamps:
                                     // warm tint at sunset, dim night
   Depends on: global THREE (injectable), tyreSlip.js output. */

export var TYRE_SMOKE_DEFAULTS = {
  maxParticles: 260,
  textureUrl: 'assets/textures/tyre/smoke.png',
  /* emission particles/sec/wheel at intensity 1 */
  rateDrift: 17, rateBurnout: 24,
  lifeMin: 1.1, lifeMax: 2.4,        /* s, scaled by intensity */
  /* smaller puffs than Rev17 (2.9/3.4): less overlap area
     stacking to solid in the burnout core */
  sizeStart: 0.45, sizeEnd: 2.4,     /* m quad diameter */
  sizeEndBurnout: 2.8,
  rise: 1.15,                        /* m/s buoyant rise */
  drag: 1.6,                         /* 1/s velocity damping */
  windX: 0.35, windZ: 0.12,          /* m/s ambient drift */
  /* ONE overall opacity knob: multiplies every puff's peak.
     Rev16 1.0-equiv (0.34/0.38) too solid; Rev17 0.58
     (~0.20/0.22) STILL way too visible per user. 0.26 =>
     effective peaks ~0.088 drift / ~0.099 burnout, and with
     fewer/smaller puffs the stacked cloud stays translucent.
     Raise for denser, lower for wispier — tiers spaced for 0.26. */
  opacityScale: 0.26,
  peakAlphaDrift: 0.34, peakAlphaBurnout: 0.38,
  /* finer, lower tiers matched to scaled peaks (Rev16 tiers
     [0.08..0.52] rounded drift puffs UP to 0.38 material
     opacity — part of the solidity). Max tier = max peak. */
  alphaTiers: [0.012, 0.025, 0.045, 0.065, 0.095],
  /* envelope exponent: >1 fades in slower / lower average
     alpha than Rev16's 0.7 (which rushed to near-peak) */
  alphaCurve: 1.35,
  /* tint by street-light factor: day white -> sunset warm ->
     night dim blue-grey (street 0..1, peak warmth mid-way) */
  tintDay: [0.96, 0.96, 0.95],
  tintSunset: [1.0, 0.86, 0.74],
  /* LINEAR-space values (setRGB working space): Rev29
     [0.028,0.033,0.045] displays ~[0.18,0.20,0.24] sRGB —
     dark blue-grey (Rev28 was [0.055,0.065,0.085] =
     ~[0.26,0.28,0.32]; pre-Rev28 [0.42,0.45,0.52] = ~0.68
     sRGB read pure white). Halving the linear tint caps how
     bright a stacked burnout core can saturate, which alpha
     alone cannot: many overlapping puffs converge on the tint
     colour regardless of per-puff alpha. */
  tintNight: [0.028, 0.033, 0.045],
  /* alpha multiplier at full night (street01=1), ramped in
     over street01 0.5..1 so day/dusk (<=0.5) is unchanged:
     peak burnout alpha 0.099 -> ~0.022, drift 0.088 ->
     ~0.019 (Rev28: 0.45 -> 0.045/0.040, still too bright).
     Applied to tier material opacities in update(), NOT to
     the alpha fed to tier assignment (see header). */
  nightAlphaScale: 0.22
};

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/* Emission rate (particles/s) for one wheel. Pure, tested. */
export function smokeEmissionRate(intensity, burnout, opts) {
  var o = opts || TYRE_SMOKE_DEFAULTS;
  if (!(intensity > 0.02)) return 0;
  var rate = o.rateDrift + (o.rateBurnout - o.rateDrift) * clamp01(burnout || 0);
  return rate * intensity * intensity * (0.35 + 0.65 * intensity);
}
/* Alpha envelope over a puff's life. Pure, tested.
   curve defaults to TYRE_SMOKE_DEFAULTS.alphaCurve. */
export function smokeAlpha(age01, peak, curve) {
  if (age01 <= 0 || age01 >= 1) return 0;
  var c = curve > 0 ? curve : TYRE_SMOKE_DEFAULTS.alphaCurve;
  return peak * Math.pow(Math.sin(Math.PI * age01), c);
}
/* Night alpha scale: 1 through dusk (street01<=0.5, day and
   sunset unchanged), ramping to nightAlphaScale at full night.
   Pure, tested. */
export function smokeNightAlphaScale(street01, opts) {
  var o = opts || TYRE_SMOKE_DEFAULTS, s = clamp01(street01 || 0);
  if (s <= 0.5) return 1;
  var t = (s - 0.5) * 2;
  return 1 + ((o.nightAlphaScale != null ? o.nightAlphaScale : 0.22) - 1) * t;
}
export function smokeTint(street01, opts) {
  var o = opts || TYRE_SMOKE_DEFAULTS, s = clamp01(street01 || 0);
  var a = s < 0.5 ? o.tintDay : o.tintSunset;
  var b = s < 0.5 ? o.tintSunset : o.tintNight;
  var t = s < 0.5 ? s * 2 : (s - 0.5) * 2;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
          a[2] + (b[2] - a[2]) * t];
}

export function createTyreSmoke(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('tyreSmoke: THREE required');
  var o = {}, k;
  for (k in TYRE_SMOKE_DEFAULTS) o[k] = TYRE_SMOKE_DEFAULTS[k];
  for (k in deps) if (k in o) o[k] = deps[k];
  var rng = deps.random || Math.random;

  var group = new THREE.Group(); group.name = 'tyreSmoke';
  var tex = deps.texture || null;
  var tiers = o.alphaTiers.map(function (alpha) {
    var mat = new THREE.MeshBasicMaterial({
      map: tex || undefined, transparent: true, opacity: alpha,
      depthWrite: false, depthTest: true, fog: true,
      side: THREE.DoubleSide });
    var mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, o.maxParticles);
    mesh.frustumCulled = false; mesh.renderOrder = 11; mesh.count = 0;
    group.add(mesh);
    return mesh;
  });
  if (!tex && THREE.TextureLoader) {
    new THREE.TextureLoader().load(o.textureUrl, function (loaded) {
      loaded.colorSpace = THREE.SRGBColorSpace;
      tiers.forEach(function (m) { m.material.map = loaded; m.material.needsUpdate = true; });
      tex = loaded;
    });
  }

  var pool = [];
  for (var i = 0; i < o.maxParticles; i++)
    pool.push({ alive: false, age: 0, life: 1, x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0, size0: 0.4, size1: 2, peak: 0.3,
      angle: 0, spin: 0, shade: 1 });
  var cursor = 0, emitAcc = [0, 0, 0, 0], lightLevel = 0.15, alive = 0;

  function spawn(wheel, intensity, burnout, sample) {
    var p = pool[cursor]; cursor = (cursor + 1) % pool.length;
    var fx = Math.sin(sample.heading || 0), fz = Math.cos(sample.heading || 0);
    var back = 0.6 + 2.2 * burnout + Math.abs(sample.speed || 0) * 0.06;
    p.alive = true; p.age = 0;
    p.life = (o.lifeMin + (o.lifeMax - o.lifeMin) * intensity) * (0.75 + 0.5 * rng());
    p.x = wheel.x + (rng() - 0.5) * 0.22;
    p.y = wheel.y + 0.16 + rng() * 0.12;
    p.z = wheel.z + (rng() - 0.5) * 0.22;
    p.vx = (sample.vx || 0) * 0.22 - fx * back * (0.5 + rng() * 0.7)
         + (rng() - 0.5) * 0.9;
    p.vz = (sample.vz || 0) * 0.22 - fz * back * (0.5 + rng() * 0.7)
         + (rng() - 0.5) * 0.9;
    p.vy = o.rise * (0.55 + 0.8 * rng()) * (0.7 + 0.6 * burnout);
    p.size0 = o.sizeStart * (0.7 + 0.6 * rng());
    p.size1 = (burnout > 0.4 ? o.sizeEndBurnout : o.sizeEnd)
      * (0.65 + 0.55 * intensity) * (0.8 + 0.45 * rng());
    p.peak = (o.peakAlphaDrift
      + (o.peakAlphaBurnout - o.peakAlphaDrift) * burnout)
      * (0.45 + 0.55 * intensity) * o.opacityScale;
    p.angle = rng() * Math.PI * 2;
    p.spin = (rng() - 0.5) * 1.6;
    p.shade = 0.82 + 0.18 * rng();
  }

  var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(),
      qRoll = new THREE.Quaternion(), v = new THREE.Vector3(),
      s = new THREE.Vector3(), col = new THREE.Color(),
      zAxis = new THREE.Vector3(0, 0, 1);

  return {
    group: group,
    setLightLevel: function (street01) { lightLevel = clamp01(street01 || 0); },
    aliveCount: function () { return alive; },
    update: function (dt, camera, sample) {
      dt = Math.min(Math.max(dt || 0, 0), 0.05);
      sample = sample || {};
      var slip = sample.slip, wheels = sample.wheels || [];
      if (slip && dt > 0) {
        for (var wi = 0; wi < 4; wi++) {
          var w = slip.wheels[wi], pos = wheels[wi];
          if (!w || !pos || pos.contact === false) { emitAcc[wi] = 0; continue; }
          emitAcc[wi] += smokeEmissionRate(w.intensity, slip.burnout, o) * dt;
          while (emitAcc[wi] >= 1) {
            emitAcc[wi] -= 1;
            spawn(pos, w.intensity, slip.burnout, sample);
          }
        }
      }
      var tint = smokeTint(lightLevel, o);
      var nightScale = smokeNightAlphaScale(lightLevel, o);
      var counts = tiers.map(function () { return 0; });
      alive = 0;
      var dragF = Math.exp(-o.drag * dt);
      for (var i = 0; i < pool.length; i++) {
        var p = pool[i];
        if (!p.alive) continue;
        p.age += dt;
        if (p.age >= p.life) { p.alive = false; continue; }
        p.vx = p.vx * dragF + o.windX * dt;
        p.vz = p.vz * dragF + o.windZ * dt;
        p.vy += o.rise * 0.35 * dt; /* buoyancy keeps it climbing */
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.angle += p.spin * dt;
        alive++;
        if (!camera) continue;
        var age01 = p.age / p.life;
        /* tier by UNSCALED alpha; nightScale hits material
           opacity below so the 0.012 tier floor cannot round
           faint night puffs back up (Rev29, see header) */
        var alpha = smokeAlpha(age01, p.peak, o.alphaCurve);
        var tier = 0, best = 1e9;
        for (var ti = 0; ti < o.alphaTiers.length; ti++) {
          var d = Math.abs(o.alphaTiers[ti] - alpha);
          if (d < best) { best = d; tier = ti; }
        }
        var size = p.size0 + (p.size1 - p.size0) * Math.pow(age01, 0.6);
        q.copy(camera.quaternion);
        qRoll.setFromAxisAngle(zAxis, p.angle);
        q.multiply(qRoll);
        v.set(p.x, p.y, p.z); s.set(size, size, 1);
        m4.compose(v, q, s);
        var mesh = tiers[tier], idx = counts[tier]++;
        mesh.setMatrixAt(idx, m4);
        mesh.setColorAt(idx, col.setRGB(
          tint[0] * p.shade, tint[1] * p.shade, tint[2] * p.shade));
      }
      tiers.forEach(function (mesh, ti) {
        mesh.material.opacity = o.alphaTiers[ti] * nightScale;
        mesh.count = counts[ti];
        /* Rev31 (90): idle tiers flag no upload. */
        if (counts[ti]) { mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
      });
      group.visible = alive > 0;
    },
    dispose: function () {
      tiers.forEach(function (mesh) {
        mesh.geometry.dispose(); mesh.material.dispose();
        if (mesh.dispose) mesh.dispose();
      });
      if (tex && !deps.texture) tex.dispose();
      group.removeFromParent();
    }
  };
}
