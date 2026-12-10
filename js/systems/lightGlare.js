/* js/systems/lightGlare.js — night street-light glare/flare:
   additive halo quad per lamp lens (1,226) + ground pool per
   lamp, 2 InstancedMesh draws, billboarded, per-instance
   colour fade, depth test ON write OFF, street-factor driven.
   Rev33 (96): ranged uploads fixed to element counts (flares
   vanished). Rev34 (103): halos were giant orange orbs (2.8 m/
   0.62, colour applied twice — material x instance — squaring
   it orange); 13 m tight-core pools left midway alpha 0
   (bright patches, dark gaps). Halos 1.9 m/0.36 tight, colour
   once; pools 21 m/0.10 flat + desaturated (midway fill, peak
   down), fading well behind instead of vanishing beside the
   car. Depends: THREE, streetLightsPool. */

import { createStreetLightsPool } from './streetLightsPool.js';

export var LIGHT_GLARE_DEFAULTS = {
  scale: 1.25, lift: 1.6,        /* config MODEL_SCALE / MODEL_LIFT */
  clusterRadius: 0.6,            /* model m: fragments of one lamp */
  haloDiameter: 1.9,             /* Rev34: was 2.8 m orange orbs */
  haloOpacity: 0.36,              /* peak additive alpha (was 0.62) */
  poolDiameter: 21.0,             /* fills midway; peak down (below) */
  poolOpacity: 0.10,              /* was 0.18 tight-core patch */
  poolDrop: 6.08,                /* world m lens -> deck (measured) */
  color: 0xffc98a,               /* warm sodium/LED, matches lens tint */
  realLightColor: 0xffd9b3,      /* pooled lights: desaturated warm */
  fadeNear: [2.0, 6.0],          /* m: no blob passing under a lamp */
  fadeFar: [160, 380],            /* m: full -> gone (was 220/650) */
  poolFadeFar: [150, 340]         /* pools down-road, not to horizon */
};

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function smooth(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

/* Additive alpha for one lamp: level x distance fade. Pure. */
export function glareAlpha(level, dist, opts) {
  var o = opts || LIGHT_GLARE_DEFAULTS;
  if (!(level > 0.01)) return 0;
  var near = smooth((dist - o.fadeNear[0]) / (o.fadeNear[1] - o.fadeNear[0]));
  var far = 1 - smooth((dist - o.fadeFar[0]) / (o.fadeFar[1] - o.fadeFar[0]));
  return o.haloOpacity * smooth(level) * near * far;
}
export function poolAlpha(level, dist, opts) {
  var o = opts || LIGHT_GLARE_DEFAULTS;
  if (!(level > 0.01)) return 0;
  var far = 1 - smooth((dist - o.poolFadeFar[0]) / (o.poolFadeFar[1] - o.poolFadeFar[0]));
  return o.poolOpacity * smooth(level) * far;
}

/* Behind fades: halo to cos -0.35 cull; pools are ground discs
   visible beside/behind the car, so theirs runs to -0.9. */
export function glareBehindFade(cosView) {
  return smooth((cosView + 0.35) / 0.35); }
export function poolBehindFade(cosView) {
  return smooth((cosView + 0.9) / 0.55); }

/* Falloffs: halo tight (glow, not orb); pool flat enough to
   overlap midway (under/midway 0.13/0.06, was 0.06/0.00). */
export var HALO_FALLOFF = [[0, 1], [0.08, 0.5], [0.22, 0.16],
  [0.45, 0.04], [1, 0]];
export var POOL_FALLOFF = [[0, 1], [0.25, 0.55], [0.55, 0.22],
  [0.85, 0.05], [1, 0]];
export function poolFalloff(r) {
  if (!(r < 1)) return 0;
  for (var i = 1; i < POOL_FALLOFF.length; i++) {
    if (r <= POOL_FALLOFF[i][0]) {
      var a = POOL_FALLOFF[i - 1], b = POOL_FALLOFF[i];
      return a[1] + (b[1] - a[1]) * (r - a[0]) / (b[0] - a[0]);
    }
  }
  return 0;
}

/* Lamp positions (world): lens part only, 0.6 m clustering. */
export function extractLampPositions(parts, opts) {
  var o = {}, k;
  for (k in LIGHT_GLARE_DEFAULTS) o[k] = LIGHT_GLARE_DEFAULTS[k];
  if (opts) for (k in opts) o[k] = opts[k];
  var cents = [];
  for (var pi = 0; pi < (parts || []).length; pi++) {
    var name = String(parts[pi].name || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!/trafficlight/.test(name)) continue;
    var geo = parts[pi].geometry || parts[pi];
    var pos = geo.attributes.position.array;
    var idx = geo.index ? geo.index.array : null;
    var triCount = Math.floor((idx ? idx.length : pos.length / 3) / 3);
    for (var t = 0; t < triCount; t++) {
      var a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1,
          c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      cents.push([
        (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3,
        (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3,
        (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3
      ]);
    }
  }
  /* union-find over a spatial grid */
  var r = o.clusterRadius, parent = cents.map(function (_, i) { return i; });
  function find(x) { return parent[x] === x ? x : (parent[x] = find(parent[x])); }
  var grid = new Map();
  cents.forEach(function (c, i) {
    var gx = Math.floor(c[0] / r), gy = Math.floor(c[1] / r), gz = Math.floor(c[2] / r);
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) {
      var cell = grid.get((gx + dx) + ',' + (gy + dy) + ',' + (gz + dz));
      if (!cell) continue;
      for (var j = 0; j < cell.length; j++) {
        var d = cents[cell[j]];
        var dist = Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]);
        if (dist < r) { var ra = find(i), rb = find(cell[j]); if (ra !== rb) parent[ra] = rb; }
      }
    }
    var key = gx + ',' + gy + ',' + gz;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  });
  var groups = new Map();
  cents.forEach(function (c, i) {
    var root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(c);
  });
  var out = [];
  groups.forEach(function (g) {
    var x = 0, y = 0, z = 0;
    g.forEach(function (c) { x += c[0]; y += c[1]; z += c[2]; });
    out.push({
      x: (x / g.length) * o.scale,
      y: (y / g.length) * o.scale + o.lift,
      z: (z / g.length) * o.scale,
      triangles: g.length
    });
  });
  out.sort(function (p, q) { return p.x - q.x || p.z - q.z; });
  return out;
}

/* Soft radial falloff texture from [r01, alpha] stops. */
function makeGlowTexture(THREE, stops) {
  if (typeof document === 'undefined') return null;
  var cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  var ctx = cv.getContext('2d');
  var grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  (stops || HALO_FALLOFF).forEach(function (st) {
    grad.addColorStop(st[0], 'rgba(255,255,255,' + st[1] + ')');
  });
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  var tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* createLightGlare({parts, THREE?, texture?}) -> {group, count,
   positions, setLevel, update(camera)/frame, getLevel, dispose}. */
export function createLightGlare(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('lightGlare: THREE required');
  var o = {}, k;
  for (k in LIGHT_GLARE_DEFAULTS) o[k] = LIGHT_GLARE_DEFAULTS[k];
  for (k in deps) if (k in o) o[k] = deps[k];

  var positions = extractLampPositions(deps.parts || [], o);
  var count = positions.length;
  var group = new THREE.Group();
  group.name = 'lightGlare';
  if (!count) {
    return { group: group, count: 0, positions: positions,
      setLevel: function () {}, update: function () {},
      getLevel: function () { return 0; }, realLights: [],
      dispose: function () {} };
  }

  var tex = deps.texture || makeGlowTexture(THREE, HALO_FALLOFF);
  var poolTex = deps.texture || makeGlowTexture(THREE, POOL_FALLOFF);
  function glowMaterial(map) {
    return new THREE.MeshBasicMaterial({
      map: map || undefined,
      color: 0xffffff, /* tint once via instance colour (Rev34) */
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
      side: THREE.DoubleSide
    });
  }

  var halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glowMaterial(tex), count);
  halos.name = 'lampHalos';
  halos.frustumCulled = false; halos.renderOrder = 10;

  var pools = new THREE.InstancedMesh(new THREE.CircleGeometry(0.5, 24), glowMaterial(poolTex), count);
  pools.name = 'lampPools';
  pools.frustumCulled = false; pools.renderOrder = 9;
  var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(),
      v = new THREE.Vector3(), s = new THREE.Vector3(),
      flatQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)),
      col = new THREE.Color();
  positions.forEach(function (p, i) {
    v.set(p.x, p.y - o.poolDrop + 0.04, p.z);
    s.set(o.poolDiameter, o.poolDiameter, 1);
    m4.compose(v, flatQ, s);
    pools.setMatrixAt(i, m4);
    halos.setColorAt(i, col.setRGB(0, 0, 0));
    pools.setColorAt(i, col.setRGB(0, 0, 0));
  });
  pools.instanceMatrix.needsUpdate = true;
  group.add(pools);
  group.add(halos);
  /* pooled real lights on nearest lamps */
  var realPool = createStreetLightsPool(
    { THREE: THREE, positions: positions, color: o.realLightColor });
  realPool.slots.forEach(function (s) { group.add(s.light); });
  group.visible = false;

  var level = 0, lastCamPos = null, lastCamQuat = null;
  var base = new THREE.Color(o.color);
  var poolBase = new THREE.Color(o.realLightColor);
  /* Rev31 (90): refresh once/frame, compacted + cached. */
  var lastKey = '';
  function refresh() {
    if (!lastCamPos) return;
    var key = level.toFixed(3) + '|' + lastCamPos.x.toFixed(2) + ',' +
      lastCamPos.y.toFixed(2) + ',' + lastCamPos.z.toFixed(2) + '|' +
      lastCamQuat.x.toFixed(4) + ',' + lastCamQuat.y.toFixed(4) + ',' +
      lastCamQuat.z.toFixed(4) + ',' + lastCamQuat.w.toFixed(4); /* cache */
    if (key === lastKey) return;
    lastKey = key;
    var size = o.haloDiameter * (0.7 + 0.3 * smooth(level));
    var q = lastCamQuat; /* camera forward (-Z) from quaternion */
    var fx = -2 * (q.x * q.z + q.w * q.y), fy = -2 * (q.y * q.z - q.w * q.x),
        fz = 2 * (q.x * q.x + q.y * q.y) - 1;
    var hi = 0, pi = 0;
    for (var i = 0; i < count; i++) {
      var p = positions[i];
      var dx = p.x - lastCamPos.x, dy = p.y - lastCamPos.y, dz = p.z - lastCamPos.z;
      var dist = Math.hypot(dx, dy, dz);
      var cosView = dist > 0 ? (dx * fx + dy * fy + dz * fz) / dist : 1;
      if (cosView < -0.9) continue; /* well behind: alpha 0 */
      var behind = glareBehindFade(cosView);
      if (cosView >= -0.35 && dist < o.fadeFar[1]) {
        v.set(p.x, p.y, p.z); s.set(size, size, 1);
        m4.compose(v, lastCamQuat, s);
        halos.setMatrixAt(hi, m4);
        halos.setColorAt(hi++, col.copy(base)
          .multiplyScalar(glareAlpha(level, dist, o) * behind));
      }
      if (dist < o.poolFadeFar[1]) {
        v.set(p.x, p.y - o.poolDrop + 0.04, p.z);
        s.set(o.poolDiameter, o.poolDiameter, 1);
        m4.compose(v, flatQ, s);
        pools.setMatrixAt(pi, m4);
        pools.setColorAt(pi++, col.copy(poolBase)
          .multiplyScalar(poolAlpha(level, dist, o) *
            poolBehindFade(cosView)));
      }
    }
    halos.count = hi; pools.count = pi;
    /* Upload compacted range only; counts are array ELEMENTS
       (n*itemSize — plain n left 15/16 stale, Rev33). */
    function flag(attr, n) { if (!attr || !n) return;
      if (attr.addUpdateRange) { attr.clearUpdateRanges();
        attr.addUpdateRange(0, n * (attr.itemSize || 1)); }
      attr.needsUpdate = true; }
    flag(halos.instanceMatrix, hi); flag(halos.instanceColor, hi);
    flag(pools.instanceMatrix, pi); flag(pools.instanceColor, pi);
  }

  return {
    group: group,
    count: count,
    positions: positions,
    realLights: realPool.slots,
    setLevel: function (level01) { /* store only; update refreshes */
      level = clamp01(Number(level01) || 0);
      group.visible = level > 0.01;
      if (!group.visible) { realPool.setOff(); lastKey = ''; }
      return level;
    },
    getLevel: function () { return level; },
    update: function (camera) {
      if (!camera || level <= 0.01) return;
      lastCamPos = camera.position;
      lastCamQuat = camera.quaternion;
      refresh();
      realPool.update(lastCamPos, level); /* fades even if static */
    },
    dispose: function () {
      realPool.dispose();
      [halos, pools].forEach(function (mesh) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        if (mesh.dispose) mesh.dispose();
      });
      if (!deps.texture) { if (tex) tex.dispose(); if (poolTex) poolTex.dispose(); }
      group.removeFromParent();
    }
  };
}
