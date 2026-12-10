/* js/systems/blockoutMesh.js — Apple-Maps-style grey BLOCKOUT
   rendering (Rev 26 refactor). One InstancedMesh of unit
   boxes for every building body (+ parapet roof slabs, gas
   canopies, pumps, parking slabs), one InstancedMesh of unit
   roof prisms for pitched houses/sheds, two plain meshes for
   the water tower. Flat matte grey, per-instance shade
   variation, darker roofs, no textures/windows. 3 draw calls
   total, both WebGPU/WebGL2 (instance colour is portable).
   createBlockout({distToRoad, deckAt, terrainHeight,
                   intersections, seed?})
     -> { group, buildings, counts, colliders, registry() }
   Parent wiring (main.js, 2 lines + collider line):
     var blockout = createBlockout({distToRoad, deckAt,
       terrainHeight, intersections: traffic.signals.registry()});
     scene.add(blockout.group);
     ...after colliders built: res.world.addAll(blockout.colliders);
   Depends on: global THREE, blockoutPlacement.js. */

import { generateBlockout, blockoutColliders } from './blockoutPlacement.js';

export function prismGeometry() {
  /* unit pitched roof: x/z in [-.5,.5], eaves y=0, ridge y=1 at z=0.
     Winding fixed (upside-down audit): the original vertex order
     wound every triangle INWARD (face normals pointed down/into
     the prism), so under the FrontSide blockout material pitched
     roofs rendered inside-out. Each triangle below has its 2nd
     and 3rd vertices swapped vs the original — same positions,
     outward winding + normals. */
  var v = [
    -0.5,0,-0.5,  0.5,1,0,  0.5,0,-0.5,   -0.5,0,-0.5,  -0.5,1,0,  0.5,1,0,
     0.5,0, 0.5, -0.5,1,0, -0.5,0, 0.5,    0.5,0, 0.5,   0.5,1,0,  -0.5,1,0,
    -0.5,0, 0.5, -0.5,1,0, -0.5,0,-0.5,
     0.5,0,-0.5,  0.5,1,0,  0.5,0, 0.5,
    -0.5,0,-0.5,  0.5,0, 0.5, -0.5,0, 0.5,  -0.5,0,-0.5,  0.5,0,-0.5,  0.5,0, 0.5
  ];
  var g = new THREE.BufferGeometry();
  g.setAttribute('position',
    new THREE.BufferAttribute(new Float32Array(v), 3));
  g.computeVertexNormals();
  return g;
}

export function createBlockout(deps) {
  var gen = generateBlockout(deps);
  var buildings = gen.buildings;
  var sitework = gen.sitework || [];
  var group = new THREE.Group();
  group.name = 'building-blockout';

  /* expand buildings into box instances */
  var boxes = [], prisms = [];
  buildings.forEach(function (b) {
    var grey = 0.60 + b.shade * 0.24;
    if (b.type === 'parking') {
      boxes.push({ b: b, y: b.baseY + 0.07, h: 0.15, w: b.w, d: b.d,
                   grey: 0.42, dx: 0, dz: 0 });
      return;
    }
    if (b.roof === 'tower') return; /* built below */
    var bodyH = b.roof === 'pitched' ? b.h * 0.72 : b.h;
    boxes.push({ b: b, y: b.baseY + bodyH / 2, h: bodyH, w: b.w, d: b.d,
                 grey: grey, dx: 0, dz: 0 });
    if (b.roof === 'pitched') {
      prisms.push({ b: b, y: b.baseY + bodyH, h: b.h * 0.28,
                    w: b.w * 1.04, d: b.d * 1.04, grey: grey * 0.72 });
    } else {
      /* parapet roof slab, slightly darker + overhang */
      boxes.push({ b: b, y: b.baseY + b.h + 0.14, h: 0.28,
                   w: b.w * 1.03, d: b.d * 1.03, grey: grey * 0.7,
                   dx: 0, dz: 0 });
    }
    if (b.roof === 'canopy') {
      /* gas station: canopy slab toward street + pump islands */
      var fx = Math.sin(b.angle), fz = Math.cos(b.angle);
      boxes.push({ b: b, y: b.baseY + 5.2, h: 0.45, w: b.w * 1.5,
                   d: 11, grey: 0.78, dx: fx * (b.d / 2 + 6),
                   dz: fz * (b.d / 2 + 6) });
      for (var i = -1; i <= 1; i++) {
        var rx = fz, rz = -fx;
        boxes.push({ b: b, y: b.baseY + 0.75, h: 1.5, w: 1.1, d: 2.6,
                     grey: 0.5, dx: fx * (b.d / 2 + 6) + rx * i * 5,
                     dz: fz * (b.d / 2 + 6) + rz * i * 5 });
      }
    }
  });

  /* sitework slabs: sidewalks (light), driveways/aprons and
     parking pads (dark) — flat boxes, no colliders */
  var SITE_GREY = { sidewalk: 0.80, driveway: 0.36, apron: 0.40,
                    'parking-pad': 0.42 };
  sitework.forEach(function (w) {
    boxes.push({ b: w, y: (w.y0 + w.y1) / 2, h: Math.max(0.12, w.y1 - w.y0),
                 w: w.w, d: w.d, grey: SITE_GREY[w.kind] || 0.45,
                 dx: 0, dz: 0, flat: true });
  });
  /* parking stall lines on lots + front pads: thin light
     strips along both long edges, 2.6 m bays, 5 m deep */
  function stallLines(rect, topY) {
    var fx = Math.sin(rect.angle), fz = Math.cos(rect.angle);
    var rx = fz, rz = -fx;
    var depth = Math.min(5, rect.d * 0.42);
    for (var side = -1; side <= 1; side += 2) {
      var vOff = side * (rect.d / 2 - depth / 2);
      for (var u = -rect.w / 2 + 1.3; u < rect.w / 2; u += 2.6) {
        boxes.push({ b: rect, y: topY + 0.03, h: 0.05, w: 0.14,
          d: depth, grey: 0.85, flat: true,
          dx: rx * u + fx * vOff, dz: rz * u + fz * vOff });
      }
    }
  }
  buildings.forEach(function (b) {
    if (b.type === 'parking') stallLines(b, b.baseY + 0.16);
  });
  sitework.forEach(function (w) {
    if (w.kind === 'parking-pad') stallLines(w, w.y1);
  });

  var mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.95, metalness: 0.0 });
  var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(),
      eul = new THREE.Euler(), v = new THREE.Vector3(),
      sc = new THREE.Vector3(), col = new THREE.Color();

  var boxInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1), mat, boxes.length);
  boxInst.name = 'blockout-boxes';
  boxInst.castShadow = true; boxInst.receiveShadow = true;
  boxInst.frustumCulled = false;
  boxes.forEach(function (it, i) {
    q.setFromEuler(eul.set(0, it.b.angle, 0));
    m4.compose(v.set(it.b.x + it.dx, it.y, it.b.z + it.dz), q,
               sc.set(it.w, it.h, it.d));
    boxInst.setMatrixAt(i, m4);
    boxInst.setColorAt(i, col.setRGB(it.grey, it.grey, it.grey * 1.02));
  });
  boxInst.instanceMatrix.needsUpdate = true;
  if (boxInst.instanceColor) boxInst.instanceColor.needsUpdate = true;
  group.add(boxInst);

  if (prisms.length) {
    var prismInst = new THREE.InstancedMesh(prismGeometry(), mat, prisms.length);
    prismInst.name = 'blockout-roofs';
    prismInst.castShadow = true; prismInst.receiveShadow = true;
    prismInst.frustumCulled = false;
    prisms.forEach(function (it, i) {
      q.setFromEuler(eul.set(0, it.b.angle, 0));
      m4.compose(v.set(it.b.x, it.y, it.b.z), q, sc.set(it.w, it.h, it.d));
      prismInst.setMatrixAt(i, m4);
      prismInst.setColorAt(i, col.setRGB(it.grey, it.grey, it.grey * 1.02));
    });
    prismInst.instanceMatrix.needsUpdate = true;
    if (prismInst.instanceColor) prismInst.instanceColor.needsUpdate = true;
    group.add(prismInst);
  }

  /* water tower landmark: tank + stem */
  var towerMeshes = [];
  buildings.filter(function (b) { return b.roof === 'tower'; })
    .forEach(function (b) {
      var tank = new THREE.Mesh(
        new THREE.CylinderGeometry(b.w * 0.55, b.w * 0.55, 7, 18), mat);
      tank.position.set(b.x, b.baseY + b.h - 3.5, b.z);
      tank.castShadow = true;
      var stem = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.6, b.h - 6, 10), mat);
      stem.position.set(b.x, b.baseY + (b.h - 6) / 2, b.z);
      stem.castShadow = true;
      group.add(tank); group.add(stem);
      towerMeshes.push({ id: b.id, meshes: [tank, stem] });
    });

  /* Rev 33: hide grey massing for plots filled with real
     meshes (buildingFill.js). Zero-scale the instances whose
     building id is in the set; sitework/parking instances
     (flat, or parking type) always stay. */
  function setFilled(ids) {
    var zero = new THREE.Matrix4().makeScale(0, 0, 0);
    boxes.forEach(function (it, i) {
      if (!it.flat && it.b.type !== 'parking' && ids.has(it.b.id))
        boxInst.setMatrixAt(i, zero);
    });
    boxInst.instanceMatrix.needsUpdate = true;
    if (prisms.length) {
      prisms.forEach(function (it, i) {
        if (ids.has(it.b.id)) prismInst.setMatrixAt(i, zero);
      });
      prismInst.instanceMatrix.needsUpdate = true;
    }
    towerMeshes.forEach(function (t) {
      if (ids.has(t.id)) t.meshes.forEach(function (m) { m.visible = false; });
    });
  }

  var colliders = blockoutColliders(buildings);
  if (typeof window !== 'undefined') window.__blockout = buildings;
  return {
    group: group, buildings: buildings, sitework: sitework,
    counts: gen.counts, setFilled: setFilled,
    colliders: colliders,
    drawCalls: 2 + (prisms.length ? 1 : 0),
    registry: function () {
      return buildings.map(function (b) {
        return { id: b.id, zone: b.zone, type: b.type, x: b.x, z: b.z,
                 baseY: b.baseY, w: b.w, d: b.d, h: b.h, angle: b.angle,
                 access: b.access || null };
      });
    }
  };
}
