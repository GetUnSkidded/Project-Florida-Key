/* js/entities/elCaminoGlb.js — pure GLB parser + fit-to-chassis
   transform (split from elCamino.js Rev 18; re-exported there).
   No THREE. */
import { CAR } from '../core/config.js';
/* ---- fit-to-chassis transform ----
   Target footprint = the red box car: body 1.3875 x 3.45 m.
   sx scales width to CAR.bodyW exactly, sz scales length to
   CAR.bodyL exactly, sy = sx (front-view proportions kept;
   overall height 1.382*0.7285 = 1.007 m vs box car's 1.0725).
   z is recentred so the footprint is centred on the chassis
   origin (source z span -2.521..2.551, centre +0.0148).
   Wheels are NOT non-uniformly scaled (that would make them
   elliptical): tyre/hub geometry is scaled uniformly in y/z
   to the chassis wheel diameter 2*CAR.wheelR and in x by sx
   (tyre width 0.236*0.7285 = 0.172 m vs box 0.18), then
   placed with hub centres at the scaled arch positions,
   y = CAR.wheelR so the tyre touches y=0 exactly.
   Arch/hub x = +-0.557 (inside the 0.694 body half-width,
   outer tyre face 0.643 < collision halfW 0.735);
   front hub z = +1.114 (~chassis axleZ 1.125), rear hub
   z = -0.875 (the El Camino's long rear overhang puts its
   rear arch ahead of the physics axle — visual only, the
   suspension offsets still apply per corner). */
export function elCaminoTransform(bounds) {
  var sx = CAR.bodyW / (bounds.max[0] - bounds.min[0]);
  var sz = CAR.bodyL / (bounds.max[2] - bounds.min[2]);
  return {
    sx: sx, sy: sx, sz: sz,
    zCentre: (bounds.max[2] + bounds.min[2]) / 2
  };
}

/* ---- pure GLB parser (no THREE) ---- */
export function parseElCaminoGLB(buf) {
  var dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('elcamino: not a GLB');
  var jsonLen = dv.getUint32(12, true);
  var jsonText = new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen));
  while (jsonText.length && jsonText.charCodeAt(jsonText.length - 1) <= 32)
    jsonText = jsonText.slice(0, -1);
  var json = JSON.parse(jsonText);
  var binOff = 20 + jsonLen + 8;
  var bin = new Uint8Array(buf, binOff, dv.getUint32(20 + jsonLen, true));
  function accessorData(ai) {
    var acc = json.accessors[ai], bv = json.bufferViews[acc.bufferView];
    var start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    var comp = { 5126: [Float32Array, 4], 5125: [Uint32Array, 4],
                 5123: [Uint16Array, 2], 5121: [Uint8Array, 1] }[acc.componentType];
    var ncomp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type];
    var slice = bin.slice(start, start + comp[1] * ncomp * acc.count);
    return new comp[0](slice.buffer, 0, acc.count * ncomp);
  }
  var parts = [];
  json.nodes.forEach(function (node) {
    if (node.mesh === undefined) return;
    var prim = json.meshes[node.mesh].primitives[0];
    var mat = prim.material !== undefined ? json.materials[prim.material] : null;
    var pbr = (mat && mat.pbrMetallicRoughness) || {};
    parts.push({
      name: node.name,
      materialName: mat ? mat.name : null,
      baseColor: pbr.baseColorFactor || [0.8, 0.8, 0.8, 1],
      metallic: pbr.metallicFactor !== undefined ? pbr.metallicFactor : 1,
      roughness: pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 1,
      positions: accessorData(prim.attributes.POSITION),
      normals: prim.attributes.NORMAL !== undefined
        ? accessorData(prim.attributes.NORMAL) : null,
      indices: prim.indices !== undefined ? accessorData(prim.indices) : null
    });
  });
  return parts;
}

export function partsBounds(parts) {
  var min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  parts.forEach(function (p) {
    for (var i = 0; i < p.positions.length; i += 3)
      for (var a = 0; a < 3; a++) {
        var v = p.positions[i + a];
        if (v < min[a]) min[a] = v;
        if (v > max[a]) max[a] = v;
      }
  });
  return { min: min, max: max };
}

export function partBounds(p) {
  return partsBounds([p]);
}

/* Bake a scale+translate into positions; normals get the
   inverse-transpose (1/s per axis) renormalised. Pure. */
export function transformPart(p, s, t) {
  var pos = new Float32Array(p.positions.length);
  for (var i = 0; i < pos.length; i += 3) {
    pos[i] = p.positions[i] * s[0] + t[0];
    pos[i + 1] = p.positions[i + 1] * s[1] + t[1];
    pos[i + 2] = p.positions[i + 2] * s[2] + t[2];
  }
  var nor = null;
  if (p.normals) {
    nor = new Float32Array(p.normals.length);
    for (var j = 0; j < nor.length; j += 3) {
      var nx = p.normals[j] / s[0], ny = p.normals[j + 1] / s[1],
          nz = p.normals[j + 2] / s[2];
      var l = Math.hypot(nx, ny, nz) || 1;
      nor[j] = nx / l; nor[j + 1] = ny / l; nor[j + 2] = nz / l;
    }
  }
  return { name: p.name, materialName: p.materialName,
           baseColor: p.baseColor, metallic: p.metallic,
           roughness: p.roughness, positions: pos, normals: nor,
           indices: p.indices };
}

