/* js/systems/laneMarkings.js — painted lane markings as FLAT
   TEXTURED PLANES (Rev 23; crosswalks + link paint Rev 31).
   Every decal corner is sampled on the EXACT raycast ground
   index (deps.ground); placed only if all corners hit road;
   approach centreline re-measured per stub so paint follows
   curved approaches. One canvas atlas (arrows/solid/crosswalk
   ladder), one merged mesh = one draw call, planes 2 cm over
   deck, polygon-offset, never in ground index/colliders.
   Rev 31 crosswalks: ONE invisible plane per approach leg
   (signal + stop) with ladder-stripe texture — bars parallel
   to traffic flow (long axis along d, perpendicular to ped
   crossing direction), band 2.4 m deep centred 14.8 m out,
   clear of the 17.5 m stop bar — replacing the model's baked
   Crossing slabs (260 solid 2.5x7.5 m quads, pair per leg,
   the wide solid bands reported; hidden in partMaterials).
   Lane paint also continues along all 65 traffic-path link
   centrelines beyond the 42 m approach stubs (double-yellow,
   lane dashes at +-4.35, edge lines), skipping 44 m around
   junction centres so nothing double-paints.
   Fallback without deps.ground: deckAt grid heights.
   Depends on: trafficSignals registry, trafficData,
   trafficPathData, THREE. */

import { TRAFFIC_GEOMETRY, TRAFFIC_INTERSECTIONS }
  from '../data/trafficData.js';
import { TRAFFIC_PATH_LINKS } from '../data/trafficPathData.js';

/* atlas tiles (u ranges): straight, left, right, solid, xwalk */
var TILES = { straight: 0, left: 1, right: 2, solid: 3, xwalk: 4 };
var NTILES = 5;
var PAINT_Y = 0.02;
/* crosswalk band: depth along travel, centre distance, span */
var XWALK = { depth: 2.4, dist: 14.8, span: 16.4, spanNarrow: 13 };

function makeAtlas(THREE) {
  if (typeof document === 'undefined' || !THREE.CanvasTexture) return null;
  var cv = document.createElement('canvas'); cv.width = 1280; cv.height = 256;
  var g = cv.getContext('2d');
  g.clearRect(0, 0, 1280, 256);
  g.fillStyle = '#f2f2ee';
  function arrow(tile, kind) {
    var x0 = tile * 256;
    /* texture v: canvas top = far end (+d, away from junction);
       arrow head points DOWN-canvas = toward junction (-d) */
    g.fillRect(x0 + 108, 20, 40, 150);                    /* shaft */
    if (kind === 'straight') {
      g.beginPath(); g.moveTo(x0 + 128, 242);
      g.lineTo(x0 + 58, 150); g.lineTo(x0 + 198, 150); g.closePath(); g.fill();
    } else {
      var dir = kind === 'left' ? -1 : 1;
      g.fillRect(dir < 0 ? x0 + 40 : x0 + 128, 150, 88, 40);  /* bend */
      g.beginPath();
      g.moveTo(x0 + 128 + dir * 112, 170);
      g.lineTo(x0 + 128 + dir * 40, 108);
      g.lineTo(x0 + 128 + dir * 40, 232);
      g.closePath(); g.fill();
    }
  }
  arrow(0, 'straight'); arrow(1, 'left'); arrow(2, 'right');
  g.fillRect(768, 0, 256, 256);                          /* solid */
  /* crosswalk ladder: bars run along v (traffic flow / d axis),
     16 bars across the tile: at 16.4 m span each bar is ~0.51 m
     wide with a ~0.51 m gap; plane alphaTest discards the gaps,
     so the plane itself is invisible between stripes. */
  for (var b = 0; b < 16; b++) g.fillRect(1024 + b * 16 + 4, 0, 8, 256);
  var tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 8;
  if (THREE.SRGBColorSpace !== undefined) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createLaneMarkings(deps) {
  deps = deps || {};
  var THREE = deps.THREE || globalThis.THREE;
  if (!THREE) throw new Error('laneMarkings: THREE required');
  var signals = deps.signals;
  var deckAt = deps.deckAt || function () { return null; };
  var ray = deps.ground && deps.ground.index
    ? deps.ground.index.raycastDown : null;
  var G = TRAFFIC_GEOMETRY;
  var pos = [], uv = [], col = [];
  var counts = { stopBars: 0, arrows: 0, crosswalks: 0, linkDecals: 0,
    linkMetres: 0, decals: 0, skipped: 0, exact: !!ray };
  var hit = {};

  /* exact deck height + on-road test; refY keeps bridge decks
     from snapping to the road below (and vice versa) */
  function deckY(x, z, refY) {
    if (ray) {
      ray(x, z, refY, hit);
      if (!hit.hit || hit.tag === 'pavement') return null;
      return hit.y;
    }
    var y = deckAt(x, z);
    return (y === null || y === undefined || !isFinite(y)) ? null : y;
  }

  signals.registry().forEach(function (inter) {
    inter.approaches.forEach(function (app) {
      var refY = inter.y + 2.5;
      function pt(d, s) {
        return { x: inter.x + app.ux * d + app.rx * s,
                 z: inter.z + app.uz * d + app.rz * s };
      }
      /* re-measure the road centreline: scan across at each d,
         take the contiguous on-road run nearest s=0. Returns
         {c: centre offset, hw: half width} or null. */
      var centre = {};
      function centreAt(d) {
        var key = Math.round(d * 2);
        if (centre[key] !== undefined) return centre[key];
        var lo = null, hi = null, best = null;
        for (var s = -13; s <= 13.01; s += 0.5) {
          var p = pt(d, s), on = deckY(p.x, p.z, refY) !== null;
          if (on && lo === null) lo = s;
          if ((!on || s >= 13) && lo !== null) {
            hi = on ? s : s - 0.5;
            if (!best || Math.abs((lo + hi) / 2) < Math.abs((best[0] + best[1]) / 2))
              best = [lo, hi];
            lo = null;
          }
        }
        var out = null;
        if (best && best[1] - best[0] >= 7) {
          var c = Math.max(-3.5, Math.min(3.5, (best[0] + best[1]) / 2));
          out = { c: c, hw: (best[1] - best[0]) / 2 };
        }
        centre[key] = out;
        return out;
      }
      /* one flat textured plane: centre (d,s) in corrected frame,
         len along d, wid across s. All 4 corners must hit road. */
      function decal(d, s, len, wid, tile, tint, kind) {
        var c1 = centreAt(d - len / 2), c2 = centreAt(d + len / 2);
        if (!c1 || !c2) { counts.skipped++; return false; }
        var corners = [
          [d - len / 2, s - wid / 2 + c1.c], [d - len / 2, s + wid / 2 + c1.c],
          [d + len / 2, s + wid / 2 + c2.c], [d + len / 2, s - wid / 2 + c2.c]];
        var P = [], Y = [];
        for (var i = 0; i < 4; i++) {
          var p = pt(corners[i][0], corners[i][1]);
          var y = deckY(p.x, p.z, refY);
          if (y === null) { counts.skipped++; return false; }
          P.push(p); Y.push(y + PAINT_Y);
        }
        var spread = Math.max.apply(null, Y) - Math.min.apply(null, Y);
        if (spread > 0.6) { counts.skipped++; return false; }
        var u0 = TILES[tile] / NTILES, u1 = u0 + 1 / NTILES;
        /* v: 0 at far end (+d) .. 1 at junction end; canvas top
           (v=1 in WebGL flipY) is the shaft tail. See makeAtlas. */
        var order = [0, 1, 2, 0, 2, 3];
        var UV = [[u0, 0], [u1, 0], [u1, 1], [u0, 1]];
        for (var k = 0; k < 6; k++) {
          var m = order[k];
          pos.push(P[m].x, Y[m], P[m].z);
          uv.push(UV[m][0], UV[m][1]);
          col.push(tint[0], tint[1], tint[2]);
        }
        counts.decals++;
        if (kind === 'arrow') counts.arrows++;
        if (kind === 'stopBar') counts.stopBars++;
        if (kind === 'crosswalk') counts.crosswalks++;
        return true;
      }
      var WHITE = [1, 1, 1], YELLOW = [1, 0.78, 0.16];
      var controlled = inter.control === 'signal' || app.stopSign;
      /* striped crosswalk, every leg; narrow-span fallback */
      if (!decal(XWALK.dist, 0, XWALK.depth, XWALK.span,
                 'xwalk', [0.94, 0.94, 0.92], 'crosswalk'))
        if (!decal(XWALK.dist, 0, XWALK.depth, XWALK.spanNarrow,
                   'xwalk', [0.94, 0.94, 0.92], 'crosswalk'))
          decal(XWALK.dist, 0, XWALK.depth, 10.5,
                'xwalk', [0.94, 0.94, 0.92], 'crosswalk');
      if (controlled &&
          !decal(G.stopLineDist, G.laneWidth, 0.5, G.laneWidth * 2,
                 'solid', WHITE, 'stopBar'))
        decal(G.stopLineDist, G.laneWidth * 0.85, 0.5, G.laneWidth * 1.7,
              'solid', WHITE, 'stopBar');
      if (inter.control === 'signal') {
        decal(25, G.laneWidth * 0.5, 5, 1.7, 'left', WHITE, 'arrow');
        decal(25, G.laneWidth * 1.5, 5, 1.7, 'right', WHITE, 'arrow');
        decal(34, G.laneWidth * 0.5, 5, 1.7, 'straight', WHITE, 'arrow');
        decal(34, G.laneWidth * 1.5, 5, 1.7, 'straight', WHITE, 'arrow');
      } else if (app.stopSign) {
        decal(25, G.laneWidth, 5, 1.7, 'straight', WHITE, 'arrow');
      }
      /* lines as 4 m flat strips following the corrected centre;
         edge lines only where the measured road is wide enough */
      for (var d = 18; d < 42; d += 4) {
        var cm = centreAt(d + 2);
        if (!cm) { counts.skipped++; continue; }
        decal(d + 2, -0.24, 4.05, 0.18, 'solid', YELLOW);
        decal(d + 2, 0.24, 4.05, 0.18, 'solid', YELLOW);
        if (cm.hw > 8.2) {
          decal(d + 2, -Math.min(G.roadHalfWidth - 0.35, cm.hw - 0.4),
                4.05, 0.18, 'solid', WHITE);
          decal(d + 2, Math.min(G.roadHalfWidth - 0.35, cm.hw - 0.4),
                4.05, 0.18, 'solid', WHITE);
        }
      }
      for (var dd = 20; dd < 42; dd += 7.5) {
        decal(dd, G.laneWidth, 3, 0.18, 'solid', WHITE);
        decal(dd, -G.laneWidth, 3, 0.18, 'solid', WHITE);
      }
    });
  });

  /* extended lane paint along link centrelines (see header) */
  var junctions = TRAFFIC_INTERSECTIONS.map(function (r) {
    return { x: r[0], z: r[1], y: r[2] }; });
  function nearJunction(x, z) {
    for (var i = 0; i < junctions.length; i++) {
      var dx = x - junctions[i].x, dz = z - junctions[i].z;
      if (dx * dx + dz * dz < 44 * 44) return true;
    }
    return false;
  }
  /* world-space flat quad; corners must hit road */
  function linkDecal(cx, cz, dx, dz, s, len, wid, tint, refY) {
    var rx = dz, rz = -dx, P = [], Y = [];
    var cs = [[-len / 2, s - wid / 2], [-len / 2, s + wid / 2],
              [len / 2, s + wid / 2], [len / 2, s - wid / 2]];
    for (var i = 0; i < 4; i++) {
      var x = cx + dx * cs[i][0] + rx * cs[i][1];
      var z = cz + dz * cs[i][0] + rz * cs[i][1];
      var y = deckY(x, z, refY);
      if (y === null) { counts.skipped++; return; }
      P.push([x, z]); Y.push(y + PAINT_Y);
    }
    if (Math.max.apply(null, Y) - Math.min.apply(null, Y) > 0.6) {
      counts.skipped++; return;
    }
    var u0 = TILES.solid / NTILES, u1 = u0 + 1 / NTILES;
    var order = [0, 1, 2, 0, 2, 3];
    var UV = [[u0, 0], [u1, 0], [u1, 1], [u0, 1]];
    for (var k = 0; k < 6; k++) {
      var m = order[k];
      pos.push(P[m][0], Y[m], P[m][1]);
      uv.push(UV[m][0], UV[m][1]);
      col.push(tint[0], tint[1], tint[2]);
    }
    counts.decals++; counts.linkDecals++;
  }
  var LW = [0.94, 0.94, 0.92], LY = [0.94, 0.73, 0.15];
  TRAFFIC_PATH_LINKS.forEach(function (link) {
    var pts = link[4];
    var yA = junctions[link[0]] ? junctions[link[0]].y : 1.59;
    var yB = link[2] >= 0 && junctions[link[2]]
      ? junctions[link[2]].y : yA;
    var total = 0, segLen = [];
    for (var i = 1; i < pts.length; i++) {
      var L = Math.hypot(pts[i][0] - pts[i - 1][0],
                         pts[i][1] - pts[i - 1][1]);
      segLen.push(L); total += L;
    }
    var travelled = 0;
    for (var j = 1; j < pts.length; j++) {
      var ax = pts[j - 1][0], az = pts[j - 1][1];
      var dx = (pts[j][0] - ax) / segLen[j - 1];
      var dz = (pts[j][1] - az) / segLen[j - 1];
      for (var d = 2; d < segLen[j - 1]; d += 4) {
        var cx = ax + dx * d, cz = az + dz * d;
        /* refY = higher endpoint (bridge deck = crest height) */
        var refY = Math.max(yA, yB) + 2.5;
        if (nearJunction(cx, cz)) continue;
        counts.linkMetres += 4;
        linkDecal(cx, cz, dx, dz, -0.24, 4.05, 0.18, LY, refY);
        linkDecal(cx, cz, dx, dz, 0.24, 4.05, 0.18, LY, refY);
        linkDecal(cx, cz, dx, dz, -8.7, 4.05, 0.18, LW, refY);
        linkDecal(cx, cz, dx, dz, 8.7, 4.05, 0.18, LW, refY);
        /* lane dashes at lane boundary +-4.35, 3 m dash / 4.5 gap
           phased on travelled distance so they stay regular */
        if (((travelled + d) % 7.5) < 4) {
          linkDecal(cx, cz, dx, dz, -G.laneWidth, 3, 0.18, LW, refY);
          linkDecal(cx, cz, dx, dz, G.laneWidth, 3, 0.18, LW, refY);
        }
      }
      travelled += segLen[j - 1];
    }
  });

  var geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  geo.computeVertexNormals();
  var tex = makeAtlas(THREE);
  var mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    map: tex, vertexColors: true, roughness: 0.85, metalness: 0,
    alphaTest: tex ? 0.35 : 0, transparent: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  mesh.name = 'laneMarkings';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh: mesh, counts: counts, triangles: pos.length / 9,
    crosswalk: XWALK };
}
