/* js/systems/blockoutPlacement.js — deterministic grey-building
   BLOCKOUT placement (Rev 26 refactor: island edge, sidewalks,
   driveways, parking). Pure math, no THREE. Frontage-first
   congested fill; every building reserves an ACCESS corridor
   (house side-driveway, commercial parking apron, downtown
   shared-lot entry, parking-lot entry) that no later building
   may block, front setbacks leave a sidewalk band (rendered
   strip on frontages) plus front yard / front parking, and
   the coast check samples footprint + 3 m margin so nothing
   hangs off the island. Deps injected:
     generateBlockout({ distToRoad, deckAt, terrainHeight,
                        intersections, seed? })
   Returns { buildings, sitework, counts } (sitework = slabs).
   angle = facing heading (forward=(sin,cos), toward street).
   Depends on: blockoutData, blockoutAccess, js/core/noise.js. */

import { BLOCKOUT_ZONES, BLOCKOUT_LANDMARKS, BLOCKOUT_DEFAULTS }
  from '../data/blockoutData.js';
import { mulberry } from '../core/noise.js';
import { createBlockoutAccess } from './blockoutAccess.js';

function inPoly(x, z, poly) {
  var inside = false;
  for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    var xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if (((zi > z) !== (zj > z)) &&
        x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function zoneAt(x, z) {
  for (var i = 0; i < BLOCKOUT_ZONES.length; i++) {
    var zn = BLOCKOUT_ZONES[i];
    for (var p = 0; p < zn.polys.length; p++)
      if (inPoly(x, z, zn.polys[p])) return zn;
  }
  return null;
}
export function buildingCorners(b, grow) {
  var g = grow || 0, hw = b.w / 2 + g, hd = b.d / 2 + g;
  var fx = Math.sin(b.angle), fz = Math.cos(b.angle);
  var rx = fz, rz = -fx, pts = [];
  [[-hw,-hd],[hw,-hd],[hw,hd],[-hw,hd]].forEach(function (c) {
    pts.push([b.x + rx * c[0] + fx * c[1], b.z + rz * c[0] + fz * c[1]]);
  });
  return pts;
}
function axesOf(b) {
  var fx = Math.sin(b.angle), fz = Math.cos(b.angle);
  return [[fz, -fx, b.w / 2], [fx, fz, b.d / 2]];
}
export function obbOverlap(a, b, gap) {
  var dx = b.x - a.x, dz = b.z - a.z;
  var aa = axesOf(a), bb = axesOf(b), axes = aa.concat(bb);
  for (var i = 0; i < 4; i++) {
    var ax = axes[i][0], az = axes[i][1];
    var ra = Math.abs(ax * aa[0][0] + az * aa[0][1]) * aa[0][2] +
             Math.abs(ax * aa[1][0] + az * aa[1][1]) * aa[1][2];
    var rb = Math.abs(ax * bb[0][0] + az * bb[0][1]) * bb[0][2] +
             Math.abs(ax * bb[1][0] + az * bb[1][1]) * bb[1][2];
    if (Math.abs(dx * ax + dz * az) > ra + rb + (gap || 0)) return false;
  }
  return true;
}
export function generateBlockout(deps) {
  var o = BLOCKOUT_DEFAULTS, rng = mulberry(deps.seed || o.seed);
  var buildings = [], sitework = [];
  var counts = { total: 0, byZone: {}, byType: {}, rejected: 0,
    colliders: 0, driveways: 0, aprons: 0, sidewalks: 0,
    parkingLots: 0, parkingPads: 0, coastRejected: 0 };
  var hash = new Map(), CELL = 24;
  var tCache = new Map();
  var dCache = new Map();
  var distRoad = function (x, z) {
    var k = Math.round(x) + ':' + Math.round(z);
    var v = dCache.get(k);
    if (v === undefined) { v = deps.distToRoad(x, z); dCache.set(k, v); }
    return v;
  };
  var terrainH = function (x, z) {
    var k = Math.round(x) + ':' + Math.round(z);
    var v = tCache.get(k);
    if (v === undefined) { v = deps.terrainHeight(x, z); tCache.set(k, v); }
    return v;
  };
  var accessKit = createBlockoutAccess(deps, distRoad, terrainH);
  var rectTerrain = accessKit.rectTerrain, slabY = accessKit.slabY,
      makeAccess = accessKit.makeAccess;
  function hashKey(x, z) { return Math.floor(x / CELL) + ':' + Math.floor(z / CELL); }
  function neighbours(x, z) {
    var out = [], cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (var i = -2; i <= 2; i++) for (var j = -2; j <= 2; j++) {
      var arr = hash.get((cx + i) + ':' + (cz + j));
      if (arr) out.push.apply(out, arr);
    }
    return out;
  }
  function hashPush(b) {
    var k = hashKey(b.x, b.z);
    if (!hash.has(k)) hash.set(k, []);
    hash.get(k).push(b);
  }
  function checkBuilding(b, zn) {
    var pts = buildingCorners(b, 0), i, x, z;
    for (i = 0; i < 4; i++) {
      x = pts[i][0]; z = pts[i][1];
      if (distRoad(x, z) < zn.clear) return null;
      var dk = deps.deckAt(x, z);
      if (dk !== null && dk !== undefined) return null;
    }
    var near = neighbours(b.x, b.z);
    for (i = 0; i < near.length; i++) {
      var n = near[i];
      if (n.type === '__access') {
        if (obbOverlap(b, n, 0)) return null;
      } else if (obbOverlap(b, n,
          b.type === 'parking' ? 0.3 : (zn.gap || 0.8))) return null;
    }
    var foot = rectTerrain(b, 0);
    if (foot.hi - foot.lo > o.maxSlope) return null;
    if (foot.lo < 1.5) {
      var coast = rectTerrain(b, o.coastMargin);
      if (coast.lo < Math.max(zn.minH || 0, o.coastMinH) + 0.08) {
        counts.coastRejected++; return null;
      }
    }
    var ex = buildingCorners(b, 7);
    for (i = 0; i < 4; i++) {
      var ed = deps.deckAt(ex[i][0], ex[i][1]);
      if (ed !== null && ed !== undefined && ed > 2.4) return null;
    }
    var cd = deps.deckAt(b.x, b.z);
    if (cd !== null && cd !== undefined && cd > 2.4) return null;
    for (i = 0; i < deps.intersections.length; i++) {
      var it = deps.intersections[i];
      if (Math.hypot(b.x - it.x, b.z - it.z) < o.intersectionClear) return null;
    }
    if (Math.hypot(b.x - o.spawn.x, b.z - o.spawn.z) < o.spawn.clear) return null;
    b.baseY = foot.lo - o.sink;
    return b;
  }
  function checkAccess(b, acc) {
    var at = rectTerrain(acc.access, 0);
    if (at.lo < 0.45) return null;
    var midDeck = deps.deckAt(acc.access.x, acc.access.z);
    if (midDeck !== null && midDeck !== undefined && midDeck > 2.4)
      return null;
    var near = neighbours(acc.access.x, acc.access.z);
    for (var i = 0; i < near.length; i++) {
      var n = near[i];
      if (n.type !== '__access' && n.type !== 'parking' &&
          obbOverlap(acc.access, n, 0)) return null;
    }
    return acc;
  }
  function accept(b, acc) {
    b.id = 'B' + (buildings.length + 1);
    if (acc) {
      b.access = acc.access;
      acc.work.forEach(function (w) { slabY(w);
        w.buildingId = b.id; sitework.push(w);
        if (w.kind === 'driveway') counts.driveways++;
        if (w.kind === 'apron') counts.aprons++;
        if (w.kind === 'sidewalk') counts.sidewalks++;
        if (w.kind === 'parking-pad') counts.parkingPads++;
      });
      hashPush({ type: '__access', x: acc.access.x, z: acc.access.z,
        w: acc.access.w, d: acc.access.d, angle: acc.access.angle });
    }
    buildings.push(b); hashPush(b);
    counts.total++;
    counts.byZone[b.zone] = (counts.byZone[b.zone] || 0) + 1;
    counts.byType[b.type] = (counts.byType[b.type] || 0) + 1;
    if (b.type !== 'parking') counts.colliders++;
    else counts.parkingLots++;
  }
  function pickType(zn) {
    var tot = 0, i;
    for (i = 0; i < zn.types.length; i++) tot += zn.types[i].weight;
    var r = rng() * tot;
    for (i = 0; i < zn.types.length; i++) {
      r -= zn.types[i].weight;
      if (r <= 0) return zn.types[i];
    }
    return zn.types[zn.types.length - 1];
  }
  function range(r) { return r[0] + rng() * (r[1] - r[0]); }
  function tryPlace(b, zn) {
    if (!checkBuilding(b, zn)) return false;
    var sides = rng() < 0.5 ? [1, -1] : [-1, 1];
    for (var s = 0; s < 2; s++) {
      var acc = makeAccess(b, zn, sides[s]);
      if (acc && checkAccess(b, acc)) { accept(b, acc); return true; }
    }
    return false;
  }

  BLOCKOUT_LANDMARKS.forEach(function (lm) {
    var zn = BLOCKOUT_ZONES.filter(function (z) { return z.code === lm.zone; })[0];
    for (var r = 0; r <= 48; r += 4) {
      var done = false;
      for (var a = 0; a < 8 && !done; a++) {
        var b = { zone: lm.zone, type: lm.type, roof: lm.roof,
          x: lm.x + Math.cos(a * Math.PI / 4) * r,
          z: lm.z + Math.sin(a * Math.PI / 4) * r,
          w: lm.w, d: lm.d, h: lm.h, angle: lm.angle, shade: 0.55 };
        if (tryPlace(b, zn)) done = true;
      }
      if (done) return;
    }
    counts.rejected++;
  });

  var passes = [{ dx: 0, dz: 0, scale: 1, step: 4.5, maxDc: 28,
                  zones: ['C-1','MU','R-B','CV','M-1','I-1'] },
                { dx: 2.5, dz: 2.5, scale: 1, step: 6.5, maxDc: 28,
                  zones: ['R-1','R-2'] },
                { dx: 3, dz: 3, scale: 0.88, step: 6.5, minDc: 18 },
                { dx: 5.5, dz: 1, scale: 0.8, step: 7, minDc: 14 },
                { dx: 2.25, dz: 6.75, scale: 1, step: 9, parking: true }];
  for (var pi = 0; pi < passes.length; pi++) {
    var cands = [];
    var step = passes[pi].step || o.gridStep;
    for (var gz = -760; gz <= 760; gz += step) {
      for (var gx = -460; gx <= 460; gx += step) {
        var x = gx + passes[pi].dx + (rng() * 2 - 1) * o.jitter;
        var z = gz + passes[pi].dz + (rng() * 2 - 1) * o.jitter;
        var zn = zoneAt(x, z);
        if (!zn || !zn.types.length) continue;
        if (passes[pi].zones && passes[pi].zones.indexOf(zn.code) < 0) continue;
        var dc = distRoad(x, z);
        if (dc < zn.dist[0] || dc > zn.dist[1]) continue;
        if (passes[pi].maxDc && dc > passes[pi].maxDc) continue;
        if (passes[pi].minDc && dc < passes[pi].minDc) continue;
        if (terrainH(x, z) < 0.72) continue; /* beach/water/low */
        if (passes[pi].parking &&
            (dc < 14 || !zn.types.some(function (t) {
              return t.type === 'parking'; }))) continue;
        var depthK = 1 - (dc - zn.dist[0]) / (zn.dist[1] - zn.dist[0]);
        if (!passes[pi].maxDc && rng() > zn.fill * (0.45 + 0.55 * depthK)) continue;
        cands.push({ x: x, z: z, zn: zn, dc: dc });
      }
    }
    cands.sort(function (a, b) { return passes[pi].parking ? b.dc - a.dc : a.dc - b.dc; });
    for (var ci = 0; ci < cands.length; ci++) {
      var c = cands[ci], zn2 = c.zn;
      var spec = passes[pi].parking
        ? zn2.types.filter(function (t) { return t.type === 'parking'; })[0]
        : pickType(zn2);
      var e = 9;
      var gx2 = distRoad(c.x + e, c.z) - distRoad(c.x - e, c.z);
      var gz2 = distRoad(c.x, c.z + e) - distRoad(c.x, c.z - e);
      var gl = Math.hypot(gx2, gz2), angle;
      if (gl < 0.5) { angle = rng() < 0.5 ? 0 : Math.PI / 2; gx2 = 0; gz2 = 1; gl = 1; }
      else angle = Math.atan2(-gx2, -gz2);
      var card = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
      var dCard = Math.abs(((angle - card) % (Math.PI * 2) + Math.PI * 3) %
                           (Math.PI * 2) - Math.PI);
      var gridZone = zn2.code === 'C-1' || zn2.code === 'CV' ||
                     zn2.code === 'R-2';
      angle = (gridZone || dCard < 0.44) ? card
              : Math.round(angle / (Math.PI / 12)) * (Math.PI / 12);
      var sc = passes[pi].scale;
      var w = range(spec.w) * sc, d = range(spec.d) * sc;
      var ux = gx2 / gl, uz = gz2 / gl;
      var front = spec.type === 'parking' ? (zn2.sidewalk || 3) + 2
                                          : (zn2.front || zn2.clear);
      var pitch = d + (zn2.code === 'C-1' ? 2.5 : 7);
      var row0 = front + d / 2 + rng() * 1.2;
      var row = Math.max(0, Math.round((c.dc - row0) / pitch));
      var shift = (row0 + row * pitch) - c.dc;
      shift = Math.max(-7, Math.min(7, shift));
      var bx = c.x + ux * shift, bz = c.z + uz * shift;
      if (!zoneAt(bx, bz) || zoneAt(bx, bz).code !== zn2.code) continue;
      var placed = false, hgt = range(spec.h), shade = rng();
      for (var ri = 0; ri < 3 && !placed; ri++) {
        var rs = [1, 0.85, 0.7][ri];
        if (w * rs < 5) break;
        var b = { zone: zn2.code, type: spec.type, roof: spec.roof,
          x: bx, z: bz, w: w * rs, d: d * (ri ? 0.92 : 1),
          h: hgt, angle: angle, shade: shade };
        if (tryPlace(b, zn2)) placed = true;
      }
      if (!placed) counts.rejected++;
    }
  }
  counts.sitework = sitework.length;
  return { buildings: buildings, sitework: sitework, counts: counts };
}

export function blockoutColliders(buildings) {
  return buildings.filter(function (b) { return b.type !== 'parking'; })
    .map(function (b) {
      var fx = Math.sin(b.angle), fz = Math.cos(b.angle);
      return { kind: 'box', tag: 'building', x: b.x, z: b.z,
        ha: b.w / 2, hb: b.d / 2, ax: fz, az: -fx, bx: fx, bz: fz,
        y0: b.baseY, y1: b.baseY + b.h };
    });
}
