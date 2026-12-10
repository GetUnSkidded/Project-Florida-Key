/* js/systems/crashSparks.js — metal impact spark bursts.
   Bright orange/white sparks thrown from the contact point
   along the contact normal + tangent spread, gravity arcs,
   one floor bounce, short life. Pooled InstancedMesh quads
   (billboarded, additive) in 3 colour tiers — same portable
   pattern as tyreSmoke/lightGlare (per-instance alpha is not
   portable to the WebGPU node path; tier + instance colour
   gives the fade on both backends). Depth test ON, write OFF.
   No texture: a tiny radial-gradient sprite is generated on
   a canvas at construction (streak look comes from quad
   scale: long axis aligned to screen-projected velocity is
   approximated by roll = velocity heading in view space —
   kept simple: elongated quads, random roll, additive glow
   reads as sparks at game scale).
   Feed: sparks.burst({x,y,z,nx,nz,vt,count,intensity})
         sparks.update(dt, camera)
   Depends on: global THREE (injectable). */

export var CRASH_SPARKS_DEFAULTS = {
  maxParticles: 240,
  lifeMin: 0.25, lifeMax: 0.7,     /* s */
  speedMin: 2.2, speedMax: 7.5,    /* m/s throw, scaled by intensity */
  upBias: 0.55,                    /* upward cone bias */
  gravity: 6.5,                    /* m/s^2 (lighter than real: floaty) */
  drag: 1.1,                       /* 1/s */
  bounce: 0.38,                    /* floor restitution, once */
  sizeMin: 0.028, sizeMax: 0.062,  /* m quad width; length x3.2 */
  /* colour tiers: white-hot -> yellow -> orange, additive */
  tiers: [
    { color: [1.0, 0.96, 0.82], opacity: 0.95 },
    { color: [1.0, 0.72, 0.25], opacity: 0.8 },
    { color: [0.95, 0.38, 0.08], opacity: 0.55 }
  ]
};
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function finite(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }

/* Spark speed for an intensity 0..1. Pure, tested. */
export function sparkSpeed(intensity, rng, opts) {
  var o = opts || CRASH_SPARKS_DEFAULTS;
  var base = o.speedMin + (o.speedMax - o.speedMin) * clamp01(intensity || 0);
  return base * (0.35 + 0.85 * (rng ? rng() : Math.random()));
}

function glowTexture(THREE) {
  if (typeof document === 'undefined') return null;
  var c = document.createElement('canvas'); c.width = c.height = 64;
  var g = c.getContext('2d');
  var grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  var tex = new THREE.CanvasTexture(c);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCrashSparks(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('crashSparks: THREE required');
  var o = {}, k;
  for (k in CRASH_SPARKS_DEFAULTS) o[k] = CRASH_SPARKS_DEFAULTS[k];
  for (k in deps) if (k in o) o[k] = deps[k];
  var rng = deps.random || Math.random;

  var group = new THREE.Group(); group.name = 'crashSparks';
  var tex = deps.texture || glowTexture(THREE);
  var tiers = o.tiers.map(function (tier) {
    var mat = new THREE.MeshBasicMaterial({
      map: tex || undefined, transparent: true,
      opacity: tier.opacity, depthWrite: false, depthTest: true,
      fog: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending });
    var mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1), mat, o.maxParticles);
    mesh.frustumCulled = false; mesh.renderOrder = 12; mesh.count = 0;
    group.add(mesh);
    return mesh;
  });

  var pool = [];
  for (var i = 0; i < o.maxParticles; i++)
    pool.push({ alive: false, age: 0, life: 0.5, x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0, floorY: 0, bounced: false, size: 0.05,
      angle: 0 });
  var cursor = 0, alive = 0;

  /* Throw `count` sparks from a contact point. Direction:
     mostly along the contact normal (away from the obstacle,
     back toward/past the car) + tangent spray + up cone. */
  function burst(ev) {
    if (!ev) return 0;
    var count = Math.max(0, Math.min(o.maxParticles,
      Math.round(finite(ev.count, 0))));
    var nx = finite(ev.nx, 0), nz = finite(ev.nz, 0);
    var nl = Math.hypot(nx, nz);
    if (nl < 0.01) { nx = 0; nz = 1; nl = 1; }
    nx /= nl; nz /= nl;
    var tx = -nz, tz = nx; /* tangent */
    var intensity = clamp01(finite(ev.intensity, 0.5));
    for (var n = 0; n < count; n++) {
      var p = pool[cursor]; cursor = (cursor + 1) % pool.length;
      var sp = sparkSpeed(intensity, rng, o);
      var along = 0.45 + 0.75 * rng();          /* normal share */
      var side = (rng() * 2 - 1) * 0.9;         /* tangent spray */
      p.alive = true; p.age = 0; p.bounced = false;
      p.life = o.lifeMin + (o.lifeMax - o.lifeMin) * rng() *
        (0.6 + 0.6 * intensity);
      p.x = finite(ev.x, 0); p.z = finite(ev.z, 0);
      p.y = finite(ev.y, 0) + 0.25 + rng() * 0.35;
      p.floorY = finite(ev.y, 0) + 0.02;
      p.vx = (nx * along + tx * side) * sp;
      p.vz = (nz * along + tz * side) * sp;
      p.vy = sp * o.upBias * (0.25 + rng() * 0.9);
      p.size = o.sizeMin + (o.sizeMax - o.sizeMin) * rng();
      p.angle = rng() * Math.PI * 2;
    }
    return count;
  }

  var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(),
      qRoll = new THREE.Quaternion(), v = new THREE.Vector3(),
      s = new THREE.Vector3(), col = new THREE.Color(),
      zAxis = new THREE.Vector3(0, 0, 1);

  return {
    group: group,
    burst: burst,
    aliveCount: function () { return alive; },
    update: function (dt, camera) {
      dt = Math.min(Math.max(dt || 0, 0), 0.05);
      var counts = tiers.map(function () { return 0; });
      alive = 0;
      var dragF = Math.exp(-o.drag * dt);
      for (var i = 0; i < pool.length; i++) {
        var p = pool[i];
        if (!p.alive) continue;
        p.age += dt;
        if (p.age >= p.life) { p.alive = false; continue; }
        p.vy -= o.gravity * dt;
        p.vx *= dragF; p.vz *= dragF;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.floorY && p.vy < 0) {
          p.y = p.floorY;
          if (!p.bounced) { p.vy = -p.vy * o.bounce; p.bounced = true; }
          else p.vy = 0;
        }
        alive++;
        if (!camera) continue;
        var age01 = p.age / p.life;
        var tier = age01 < 0.3 ? 0 : age01 < 0.65 ? 1 : 2;
        var shrink = 1 - 0.55 * age01;
        q.copy(camera.quaternion);
        qRoll.setFromAxisAngle(zAxis, p.angle + p.age * 6);
        q.multiply(qRoll);
        v.set(p.x, p.y, p.z);
        s.set(p.size * 2.6 * shrink, p.size * shrink, 1);
        m4.compose(v, q, s);
        var mesh = tiers[tier], idx = counts[tier]++;
        mesh.setMatrixAt(idx, m4);
        var c = o.tiers[tier].color;
        mesh.setColorAt(idx, col.setRGB(c[0], c[1], c[2]));
      }
      tiers.forEach(function (mesh, ti) {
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
