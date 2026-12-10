/* Flat-decal lane markings + road patches (Revision 23).
   Run: node tests/roadMarkings.test.mjs (artifact root). */
import { createLaneMarkings } from '../js/systems/laneMarkings.js';
import { createRoadPatches } from '../js/systems/roadPatches.js';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
globalThis.THREE = {
  BufferGeometry: class { setAttribute(n, a) { (this.attrs ??= {})[n] = a; }
    computeVertexNormals() {} },
  BufferAttribute: class { constructor(array, n) { this.array = array; this.itemSize = n; } },
  MeshStandardMaterial: class { constructor(o) { Object.assign(this, o); } },
  Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; } },
};
/* fake registry: one signalized 4-way at origin, deck y=2 */
const apps = [0, 90, 180, 270].map(b => {
  const th = b * Math.PI / 180, ux = Math.sin(th), uz = Math.cos(th);
  return { bearing: b, group: b % 180 ? 1 : 0, stopSign: false,
           ux, uz, rx: uz, rz: -ux };
});
const signals = { registry: () => [{ id: 'T1', x: 0, z: 0, y: 2,
  control: 'signal', approaches: apps }] };
/* exact ground: road where |x|<10 or |z|<10 (cross), y=2+0.01*x,
   with a 3 m hole at x in [3,6], z in [20,23] (patch must fill) */
const ground = { index: { raycastDown(x, z, refY, out) {
  const on = (Math.abs(x) < 10 || Math.abs(z) < 10) &&
             !(x > 3 && x < 6 && z > 20 && z < 23);
  out.hit = on; out.y = 2 + 0.01 * x; out.tag = 'road';
  return out;
} } };
const lm = createLaneMarkings({ signals, ground, deckAt: () => null });
console.log('markings', lm.counts);
ok(lm.counts.exact, 'exact ground used');
ok(lm.counts.stopBars === 4, 'stop bar per signal approach', lm.counts.stopBars);
/* Rev 31 crosswalks: one striped ladder plane per leg, band
   2.4 m deep (baked solid slabs were 2.5 m), span across road,
   centred 14.8 m out, clear of the 17.5 m stop bar */
ok(lm.counts.crosswalks === 4, 'crosswalk per approach leg', lm.counts.crosswalks);
ok(lm.crosswalk.depth === 2.4 && lm.crosswalk.depth < 2.5,
   'crosswalk band narrower than baked 2.5 m solid slab');
ok(lm.crosswalk.dist + lm.crosswalk.depth / 2 < 17.25,
   'crosswalk band clear of stop bar');
ok(lm.counts.arrows >= 12, 'turn+through arrows placed', lm.counts.arrows);
ok(lm.counts.decals > 100, 'line/dash decals placed', lm.counts.decals);
const pos = lm.mesh.geometry.attrs.position.array;
const uv = lm.mesh.geometry.attrs.uv.array;
ok(pos.length / 3 === lm.counts.decals * 6, 'one flat quad (6 verts) per decal');
let uvOk = true, yOk = true;
for (let i = 0; i < uv.length; i += 2)
  if (uv[i] < 0 || uv[i] > 1 || uv[i + 1] < 0 || uv[i + 1] > 1) uvOk = false;
for (let i = 0; i < pos.length; i += 3)
  if (Math.abs(pos[i + 1] - 0.02 - (2 + 0.01 * pos[i])) > 1e-4) yOk = false;
ok(uvOk, 'atlas UVs in range');
ok(yOk, 'every decal vertex exactly deck+0.02 (no float/sink)');
/* no decal vertex off-road */
let off = 0; const hit = {};
for (let i = 0; i < pos.length; i += 3) {
  ground.index.raycastDown(pos[i], pos[i + 2], 99, hit);
  if (!hit.hit) off++;
}
ok(off === 0, 'zero decal vertices off-road', off);

/* crosswalk quads identified by atlas tile u in [0.8, 1]:
   south leg (bearing 0) quad must span x (across road) ~16.4 m
   and z (along travel) exactly the 2.4 m band at z ~14.8 —
   ladder bars in the texture run along v = travel direction */
{
  const quads = [];
  for (let i = 0; i < uv.length; i += 12)
    if (uv[i] >= 0.8) {
      const xs = [], zs = [];
      for (let k = 0; k < 6; k++) {
        xs.push(pos[(i / 2 + k) * 3]); zs.push(pos[(i / 2 + k) * 3 + 2]);
      }
      quads.push({ x0: Math.min(...xs), x1: Math.max(...xs),
                   z0: Math.min(...zs), z1: Math.max(...zs) });
    }
  ok(quads.length === 4, '4 crosswalk quads in geometry', quads.length);
  const south = quads.find(q => q.z0 > 10);
  ok(south && Math.abs((south.z1 - south.z0) - 2.4) < 0.01,
     'south crosswalk depth 2.4 m along travel', south && (south.z1 - south.z0));
  ok(south && (south.x1 - south.x0) > 13,
     'south crosswalk spans across the road', south && (south.x1 - south.x0));
  ok(south && Math.abs((south.z0 + south.z1) / 2 - 14.8) < 0.01,
     'south crosswalk centred 14.8 m out');
  const east = quads.find(q => q.x0 > 10);
  ok(east && Math.abs((east.x1 - east.x0) - 2.4) < 0.01,
     'east crosswalk depth 2.4 m along its travel axis (rotated)');
}
ok(lm.counts.linkDecals >= 0 && 'linkMetres' in lm.counts,
   'link paint counters present (real links mostly off fake deck)');
const rp = createRoadPatches({ signals, ground });
console.log('patches', rp.counts);
ok(rp.counts.cells > 200, 'patch cells built', rp.counts.cells);
ok(rp.counts.filledCorners > 0, 'hole corners filled/welded', rp.counts.filledCorners);
const pp = rp.mesh.geometry.attrs.position.array;
let patchY = true;
for (let i = 0; i < pp.length; i += 3) {
  ground.index.raycastDown(pp[i], pp[i + 2], 99, hit);
  if (hit.hit && pp[i + 1] > hit.y - 0.025) patchY = false;
}
ok(patchY, 'patches sit under deck (no step/snag)');
/* Rev 24: shared asphalt material is cloned (offset must not leak),
   patch UVs are world-space at the road 4 m tile */
const sharedMat = { name: 'road:asphalt',
  clone() { return { ...this, cloned: true }; } };
const rpMat = createRoadPatches({ signals, ground, material: sharedMat });
ok(rpMat.mesh.material.cloned === true, 'patch material cloned from shared asphalt');
ok(sharedMat.polygonOffset === undefined, 'shared asphalt material untouched');
const puv = rpMat.mesh.geometry.attrs.uv.array;
const ppos = rpMat.mesh.geometry.attrs.position.array;
let uvWorld = puv.length === ppos.length / 3 * 2;
for (let i = 0; i < ppos.length; i += 3)
  if (Math.abs(puv[i / 3 * 2] - ppos[i] / 4) > 1e-6 ||
      Math.abs(puv[i / 3 * 2 + 1] - ppos[i + 2] / 4) > 1e-6) uvWorld = false;
ok(uvWorld, 'patch UVs = world/4 (road tile, texture matches)');
/* Rev 24: step edge — pad 0.10 over lane inside junction; patch must
   never sheet above the lower lane (Rev 23 grey ramp skirt) */
const stepGround = { index: { raycastDown(x, z, refY, out) {
  const on = Math.abs(x) < 14 || Math.abs(z) < 14;
  out.hit = on; out.tag = 'road';
  out.y = (Math.abs(x) < 8 && Math.abs(z) < 8) ? 2.10 : 2.0; /* pad slab */
  return out;
} } };
const rpStep = createRoadPatches({ signals, ground: stepGround });
const sp = rpStep.mesh.geometry.attrs.position.array;
let aboveLane = 0;
for (let i = 0; i < sp.length; i += 3) {
  const onLane = !(Math.abs(sp[i]) < 8 && Math.abs(sp[i + 2]) < 8);
  if (onLane && sp[i + 1] > 2.0 - 0.005) aboveLane++;
}
ok(rpStep.counts.stepCells > 0, 'step cells detected', rpStep.counts.stepCells);
ok(aboveLane === 0, 'no patch vertex above lower lane at pad step', aboveLane);
/* fallback without ground: markings build, patches empty */
const lm2 = createLaneMarkings({ signals, deckAt: () => 2 });
ok(lm2.counts.decals > 0 && !lm2.counts.exact, 'deckAt fallback builds');
const rp2 = createRoadPatches({ signals });
ok(rp2.triangles === 0, 'no patches without exact index');
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
