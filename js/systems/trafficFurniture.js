/* js/systems/trafficFurniture.js — traffic furniture (Rev 22,
   glare 64, turn 65, resync 73, grounding 75, left-first 80, cone 85,
   pole-relocation 92): kit, STOP signs, lenses + glare, poles. */
import { TRAFFIC_GEOMETRY } from '../data/trafficData.js';
import { SIGNAL_GROUNDING } from '../data/signalGrounding.js';
import { loadGLBFile } from './modelLoader.js';
import { headMovement, isArrowHead, displayPhaseForHead, arrowTexture,
  ARROW_LENS_ORDER, arrowLensIndex } from './turnDisplay.js';
export var KIT_HEADS = {
  mastLong: [[-10.65, 6.86, 0.40], [-6.58, 6.71, 0.41], [0.01, 3.80, 0.30]],
  mastShort: [[-6.39, 6.43, 0.37], [0.0, 3.80, 0.25]],
  poleMount: [[0.01, 3.96, 0.12]]
};
export var LENS_DY = [0.31, 0, -0.31];     /* red top, yellow mid, green bottom */
/* Glare (64; Rev30/85 cone): 1.5/0.30 day, 1.55/0.52 night;
   cone full <=20deg, zero >=50 (was 38/75). */export var SIGNAL_GLARE = { daySize: 1.5, nightSize: 1.55,
  dayAlpha: 0.30, nightAlpha: 0.52, coneFullCos: 0.940, coneZeroCos: 0.643,
  farStart: 180, farEnd: 430, nearStart: 2, nearEnd: 6, frontOffset: 0.35 };
/* Glare anchor at the LIT lens height, in front of housing. */
export function glareAnchor(h, phase, scale) {
  var S = scale === undefined ? TRAFFIC_GEOMETRY.kitScale : scale;
  return { x: h.x + h.fx * SIGNAL_GLARE.frontOffset,
    y: h.y + LENS_DY[arrowLensIndex(phase)] * S,
    z: h.z + h.fz * SIGNAL_GLARE.frontOffset };
}
export function signalGlare(o) {
  var G = SIGNAL_GLARE;
  var night = Math.min(1, Math.max(0, o.night || 0));
  var t = Math.min(1, Math.max(0, (o.facing - G.coneZeroCos) /
    (G.coneFullCos - G.coneZeroCos)));
  var dirFade = t * t * (3 - 2 * t);   /* smoothstep cone */
  var farFade = 1 - Math.min(1, Math.max(0,
    (o.dist - G.farStart) / (G.farEnd - G.farStart)));
  var nearFade = Math.min(1, Math.max(0,
    (o.dist - G.nearStart) / (G.nearEnd - G.nearStart)));
  return {
    size: G.daySize + (G.nightSize - G.daySize) * night,
    alpha: (G.dayAlpha + (G.nightAlpha - G.dayAlpha) * night) *
      dirFade * farFade * nearFade
  };
}
export var LENS_COLORS = {
  red: [1.0, 0.08, 0.05], yellow: [1.0, 0.62, 0.05],
  green: [0.10, 1.0, 0.35], off: [0.05, 0.05, 0.055]
};
function glowTexture(THREE) {
  if (typeof document === 'undefined') return null;
  var cv = document.createElement('canvas'); cv.width = cv.height = 128;
  var ctx = cv.getContext('2d');
  var g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  var tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
function stopTexture(THREE) {
  if (typeof document === 'undefined') return null;
  var cv = document.createElement('canvas'); cv.width = cv.height = 256;
  var ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.beginPath();
  for (var i = 0; i < 8; i++) {
    var a = Math.PI / 8 + i * Math.PI / 4;
    var x = 128 + 122 * Math.cos(a), y = 128 + 122 * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fillStyle = '#b01e24'; ctx.fill();
  ctx.lineWidth = 9; ctx.strokeStyle = '#f4f4f4'; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 62px Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('STOP', 128, 132);
  var tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
}
/* createTrafficFurniture({signals, deckAt, THREE?, kitUrl?}) */
export async function createTrafficFurniture(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('trafficFurniture: THREE required');
  var signals = deps.signals;
  var deckAt = deps.deckAt || function () { return null; };
  var G = TRAFFIC_GEOMETRY, S = G.kitScale;
  var group = new THREE.Group(); group.name = 'trafficFurniture';
  var colliders = [], heads = [], stopSigns = [], plinths = [];
  var assemblies = { mastLong: [], mastShort: [], poleMount: [] };
  /* Grounded footing (75): exact surface, 0.05 m embed. */
  function grounded(inter, app, kind, x, z) {
    var row = SIGNAL_GROUNDING[inter.id + ':' + app.index + ':' + kind];
    if (!row) {
      var y = deckAt(x, z);
      return { x: x, z: z, armScale: 1, y: (y === null || !isFinite(y)) ? inter.y : y };
    }
    var g = { x: x + row[0], z: z + row[1], y: row[2],
      armScale: row[4] || 1 }; /* 92: longer arm, pole off lanes */
    if (row[3] === 3) plinths.push(g);   /* grass verge footing */
    return g;
  }
  signals.registry().forEach(function (inter) {
    inter.approaches.forEach(function (app) {
      if (inter.control === 'signal') {
        var isStem = inter.approaches.length === 3 && app.group === 1;
        var kind = isStem ? 'mastShort' : 'mastLong';
        var p = grounded(inter, app, kind, inter.x - app.ux * G.poleFarDist + app.rx * G.poleSideDist,
          inter.z - app.uz * G.poleFarDist + app.rz * G.poleSideDist);
        assemblies[kind].push({ x: p.x, z: p.z, y: p.y, armScale: p.armScale, rotY: Math.atan2(app.ux, app.uz), inter: inter, app: app });
        colliders.push({ kind: 'circle', x: p.x, z: p.z, r: 0.24, y0: p.y - 0.5, y1: p.y + 4, tag: 'pole' });
        if (inter.approaches.length >= 4) {
          var q = grounded(inter, app, 'poleMount', inter.x - app.ux * G.poleFarDist - app.rx * G.poleSideDist,
            inter.z - app.uz * G.poleFarDist - app.rz * G.poleSideDist);
          assemblies.poleMount.push({ x: q.x, z: q.z, y: q.y, rotY: Math.atan2(app.ux, app.uz), inter: inter, app: app });
          colliders.push({ kind: 'circle', x: q.x, z: q.z, r: 0.16, y0: q.y - 0.5, y1: q.y + 4, tag: 'pole' });
        }
      }
      if (app.stopSign) {
        var s = grounded(inter, app, 'stop', inter.x + app.ux * G.stopSignDist + app.rx * G.stopSignSide,
          inter.z + app.uz * G.stopSignDist + app.rz * G.stopSignSide);
        stopSigns.push({ x: s.x, z: s.z, y: s.y, rotY: Math.atan2(app.ux, app.uz) });
        colliders.push({ kind: 'circle', x: s.x, z: s.z, r: 0.09, y0: s.y - 0.5, y1: s.y + 3, tag: 'pole' });
      }
    });
  });
  var kitParts = {};
  try { (await loadGLBFile(deps.kitUrl || 'assets/traffic/signal-kit.glb'))
    .forEach(function (p) { kitParts[p.name] = p; });
  } catch (e) { console.warn('trafficFurniture: kit load failed, lenses/signs only', e); }
  var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(),
      v = new THREE.Vector3(), sc = new THREE.Vector3(),
      eul = new THREE.Euler(), col = new THREE.Color();
  Object.keys(assemblies).forEach(function (kind) {
    var list = assemblies[kind];
    list.forEach(function (a) {
      KIT_HEADS[kind].forEach(function (h, hi2) {
        var cos = Math.cos(a.rotY), sin = Math.sin(a.rotY);
        heads.push({ x: a.x + (h[0] * (a.armScale || 1) * cos + h[2] * sin) * S,
          y: a.y + h[1] * S,
          z: a.z + (-h[0] * (a.armScale || 1) * sin + h[2] * cos) * S, fx: a.app.ux, fz: a.app.uz,
          rotY: a.rotY, kind: kind, movement: headMovement(kind, hi2),
          inter: a.inter, app: a.app, phase: null, arrow: isArrowHead(kind, hi2) });
      });
    });
    ['Steel', 'Housing'].forEach(function (suffix) {
      var part = kitParts[kind + suffix];
      if (!part || !list.length) return;
      var mat = new THREE.MeshStandardMaterial({ map: part.texture || undefined,
        color: part.texture ? 0xffffff : 0x8a8f94,
        metalness: suffix === 'Steel' ? 0.55 : 0.15, roughness: suffix === 'Steel' ? 0.45 : 0.65 });
      var inst = new THREE.InstancedMesh(part.geometry, mat, list.length);
      inst.name = 'traffic-' + kind + suffix;
      inst.castShadow = true; inst.frustumCulled = false;
      list.forEach(function (a, i) {
        q.setFromEuler(eul.set(0, a.rotY, 0));
        m4.compose(v.set(a.x, a.y, a.z), q, sc.set(S * (a.armScale || 1), S, S));
        inst.setMatrixAt(i, m4);
      });
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    });
  });
  var lensInst = new THREE.InstancedMesh(
    new THREE.CircleGeometry(0.13, 20),
    new THREE.MeshBasicMaterial({ toneMapped: false }), heads.length * 3);
  lensInst.name = 'traffic-lenses'; lensInst.frustumCulled = false;
  heads.forEach(function (h, hi) {
    for (var li = 0; li < 3; li++) {
      q.setFromEuler(eul.set(0, h.rotY, 0));
      m4.compose(v.set(h.x, h.y + LENS_DY[li] * S, h.z), q, sc.set(1, 1, 1));
      lensInst.setMatrixAt(hi * 3 + li, m4);
      lensInst.setColorAt(hi * 3 + li, col.setRGB(0.05, 0.05, 0.05));
    }
  });
  lensInst.instanceMatrix.needsUpdate = true;
  group.add(lensInst);
  var glareInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: glowTexture(THREE) || undefined,
      transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: true, fog: false,
      side: THREE.DoubleSide, toneMapped: false }), heads.length);
  glareInst.name = 'traffic-glare'; glareInst.frustumCulled = false; glareInst.renderOrder = 10;
  heads.forEach(function (h, i) { glareInst.setColorAt(i, col.setRGB(0, 0, 0)); });
  group.add(glareInst);
  /* turn-arrow lenses: 3 stacked per primary arrow head */
  var turnHeads = heads.filter(function (h) { return h.arrow; });
  var turnClassHeads = heads.filter(function (h) { return h.movement === 'turn'; });
  var arrowInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.30, 0.30),
    new THREE.MeshBasicMaterial({ map: arrowTexture(THREE) || undefined,
      transparent: true, alphaTest: 0.35, toneMapped: false }),
    Math.max(1, turnHeads.length * 3));
  arrowInst.name = 'traffic-turn-arrows'; arrowInst.frustumCulled = false;
  turnHeads.forEach(function (h, i) {
    h.arrowIndex = i * 3;
    q.setFromEuler(eul.set(0, h.rotY, 0));
    for (var li = 0; li < 3; li++) {
      m4.compose(v.set(h.x + h.fx * 0.02, h.y + LENS_DY[li] * S,
        h.z + h.fz * 0.02), q, sc.set(1, 1, 1));
      arrowInst.setMatrixAt(i * 3 + li, m4);
      var dc = LENS_COLORS[ARROW_LENS_ORDER[li]];
      arrowInst.setColorAt(i * 3 + li,
        col.setRGB(dc[0] * 0.12, dc[1] * 0.12, dc[2] * 0.12));
    }
  });
  arrowInst.instanceMatrix.needsUpdate = true;
  group.add(arrowInst);
  if (stopSigns.length) {
    var poleInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8),
      new THREE.MeshStandardMaterial({ color: 0x9aa0a4, metalness: 0.6, roughness: 0.4 }),
      stopSigns.length);
    poleInst.castShadow = true; poleInst.frustumCulled = false;
    var signInst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.78, 0.78),
      new THREE.MeshStandardMaterial({ map: stopTexture(THREE) || undefined,
        color: 0xffffff, transparent: true, alphaTest: 0.4,
        side: THREE.DoubleSide, roughness: 0.5 }),
      stopSigns.length);
    signInst.castShadow = true; signInst.frustumCulled = false;
    stopSigns.forEach(function (s, i) {
      q.setFromEuler(eul.set(0, s.rotY, 0));
      m4.compose(v.set(s.x, s.y + 1.3, s.z), q, sc.set(1, 1, 1));
      poleInst.setMatrixAt(i, m4);
      m4.compose(v.set(s.x, s.y + 2.15, s.z), q, sc.set(1, 1, 1));
      signInst.setMatrixAt(i, m4);
    });
    poleInst.instanceMatrix.needsUpdate = signInst.instanceMatrix.needsUpdate = true;
    group.add(poleInst); group.add(signInst);
  }
  if (plinths.length) {  /* concrete footings, grass-verge poles */
    var plinthInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.95, 0.22, 0.95),
      new THREE.MeshStandardMaterial({ color: 0xa9aeb1, roughness: 0.95 }), plinths.length);
    plinthInst.name = 'traffic-plinths'; plinthInst.receiveShadow = true;
    plinthInst.frustumCulled = false;
    plinths.forEach(function (g, i) {
      m4.compose(v.set(g.x, g.y + 0.02, g.z), q.identity(), sc.set(1, 1, 1));
      plinthInst.setMatrixAt(i, m4); });
    plinthInst.instanceMatrix.needsUpdate = true; group.add(plinthInst);
  }
  function refreshLenses() {
    var dirty = false;
    heads.forEach(function (h, hi) {
      var st = signals.getState(h.inter.id, h.app.index);
      var phase = displayPhaseForHead(h.movement, st);
      if (phase === h.phase) return;
      h.phase = phase; dirty = true;
      var lit = phase === 'red' ? 0 : phase === 'yellow' ? 1 : 2;
      for (var li = 0; li < 3; li++) {  /* arrow head round dark; others lit */
        var on = !h.arrow && li === lit;
        var c = on ? LENS_COLORS[phase] : LENS_COLORS.off;
        var boost = on ? 1.6 : 1;   /* HDR-ish pop, toneMapped off */
        lensInst.setColorAt(hi * 3 + li,
          col.setRGB(c[0] * boost, c[1] * boost, c[2] * boost));
      }
      if (h.arrow && h.arrowIndex !== undefined) {
        for (var ai = 0; ai < 3; ai++) {
          var ac = LENS_COLORS[ARROW_LENS_ORDER[ai]];
          var ab = ai === lit ? 1.6 : 0.12;  /* lit / dim section */
          arrowInst.setColorAt(h.arrowIndex + ai,
            col.setRGB(ac[0] * ab, ac[1] * ab, ac[2] * ab));
        }
      }
    });
    if (dirty && lensInst.instanceColor) lensInst.instanceColor.needsUpdate = true;
    if (dirty && arrowInst.instanceColor) arrowInst.instanceColor.needsUpdate = true; /* 73+75 merge */
  }
  refreshLenses();
  return {
    group: group, colliders: colliders, heads: heads,
    counts: { mastLong: assemblies.mastLong.length, mastShort: assemblies.mastShort.length,
      poleMount: assemblies.poleMount.length, heads: heads.length,
      turnHeads: turnHeads.length, turnClassHeads: turnClassHeads.length, arrowLenses: turnHeads.length * 3,
      stopSigns: stopSigns.length, colliders: colliders.length, plinths: plinths.length },
    update: function (dt, camera, streetLevel) {
      signals.update(dt);
      refreshLenses();
      if (!camera) return;
      var night = Math.min(1, Math.max(0, streetLevel || 0));
      /* Rev31 (90): compact alpha-0 heads (far/side-on) out of the
         per-frame writes+draw; count = visible glare only. */
      var gi = 0;
      heads.forEach(function (h) {
        var dx = camera.position.x - h.x, dz = camera.position.z - h.z;
        var dist = Math.hypot(dx, dz, camera.position.y - h.y);
        if (dist >= SIGNAL_GLARE.farEnd) return;
        var facing = dist > 0.01 ? (dx * h.fx + dz * h.fz) / Math.hypot(dx, dz) : 0;
        var g = signalGlare({ night: night, facing: facing, dist: dist });
        if (g.alpha <= 0.002) return;
        var c = LENS_COLORS[h.phase || 'red'] || LENS_COLORS.red;
        var ga = glareAnchor(h, h.phase || 'red', S);
        m4.compose(v.set(ga.x, ga.y, ga.z), camera.quaternion, sc.set(g.size, g.size, 1));
        glareInst.setMatrixAt(gi, m4);
        glareInst.setColorAt(gi++, col.setRGB(c[0] * g.alpha, c[1] * g.alpha, c[2] * g.alpha));
      });
      glareInst.count = gi;
      if (gi) { glareInst.instanceMatrix.needsUpdate = true;
        if (glareInst.instanceColor) glareInst.instanceColor.needsUpdate = true; }
    },
    dispose: function () { group.removeFromParent(); }
  };
}
