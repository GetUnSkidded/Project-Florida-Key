/* js/systems/skidMarks.js — rubber tyre trails (skid marks).
   Dark tread-textured ribbon segments laid at the contact
   patches while a tyre is slipping: drift/handbrake trails,
   burnout patches, hard-launch marks. Segments follow the
   actual ground height at each wheel (suspension info.wheelY
   via tyreSlip.wheelWorldPositions), so trails climb ramps
   and crests with the deck. Fade out over ~30 s.

   Rendering: pooled InstancedMesh quads in 5 alpha tiers
   (per-instance/vertex alpha is not portable to the WebGPU
   node path; tier-by-current-alpha with plain
   MeshBasicMaterial works identically on both backends —
   same reasoning as lightGlare.js/tyreSmoke.js). Tread
   texture assets/textures/tyre/skid.png (procedural/original,
   CC0 by construction). Lifted 2 cm + polygonOffset against
   z-fighting with asphalt/markings, depth write OFF,
   renderOrder under glare pools/smoke. Hard cap: ring buffer
   recycles the oldest segments.

   Feed per frame:
     marks.update(dt, { slip, wheels, heading, time? })
   slip/wheels as in tyreSmoke.js (tyreSlip.js outputs).
   Depends on: global THREE (injectable), tyreSlip.js output. */

export var SKID_MARK_DEFAULTS = {
  maxSegments: 1800,
  textureUrl: 'assets/textures/tyre/skid.png',
  width: 0.19,               /* m, ~tyre contact width (wheelW .18) */
  segmentStep: 0.4,          /* m of travel between segment points */
  overlap: 1.06,             /* segment length multiplier, no gaps */
  lift: 0.02,                /* m above deck */
  life: 30,                  /* s fade-out */
  intensityStart: 0.18,      /* below this, no rubber laid */
  peakAlpha: 0.52,
  alphaTiers: [0.05, 0.12, 0.22, 0.36, 0.52],
  burnoutPatchInterval: 0.3  /* s between stationary patch stamps */
};

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
export function shouldMark(intensity, opts) {
  var o = opts || SKID_MARK_DEFAULTS;
  return intensity >= o.intensityStart;
}
export function skidAlpha(age01, peak) {
  if (age01 >= 1) return 0;
  return peak * Math.pow(1 - Math.max(0, age01), 1.3);
}

export function createSkidMarks(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('skidMarks: THREE required');
  var o = {}, k;
  for (k in SKID_MARK_DEFAULTS) o[k] = SKID_MARK_DEFAULTS[k];
  for (k in deps) if (k in o) o[k] = deps[k];

  var group = new THREE.Group(); group.name = 'skidMarks';
  var tex = deps.texture || null;
  var tiers = o.alphaTiers.map(function (alpha) {
    var mat = new THREE.MeshBasicMaterial({
      map: tex || undefined, transparent: true, opacity: alpha,
      depthWrite: false, depthTest: true, fog: true,
      polygonOffset: true, polygonOffsetFactor: -2,
      polygonOffsetUnits: -2, side: THREE.DoubleSide });
    var mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, o.maxSegments);
    mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.count = 0;
    group.add(mesh);
    return mesh;
  });
  if (!tex && THREE.TextureLoader) {
    new THREE.TextureLoader().load(o.textureUrl, function (loaded) {
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.anisotropy = 8;
      tiers.forEach(function (m) { m.material.map = loaded; m.material.needsUpdate = true; });
      tex = loaded;
    });
  }

  var pool = [];
  for (var i = 0; i < o.maxSegments; i++)
    pool.push({ alive: false, born: 0, peak: 0, elements: null });
  var cursor = 0, time = 0, alive = 0;
  var last = [null, null, null, null];   /* per-wheel last point */
  var lastStamp = [-9, -9, -9, -9];

  var m4 = new THREE.Matrix4();
  /* Basis-built segment matrix: local X = width across travel,
     Y = along travel (3D, so pitch follows the deck), Z = up.
     Exact on ramps; camber across 19 cm is negligible. */
  function segmentMatrix(a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    var len = Math.hypot(dx, dy, dz) || 0.001;
    var yx = dx / len, yy = dy / len, yz = dz / len;
    var xx = yz, xz = -yx;                       /* cross(dir, up) xz */
    var xl = Math.hypot(xx, xz) || 1; xx /= xl; xz /= xl;
    var zx = -xz * yy, zy = xz * yx - xx * yz, zz = xx * yy;
    var w = o.width, l = len * o.overlap;
    m4.makeBasis(
      new THREE.Vector3(xx * w, 0, xz * w),
      new THREE.Vector3(yx * l, yy * l, yz * l),
      new THREE.Vector3(zx, zy, zz));
    m4.setPosition((a.x + b.x) / 2, (a.y + b.y) / 2 + o.lift, (a.z + b.z) / 2);
    return m4.elements.slice();
  }
  function emit(a, b, intensity) {
    var seg = pool[cursor]; cursor = (cursor + 1) % pool.length;
    seg.alive = true; seg.born = time;
    seg.peak = o.peakAlpha * (0.35 + 0.65 * clamp01(intensity));
    seg.elements = segmentMatrix(a, b);
  }

  return {
    group: group,
    aliveCount: function () { return alive; },
    clear: function () {
      pool.forEach(function (s) { s.alive = false; });
      last = [null, null, null, null];
    },
    update: function (dt, sample) {
      dt = Math.min(Math.max(dt || 0, 0), 0.05);
      time += dt;
      sample = sample || {};
      var slip = sample.slip, wheels = sample.wheels || [];
      if (slip) {
        var fx = Math.sin(sample.heading || 0), fz = Math.cos(sample.heading || 0);
        for (var wi = 0; wi < 4; wi++) {
          var w = slip.wheels[wi], pos = wheels[wi];
          var marking = w && pos && pos.contact !== false && slip.grounded
            && shouldMark(w.intensity, o);
          if (!marking) { last[wi] = null; continue; }
          if (!last[wi]) { last[wi] = { x: pos.x, y: pos.y, z: pos.z }; continue; }
          var dist = Math.hypot(pos.x - last[wi].x, pos.z - last[wi].z);
          if (dist >= o.segmentStep) {
            emit(last[wi], pos, w.intensity);
            last[wi] = { x: pos.x, y: pos.y, z: pos.z };
            lastStamp[wi] = time;
          } else if (slip.burnout > 0.3 && !w.front
              && time - lastStamp[wi] >= o.burnoutPatchInterval) {
            /* stationary burnout: stamp a patch under the tyre,
               overlapping stamps darken like real rubber laydown */
            emit({ x: pos.x - fx * 0.28, y: pos.y, z: pos.z - fz * 0.28 },
                 { x: pos.x + fx * 0.28, y: pos.y, z: pos.z + fz * 0.28 },
                 w.intensity);
            lastStamp[wi] = time;
          }
        }
      }
      var counts = tiers.map(function () { return 0; });
      alive = 0;
      for (var i = 0; i < pool.length; i++) {
        var seg = pool[i];
        if (!seg.alive) continue;
        var age01 = (time - seg.born) / o.life;
        if (age01 >= 1) { seg.alive = false; continue; }
        alive++;
        var alpha = skidAlpha(age01, seg.peak);
        var tier = 0, best = 1e9;
        for (var ti = 0; ti < o.alphaTiers.length; ti++) {
          var d = Math.abs(o.alphaTiers[ti] - alpha);
          if (d < best) { best = d; tier = ti; }
        }
        var mesh = tiers[tier], idx = counts[tier]++;
        m4.fromArray(seg.elements);
        mesh.setMatrixAt(idx, m4);
      }
      tiers.forEach(function (mesh, ti) {
        mesh.count = counts[ti];
        /* Rev31 (90): idle tiers flag no upload (was 5 full
           1,800-instance buffers flagged every frame). */
        if (counts[ti]) mesh.instanceMatrix.needsUpdate = true;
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
