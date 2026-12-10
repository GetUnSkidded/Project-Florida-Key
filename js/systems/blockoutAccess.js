/* js/systems/blockoutAccess.js — blockout access/sitework
   geometry (Rev 26 refactor). Terrain sampling for the coast
   audit, slab heights, and per-building access corridors:
   house side-driveway, commercial parking apron + front pad,
   downtown shared-lot entry, parking-lot entry, sidewalk
   strip on frontages. Pure math; deps + cached samplers
   injected by blockoutPlacement. Depends on: blockoutData. */

import { BLOCKOUT_DEFAULTS } from '../data/blockoutData.js';

var RESIDENTIAL = { house:1, duplex:1, cottage:1,
  'apartment-court':1, 'corner-store':1, trailer:1 };

export function createBlockoutAccess(deps, distRoad, terrainH) {
  var o = BLOCKOUT_DEFAULTS;
  function rectTerrain(b, grow) {
    var fx = Math.sin(b.angle), fz = Math.cos(b.angle);
    var rx = fz, rz = -fx, lo = 1e9, hi = -1e9;
    var hw = b.w / 2 + grow, hd = b.d / 2 + grow;
    var nu = grow === 0 ? 2 : Math.max(1, Math.ceil(hw * 2 / 3.5));
    var nv = grow === 0 ? 2 : Math.max(1, Math.ceil(hd * 2 / 3.5));
    for (var i = 0; i <= nu; i++) for (var j = 0; j <= nv; j++) {
      var u = -hw + hw * 2 * i / nu, v = -hd + hd * 2 * j / nv;
      var th = terrainH(b.x + rx * u + fx * v,
                                  b.z + rz * u + fz * v);
      if (th < lo) lo = th; if (th > hi) hi = th;
    }
    return { lo: lo, hi: hi };
  }
  function slabY(rect) {
    var t = rectTerrain(rect, 0);
    rect.y0 = t.lo - 0.08;
    rect.y1 = Math.min(t.hi, t.lo + 1.2) + 0.14;
    return rect;
  }
  function makeAccess(b, zn, side) {
    var fx = Math.sin(b.angle), fz = Math.cos(b.angle);
    var rx = fz, rz = -fx;
    var frontX = b.x + fx * b.d / 2, frontZ = b.z + fz * b.d / 2;
    var frontDist = distRoad(frontX, frontZ);
    if (frontDist > o.accessMaxReach) return null;
    var res = !!RESIDENTIAL[b.type];
    var kind, aw, lat, v0, v1;
    if (b.type === 'parking') {
      kind = 'parking-entry'; aw = 7; lat = side * b.w / 4;
      v0 = b.d / 2; v1 = b.d / 2 + frontDist;
    } else if (res) {
      kind = 'driveway'; aw = 3.2; lat = side * (b.w / 2 + 1.8);
      var sideDist = distRoad(frontX + rx * lat, frontZ + rz * lat);
      if (sideDist > o.accessMaxReach) return null;
      v0 = 0; v1 = b.d / 2 + sideDist;
    } else if (zn.code === 'C-1') {
      kind = 'shared-lot-entry'; aw = frontDist > 16 ? 3 : 4; lat = side * b.w / 4;
      v0 = b.d / 2; v1 = b.d / 2 + frontDist;
    } else {
      kind = 'parking-apron'; aw = frontDist > 16 ? 3.2 : Math.min(7, Math.max(4, b.w * 0.45));
      lat = side * b.w / 4; v0 = b.d / 2; v1 = b.d / 2 + frontDist;
    }
    var access = { kind: kind, angle: b.angle, w: aw,
      d: Math.max(2, v1 - v0),
      x: b.x + rx * lat + fx * (v0 + v1) / 2,
      z: b.z + rz * lat + fz * (v0 + v1) / 2,
      entryX: b.x + rx * lat + fx * v1,
      entryZ: b.z + rz * lat + fz * v1,
      frontDist: frontDist };
    var work = [];
    work.push({ kind: res ? 'driveway' : 'apron',
      x: access.x, z: access.z, w: aw, d: access.d, angle: b.angle });
    if (frontDist <= 16 && b.type !== 'parking') {
      var sw = zn.sidewalk || 3;
      var swV = b.d / 2 + frontDist - sw / 2;
      work.push({ kind: 'sidewalk', w: b.w + (zn.gap || 1),
        d: sw, angle: b.angle,
        x: b.x + fx * swV, z: b.z + fz * swV });
    }
    if (!res && zn.code !== 'C-1' && b.type !== 'parking' &&
        frontDist >= (zn.sidewalk || 3) + 6) {
      var padD = frontDist - (zn.sidewalk || 3) - 0.5;
      work.push({ kind: 'parking-pad', w: b.w * 0.9, d: padD,
        angle: b.angle, x: b.x + fx * (b.d / 2 + padD / 2),
        z: b.z + fz * (b.d / 2 + padD / 2) });
    }
    return { access: access, work: work };
  }
  return { rectTerrain: rectTerrain, slabY: slabY,
           makeAccess: makeAccess };
}
