/* js/entities/elCamino.js — the user's El Camino mesh as a
   costume over the existing chassis (REVISION 13, task 22).
   Source: user-provided GLB (Google Drive
   1AY34DQSpl15WsTnTQBZsgyYhBa5gXMQg), shipped unmodified at
   assets/car/elcamino.glb (392,672 bytes, single file — well
   under the host's per-file cap, no chunking needed).
   The mesh is a Blender export with baked world-space geometry
   (no node transforms), front at +z — the same convention as
   the chassis (+z = nose) — 20 named nodes, 10 materials, no
   textures. Source dims: 1.905 wide x 1.382 high x 5.072 long.
   This module parses the GLB itself (the vendor bundle has no
   GLTFLoader and modelLoader.js drops node names/materials,
   both of which we need here), bakes the fit-to-chassis
   transform into the geometry, and builds:
     - shell parts (everything except wheels) for shellGroup,
       so bump / weight-transfer pitch+roll move the body;
     - four wheel pivots for the car group: steer group
       (rotation.y, front only) > spin group (rotation.x) >
       tyre + chrome hubcap, hub centre at the pivot origin.
   Physics/collision/raycast are untouched — pure costume.
   Colour rule (user): bedliner, black trim and tyres are
   recoloured black; body paint is EL_CAMINO_PAINT_COLOR
   (#7196a5, was authored bright blue — too blue); everything
   else keeps its authored material. The underbody/inner-arch
   part (body.003) already ships with a black material.
   Depends on: js/core/config.js (CAR), global THREE (build
   functions only; the parser + transform math are pure and
   Node-testable). */

import { CAR } from '../core/config.js';
import { elCaminoTransform, parseElCaminoGLB, partsBounds, partBounds, transformPart } from './elCaminoGlb.js';
export { elCaminoTransform, parseElCaminoGLB, partsBounds, transformPart } from './elCaminoGlb.js';


export var EL_CAMINO_URL = 'assets/car/elcamino.glb';
export var EL_CAMINO_BYTES = 392672;

/* ---- part mapping, by the mesh's actual node names ----
   Wheel order matches suspension.js / vehicle.js:
   0:(+x,+z) 1:(-x,+z) 2:(+x,-z) 3:(-x,-z), +z = nose.
   Each wheel = grey "Plastic" tyre node + thin "Chrome"
   hubcap node on its outer face. */
export var EL_CAMINO_WHEELS = [
  { tyre: 'body.001', hub: 'Chrome.001', front: true },
  { tyre: 'body.007', hub: 'Chrome.004', front: true },
  { tyre: 'body.005', hub: 'Chrome.002', front: false },
  { tyre: 'body.006', hub: 'Chrome.003', front: false }
];
/* Recoloured black (user: bedliner, black trim, tyres).
   body.004 is the grille + front/rear bumper trim strips
   (authored uncoloured grey "Plastic", like the tyres). */
export var EL_CAMINO_BLACK_PARTS = [
  'Bedliner', 'body.004',
  'body.001', 'body.007', 'body.005', 'body.006'
];
var BLACK_ROUGHNESS = { 'Bedliner': 0.85, 'body.004': 0.55 };
var TYRE_ROUGHNESS = 0.95;

/* Body paint (user, Rev 15): muted blue-grey #7196a5,
   replacing the authored bright blue. Retune here — this is
   the single source. The paint part is body.002, the only
   part wearing material "Paint" (metallic 0.242, roughness
   0.158 — finish kept, only colour changes). Bedliner wears
   "Paint2", so the exact material-name match cannot catch
   it; it stays black via EL_CAMINO_BLACK_PARTS above. */
export var EL_CAMINO_PAINT_COLOR = 0x7196a5;
export var EL_CAMINO_PAINT_MATERIAL = 'Paint';

export function isElCaminoPaintPart(part) {
  return part.materialName === EL_CAMINO_PAINT_MATERIAL;
}

/* sRGB hex -> linear-sRGB components (THREE working space).
   Done explicitly rather than new THREE.Color(hex) so the
   result does not depend on THREE.ColorManagement state:
   materialFor feeds the components in raw, exactly like the
   authored glTF baseColorFactors. Pure / Node-testable. */
export function srgbHexToLinear(hex) {
  return [16, 8, 0].map(function (shift) {
    var c = ((hex >> shift) & 0xff) / 255;
    return c <= 0.04045 ? c / 12.92
                        : Math.pow((c + 0.055) / 1.055, 2.4);
  });
}

/* Plan the whole costume from parsed parts. Pure — returns
   transformed shell parts + per-wheel {tyre, hub, hubPos,
   front} with wheel geometry relative to the hub centre.
   Throws if any expected named part is missing, so the
   caller can fall back to the red box car. */
export function planElCamino(parts) {
  var byName = {};
  parts.forEach(function (p) { byName[p.name] = p; });
  EL_CAMINO_WHEELS.forEach(function (w) {
    [w.tyre, w.hub].forEach(function (n) {
      if (!byName[n]) throw new Error('elcamino: missing part ' + n);
    });
  });
  EL_CAMINO_BLACK_PARTS.forEach(function (n) {
    if (!byName[n]) throw new Error('elcamino: missing part ' + n);
  });
  var bounds = partsBounds(parts);
  var tr = elCaminoTransform(bounds);
  var wheelNames = {};
  EL_CAMINO_WHEELS.forEach(function (w) {
    wheelNames[w.tyre] = true; wheelNames[w.hub] = true;
  });
  var shell = parts.filter(function (p) { return !wheelNames[p.name]; })
    .map(function (p) {
      return transformPart(p, [tr.sx, tr.sy, tr.sz],
                           [0, 0, -tr.zCentre * tr.sz]);
    });
  var wheels = EL_CAMINO_WHEELS.map(function (w) {
    var tyre = byName[w.tyre], tb = partBounds(tyre);
    var hubCentre = [(tb.min[0] + tb.max[0]) / 2,
                     (tb.min[1] + tb.max[1]) / 2,
                     (tb.min[2] + tb.max[2]) / 2];
    var srcDiam = tb.max[1] - tb.min[1]; /* 0.637 */
    var k = (2 * CAR.wheelR) / srcDiam;  /* uniform y/z: round tyre */
    var s = [tr.sx, k, k];
    var rel = function (p) {
      return transformPart(p, s, [-hubCentre[0] * s[0],
                                  -hubCentre[1] * s[1],
                                  -hubCentre[2] * s[2]]);
    };
    return {
      front: w.front,
      tyre: rel(tyre),
      hub: rel(byName[w.hub]),
      hubPos: [hubCentre[0] * tr.sx, CAR.wheelR,
               (hubCentre[2] - tr.zCentre) * tr.sz]
    };
  });
  return { shell: shell, wheels: wheels, transform: tr, bounds: bounds };
}

/* ---- THREE build (browser only) ---- */
function materialFor(part) {
  if (EL_CAMINO_BLACK_PARTS.indexOf(part.name) >= 0) {
    return new THREE.MeshStandardMaterial({
      color: 0x0a0a0b, metalness: 0,
      roughness: BLACK_ROUGHNESS[part.name] !== undefined
        ? BLACK_ROUGHNESS[part.name] : TYRE_ROUGHNESS,
      side: THREE.DoubleSide
    });
  }
  if (isElCaminoPaintPart(part)) {
    /* #7196a5 converted sRGB -> linear working space, so the
       albedo really is that colour under the HDRI + ACES
       (feeding the hex bytes raw would render far paler).
       Authored paint finish (metalness/roughness) kept. */
    var lin = srgbHexToLinear(EL_CAMINO_PAINT_COLOR);
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(lin[0], lin[1], lin[2]),
      metalness: part.metallic, roughness: part.roughness,
      side: THREE.DoubleSide
    });
  }
  /* glTF baseColorFactor is linear-sRGB; THREE working space
     is linear-sRGB, so components go in unconverted. */
  var c = new THREE.Color(part.baseColor[0], part.baseColor[1],
                          part.baseColor[2]);
  return new THREE.MeshStandardMaterial({
    color: c, metalness: part.metallic, roughness: part.roughness,
    side: THREE.DoubleSide
  });
}

function meshFor(part) {
  var geo = new THREE.BufferGeometry();
  geo.setAttribute('position',
    new THREE.BufferAttribute(part.positions, 3));
  if (part.normals)
    geo.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3));
  else geo.computeVertexNormals();
  if (part.indices)
    geo.setIndex(new THREE.BufferAttribute(part.indices, 1));
  var mesh = new THREE.Mesh(geo, materialFor(part));
  mesh.name = part.name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/* Fetch + build. Resolves {shellGroup, wheelPivots} where
   wheelPivots[i] = {steer: Group, spin: Group, front, hubPos}
   in suspension order; caller parents shellGroup under the
   vehicle shell and each steer group under the car group,
   then per frame sets steer.rotation.y (front),
   spin.rotation.x and steer.position.y. Rejects on any
   failure so the caller keeps the red box car. */
export async function loadElCamino(onProgress) {
  var res = await fetch(EL_CAMINO_URL);
  if (!res.ok) throw new Error('elcamino: HTTP ' + res.status);
  var buf;
  if (res.body && res.body.getReader) {
    var chunks = [], got = 0, reader = res.body.getReader();
    for (;;) {
      var step = await reader.read();
      if (step.done) break;
      chunks.push(step.value); got += step.value.length;
      if (onProgress) onProgress(Math.min(1, got / EL_CAMINO_BYTES));
    }
    var all = new Uint8Array(got), off = 0;
    chunks.forEach(function (ch) { all.set(ch, off); off += ch.length; });
    buf = all.buffer;
  } else {
    buf = await res.arrayBuffer();
    if (onProgress) onProgress(1);
  }
  var plan = planElCamino(parseElCaminoGLB(buf));
  var shellGroup = new THREE.Group();
  shellGroup.name = 'elCaminoShell';
  plan.shell.forEach(function (p) { shellGroup.add(meshFor(p)); });
  var wheelPivots = plan.wheels.map(function (w) {
    var steer = new THREE.Group();
    steer.name = 'elCaminoWheelSteer';
    steer.position.set(w.hubPos[0], w.hubPos[1], w.hubPos[2]);
    var spin = new THREE.Group();
    spin.name = 'elCaminoWheelSpin';
    spin.add(meshFor(w.tyre));
    spin.add(meshFor(w.hub));
    steer.add(spin);
    return { steer: steer, spin: spin, front: w.front, hubPos: w.hubPos };
  });
  return { shellGroup: shellGroup, wheelPivots: wheelPivots, plan: plan };
}
