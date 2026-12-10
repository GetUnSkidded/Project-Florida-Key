/* js/systems/buildingFill.js — render real building meshes
   over the grey blockout (Rev 33 staging 98). Loads the
   converted pack GLB (chunked like the map: host refuses
   single files >~8-20 MB), parses every primitive (the map
   loader reads primitives[0] only; buildings need all of
   them + baseColorFactor), groups primitives by mesh key
   (node name prefix before '__'), and builds ONE
   InstancedMesh per primitive with per-instance matrix
   (placement + fit scale + mirror) and tint. ~745 buildings
   in ~120 draw calls; frustumCulled off per primitive (the
   town is the unit of culling at this scale, gaming-PC
   target), cast+receive shadows like the blockout.
   Filled plots have their grey boxes zero-scaled via
   blockout.setFilled(); unfilled plots keep grey massing.
   Colliders unchanged (plot footprint boxes).
   Parent wiring (main.js, after blockout creation):
     createBuildingFill(blockout).then(function (f) {
       scene.add(f.group); }).catch(function (e) {
       console.warn('buildings', e); });
   Depends on: global THREE, buildingAssign.js, buildingData.js. */

/* Mirror handling (upside-down fix): Rev 33 encoded mirroring as
   a NEGATIVE X instance scale. A negative-determinant instance
   matrix flips triangle winding at render time, and THREE sets
   front-face state from the InstancedMesh's own matrixWorld —
   never per instance — so mirrored buildings rendered with
   inverted effective normals under the DoubleSide shader flip
   (roofs shaded as undersides: they looked upside down in game
   while Blender staging renders, which handle negative scale
   correctly, looked fine). Fix: bake the mirror into a mirrored
   GEOMETRY variant (X negated in positions + normals, triangle
   winding reversed to restore outward faces) and keep every
   instance scale positive. World placement is identical:
   R*S(-|sx|,sy,sz)*p == R*S(|sx|,sy,sz)*mirror(p). Pure +
   exported for tests/buildingOrientation.test.mjs. */
export function mirrorGeometryData(position, normal, uv, index) {
  var pos = position ? Float32Array.from(position) : null;
  var nor = normal ? Float32Array.from(normal) : null;
  var uvA = uv ? Float32Array.from(uv) : null;
  var i;
  if (pos) for (i = 0; i < pos.length; i += 3) pos[i] = -pos[i];
  if (nor) for (i = 0; i < nor.length; i += 3) nor[i] = -nor[i];
  var idx = null;
  if (index) {
    idx = index.constructor === Uint32Array
      ? Uint32Array.from(index) : Uint16Array.from(index);
    for (i = 0; i + 2 < idx.length; i += 3) {
      var t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t;
    }
  } else if (pos) {
    /* non-indexed: reverse each triangle's vertex order in
       every attribute so winding is restored */
    var n = pos.length / 3;
    [pos, nor, uvA].forEach(function (arr) {
      if (!arr) return;
      var item = arr === uvA ? 2 : 3, tmp = new Float32Array(item);
      for (var f = 0; f + 2 < n; f += 3) {
        var p = (f + 1) * item, q = (f + 2) * item;
        for (var k = 0; k < item; k++) {
          tmp[k] = arr[p + k]; arr[p + k] = arr[q + k]; arr[q + k] = tmp[k];
        }
      }
    });
  }
  return { position: pos, normal: nor, uv: uvA, index: idx };
}

/* Inverted-mesh correction (staging 100): the chapel mesh is
   baked inside-out in the shipped GLB — geometry features are
   upright (tower/door/roof in the right places, base at y=0,
   which is why bounds/winding-agreement audits passed), but
   every prim's winding + vertex normals point INWARD (total
   signed volume < 0, the only mesh of 36) and its UV V runs
   WITH height (corr +1.00 on wall faces, vs -1.00 for the
   Islide/warehouse walls), so its textures render upside
   down and shadow/front-face state is inverted in game.
   Fix at parse time, no GLB rebuild: reverse winding, negate
   normals, negate UV V (chapel textures tile with repeat
   wrapping, so negation preserves the tiling). Pure +
   exported for tests/buildingOrientation.test.mjs. */
export var INVERTED_MESH_KEYS = { chapel: 1 };
export function uninvertGeometryData(position, normal, uv, index) {
  var pos = position ? Float32Array.from(position) : null;
  var nor = normal ? Float32Array.from(normal) : null;
  var uvA = uv ? Float32Array.from(uv) : null;
  var i;
  if (nor) for (i = 0; i < nor.length; i++) nor[i] = -nor[i];
  if (uvA) for (i = 1; i < uvA.length; i += 2) uvA[i] = -uvA[i];
  var idx = null;
  if (index) {
    idx = index.constructor === Uint32Array
      ? Uint32Array.from(index) : Uint16Array.from(index);
    for (i = 0; i + 2 < idx.length; i += 3) {
      var t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t;
    }
  } else if (pos) {
    var n = pos.length / 3;
    [pos, nor, uvA].forEach(function (arr) {
      if (!arr) return;
      var item = arr === uvA ? 2 : 3, tmp = new Float32Array(item);
      for (var f = 0; f + 2 < n; f += 3) {
        var p = (f + 1) * item, q = (f + 2) * item;
        for (var k = 0; k < item; k++) {
          tmp[k] = arr[p + k]; arr[p + k] = arr[q + k]; arr[q + k] = tmp[k];
        }
      }
    });
  }
  return { position: pos, normal: nor, uv: uvA, index: idx };
}

function mirroredGeometry(geo) {
  var pos = geo.attributes.position, nor = geo.attributes.normal,
      uvA = geo.attributes.uv;
  var d = mirrorGeometryData(
    pos ? pos.array : null, nor ? nor.array : null,
    uvA ? uvA.array : null, geo.index ? geo.index.array : null);
  var g = new THREE.BufferGeometry();
  if (d.position) g.setAttribute('position',
    new THREE.BufferAttribute(d.position, 3));
  if (d.normal) g.setAttribute('normal',
    new THREE.BufferAttribute(d.normal, 3));
  if (d.uv) g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
  if (d.index) g.setIndex(new THREE.BufferAttribute(d.index, 1));
  return g;
}

import { assignBuildings } from './buildingAssign.js';
import { BUILDING_PARTS, BUILDING_BYTES, BUILDING_URL }
  from '../data/buildingData.js';

export function parseBuildingGLB(buf) {
  var dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not GLB');
  var jsonLen = dv.getUint32(12, true);
  var json = JSON.parse(new TextDecoder()
    .decode(new Uint8Array(buf, 20, jsonLen)).trim());
  var binOff = 20 + jsonLen + 8;
  var bin = new Uint8Array(buf, binOff, dv.getUint32(20 + jsonLen, true));
  function viewBytes(i) {
    var bv = json.bufferViews[i];
    return bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
  }
  function accessor(i) {
    var a = json.accessors[i], bv = json.bufferViews[a.bufferView];
    var comp = { 5126: [Float32Array, 4], 5125: [Uint32Array, 4],
                 5123: [Uint16Array, 2], 5121: [Uint8Array, 1] }[a.componentType];
    var n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    var start = (bv.byteOffset || 0) + (a.byteOffset || 0);
    var slice = bin.slice(start, start + comp[1] * n * a.count);
    return new comp[0](slice.buffer, 0, a.count * n);
  }
  /* Colour space per USE: baseColor/emissive are sRGB; normal,
     metallicRoughness and occlusion are linear data — tagging
     those sRGB (or ignoring them, as Rev33 did) washes relief
     out / leaves chapel+police flat. */
  var srgbTex = {};
  (json.materials || []).forEach(function (m) {
    var pbr = m.pbrMetallicRoughness || {};
    if (pbr.baseColorTexture) srgbTex[pbr.baseColorTexture.index] = 1;
    if (m.emissiveTexture) srgbTex[m.emissiveTexture.index] = 1;
  });
  var textures = (json.textures || []).map(function (t, ti) {
    var img = json.images[t.source];
    var url = URL.createObjectURL(
      new Blob([viewBytes(img.bufferView)], { type: img.mimeType || 'image/jpeg' }));
    var tex = new THREE.TextureLoader().load(url);
    if (srgbTex[ti]) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.flipY = false; /* glTF UV origin */
    return tex;
  });
  var prims = {}; /* key -> [{geometry, material}] */
  json.nodes.forEach(function (node) {
    if (node.mesh === undefined || !node.name) return;
    var key = node.name.split('__')[0];
    json.meshes[node.mesh].primitives.forEach(function (prim) {
      var rawPos = accessor(prim.attributes.POSITION);
      var rawNor = prim.attributes.NORMAL !== undefined
        ? accessor(prim.attributes.NORMAL) : null;
      var rawUv = prim.attributes.TEXCOORD_0 !== undefined
        ? accessor(prim.attributes.TEXCOORD_0) : null;
      var rawIdx = prim.indices !== undefined
        ? accessor(prim.indices) : null;
      if (INVERTED_MESH_KEYS[key]) {
        var fixed = uninvertGeometryData(rawPos, rawNor, rawUv, rawIdx);
        rawPos = fixed.position; rawNor = fixed.normal;
        rawUv = fixed.uv; rawIdx = fixed.index;
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(rawPos, 3));
      if (rawNor) geo.setAttribute('normal',
        new THREE.BufferAttribute(rawNor, 3));
      else geo.computeVertexNormals();
      if (rawUv) geo.setAttribute('uv',
        new THREE.BufferAttribute(rawUv, 2));
      if (rawIdx) geo.setIndex(new THREE.BufferAttribute(rawIdx, 1));
      var mat = prim.material !== undefined ? json.materials[prim.material] : {};
      var pbr = mat.pbrMetallicRoughness || {};
      var bc = pbr.baseColorFactor || [1, 1, 1, 1];
      var mrTex = pbr.metallicRoughnessTexture
        ? textures[pbr.metallicRoughnessTexture.index] : null;
      var material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(bc[0], bc[1], bc[2]),
        roughness: pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 0.9,
        metalness: pbr.metallicFactor !== undefined ? pbr.metallicFactor : 0,
        map: pbr.baseColorTexture ? textures[pbr.baseColorTexture.index] : null,
        normalMap: mat.normalTexture ? textures[mat.normalTexture.index] : null,
        roughnessMap: mrTex, metalnessMap: mrTex,
        aoMap: mat.occlusionTexture ? textures[mat.occlusionTexture.index] : null,
        emissiveMap: mat.emissiveTexture ? textures[mat.emissiveTexture.index] : null,
        emissive: mat.emissiveFactor
          ? new THREE.Color(mat.emissiveFactor[0], mat.emissiveFactor[1],
                            mat.emissiveFactor[2]) : new THREE.Color(0, 0, 0),
        transparent: mat.alphaMode === 'BLEND',
        alphaTest: mat.alphaMode === 'MASK'
          ? (mat.alphaCutoff !== undefined ? mat.alphaCutoff : 0.5) : 0,
        opacity: bc[3], side: mat.doubleSided ? THREE.DoubleSide : THREE.FrontSide
      });
      material.name = mat.name || '';
      (prims[key] = prims[key] || []).push({ geometry: geo, material: material });
    });
  });
  return prims;
}

export async function loadBuildingGLB(onProgress) {
  var buf = new Uint8Array(BUILDING_BYTES), got = 0;
  for (var p = 0; p < BUILDING_PARTS; p++) {
    var res = await fetch(BUILDING_URL + p + '.bin');
    if (!res.ok) throw new Error('building part ' + p + ' HTTP ' + res.status);
    var ab = new Uint8Array(await res.arrayBuffer());
    buf.set(ab, got); got += ab.length;
    if (onProgress) onProgress(got / BUILDING_BYTES, got);
  }
  if (got !== BUILDING_BYTES) throw new Error('building GLB incomplete');
  return parseBuildingGLB(buf.buffer);
}

export async function createBuildingFill(blockout, onProgress) {
  var prims = await loadBuildingGLB(onProgress);
  var assigned = assignBuildings(blockout.buildings);
  var byKey = {};
  assigned.assignments.forEach(function (a) {
    (byKey[a.key] = byKey[a.key] || []).push(a);
  });
  var group = new THREE.Group();
  group.name = 'real-buildings';
  var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(),
      eul = new THREE.Euler(), v = new THREE.Vector3(),
      sc = new THREE.Vector3(), col = new THREE.Color();
  var drawCalls = 0, tris = 0;
  Object.keys(byKey).forEach(function (key) {
    var list = byKey[key];
    (prims[key] || []).forEach(function (prim) {
      /* split mirrored (sx<0) from plain: mirrored instances use
         the baked mirrored geometry + positive |sx| so no
         instance matrix ever has a negative determinant */
      var mirrorGeo = null;
      var subsets = [
        { items: list.filter(function (a) { return a.sx >= 0; }),
          geo: prim.geometry, flip: false },
        { items: list.filter(function (a) { return a.sx < 0; }),
          geo: null, flip: true }
      ];
      subsets.forEach(function (sub) {
        if (!sub.items.length) return;
        if (sub.flip) {
          if (!mirrorGeo) mirrorGeo = mirroredGeometry(prim.geometry);
          sub.geo = mirrorGeo;
        }
        var inst = new THREE.InstancedMesh(sub.geo, prim.material,
                                           sub.items.length);
        inst.name = 'building-' + key + (sub.flip ? '-mirrored' : '');
        inst.castShadow = true; inst.receiveShadow = true;
        inst.frustumCulled = false;
        sub.items.forEach(function (a, i) {
          q.setFromEuler(eul.set(0, a.angle, 0));
          m4.compose(v.set(a.x, a.y, a.z), q,
                     sc.set(Math.abs(a.sx), a.sy, a.sz));
          inst.setMatrixAt(i, m4);
          var roofMat = /roof/i.test(prim.material.name || '');
          inst.setColorAt(i, roofMat ? col.setRGB(1, 1, 1)
            : col.setRGB(a.tint[0], a.tint[1], a.tint[2]));
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        group.add(inst);
        drawCalls++;
        var idx = sub.geo.index;
        tris += (idx ? idx.count / 3
                     : sub.geo.attributes.position.count / 3) * sub.items.length;
      });
    });
  });
  if (blockout.setFilled)
    blockout.setFilled(new Set(assigned.assignments.keys()));
  if (typeof window !== 'undefined') window.__buildings = assigned.stats;
  return { group: group, stats: assigned.stats, drawCalls: drawCalls,
           tris: Math.round(tris), assignments: assigned.assignments };
}
