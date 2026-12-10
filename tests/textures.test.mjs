/* Texture/material regression (Rev34 staging 101): car atlas
   flipY, paint-normalised body textures, motelRetro/indFire
   correct pack textures (were parking-lot / security-booth),
   building normal maps wired. Run: node tests/textures.test.mjs */
import fs from 'fs';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
function glbJson(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len)));
}
const root = new URL('..', import.meta.url).pathname;

/* ---- buildings GLB: chunk integrity + material mapping ---- */
const { BUILDING_PARTS, BUILDING_BYTES } =
  await import('../js/data/buildingData.js');
let chunks = [];
for (let i = 0; i < BUILDING_PARTS; i++)
  chunks.push(fs.readFileSync(root + 'assets/buildings/buildings-' + i + '.bin'));
const bbuf = Buffer.concat(chunks);
ok(bbuf.length === BUILDING_BYTES, 'building chunks = BUILDING_BYTES',
   bbuf.length + ' vs ' + BUILDING_BYTES);
ok(chunks.every(c => c.length <= 5.4e6), 'each building chunk <= 5.4MB');
const bj = glbJson(bbuf);
const matName = p => bj.materials[p.material].name;
const primMats = key => bj.nodes
  .filter(n => n.name && n.name.split('__')[0] === key && n.mesh !== undefined)
  .flatMap(n => bj.meshes[n.mesh].primitives.map(matName));
ok(JSON.stringify(primMats('motelRetro').sort()) === JSON.stringify(
  ['motelRetro_Motel', 'motelRetro_Motel Roof', 'motelRetro_Motel Stairs']),
  'motelRetro uses Motel/Roof/Stairs textures (not Parking Lot)',
  primMats('motelRetro').join(','));
ok(primMats('indFire').includes('indFire_suburbanFireDept') &&
   primMats('indFire').includes('indFire_suburbanFireDeptDetails'),
   'indFire uses suburbanFireDept + Details (not security booth)',
   primMats('indFire').join(','));
ok(primMats('indSecurity').every(m => /secuirityBooth/.test(m)),
   'indSecurity keeps security-booth atlas');
for (const name of ['isl_SU_WALL_01', 'isl_SU_WALL_03', 'isl_SU_ROOF_01',
                    'chapel_Telha', 'police_PoliceStation_2K_PBR_Atlas']) {
  const m = bj.materials.find(m => m.name === name);
  ok(m && m.normalTexture !== undefined, name + ' has normalTexture');
}
ok(bj.materials.every(m => !m.pbrMetallicRoughness ||
   !m.pbrMetallicRoughness.baseColorTexture ||
   bj.textures[m.pbrMetallicRoughness.baseColorTexture.index]),
   'every building baseColorTexture resolves');
const imgNames = bj.images.map(i => i.name || '');
ok(!imgNames.some(n => /magenta|missing/i.test(n)), 'no missing/magenta images');

/* ---- cars GLB: per-model body/wheel/optics mapping ---- */
const cbuf = fs.readFileSync(root + 'assets/traffic-cars/cars.glb');
const cj = glbJson(cbuf);
const models = ['compact','coupe','hatchback','minivan','offroad',
                'pickup','sedan','sport','suv','wagon'];
for (const model of models) {
  const body = cj.materials.find(m => m.name === model + ':body');
  const tex = body && cj.textures[body.pbrMetallicRoughness.baseColorTexture.index];
  const img = tex && cj.images[tex.source];
  ok(img && img.name === model + '-body-normalized',
     model + ' body paint normalised texture', img && img.name);
  const wheel = cj.materials.find(m => m.name === model + ':wheel');
  const optics = cj.materials.find(m => m.name === model + ':optics');
  ok(wheel && optics &&
     wheel.pbrMetallicRoughness.baseColorTexture.index !==
     body.pbrMetallicRoughness.baseColorTexture.index,
     model + ' wheel/optics textures distinct from body');
}
ok(cbuf.length <= 5.4e6, 'cars.glb under host cap', cbuf.length);

/* ---- loader flipY behaviour (the Rev33 car bug) ---- */
const made = [];
globalThis.THREE = {
  SRGBColorSpace: 'srgb',
  RepeatWrapping: 1000,
  TextureLoader: class { load() { const t = {}; made.push(t); return t; } },
  BufferGeometry: class { setAttribute() {} setIndex() {} computeVertexNormals() {} },
  BufferAttribute: class { constructor(a, n) { this.array = a; this.itemSize = n; } },
  Color: class { constructor(r, g, b) { this.r = r; this.g = g; this.b = b; } },
  MeshStandardMaterial: class { constructor(o) { Object.assign(this, o || {}); } },
};
const { parseGLB } = await import('../js/systems/modelLoader.js');
made.length = 0;
const carParts = parseGLB(cbuf.buffer.slice(cbuf.byteOffset,
  cbuf.byteOffset + cbuf.byteLength), { flipY: false });
ok(made.length > 0 && made.every(t => t.flipY === false),
   'parseGLB flipY:false honoured (traffic cars)', made.length);
ok(carParts.some(p => p.material && p.material.endsWith(':body')),
   'parseGLB reports material name (SUV arch trim tint)');
made.length = 0;
parseGLB(cbuf.buffer.slice(cbuf.byteOffset, cbuf.byteOffset + cbuf.byteLength));
ok(made.every(t => t.flipY === true),
   'parseGLB default flipY:true preserved (map/signal kit)');

/* ---- buildingFill material wiring ---- */
const { parseBuildingGLB } = await import('../js/systems/buildingFill.js');
made.length = 0;
const prims = parseBuildingGLB(bbuf.buffer.slice(bbuf.byteOffset,
  bbuf.byteOffset + bbuf.byteLength));
const allMats = Object.values(prims).flat().map(p => p.material);
ok(allMats.some(m => m.normalMap), 'buildingFill wires normalMap');
ok(allMats.some(m => m.roughnessMap && m.metalnessMap),
   'buildingFill wires metallicRoughnessMap');
ok(made.every(t => t.flipY === false), 'building textures flipY:false');
ok(made.some(t => t.colorSpace === 'srgb') &&
   made.some(t => t.colorSpace === undefined),
   'base sRGB, normal/MR linear colour space');

console.log(`\ntextures: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
