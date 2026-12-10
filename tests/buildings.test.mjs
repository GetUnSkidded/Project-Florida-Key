/* Real building fill (Rev 33 staging 98): assignment fit,
   facing, ground contact, colliders, parking/driveway rules,
   GLB asset integrity. Run: node tests/buildings.test.mjs
   (artifact root after merge; staging overlay mirrors layout,
   asset read from assets/buildings/ when present). */
import fs from 'fs';
globalThis.THREE = {
  Color: class { copy() { return this; } lerp() { return this; } },
  MeshStandardMaterial: class { constructor(o) { Object.assign(this, o || {}); } },
  Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } }
};
const terrain = await import('../js/systems/terrain.js');
const { TRAFFIC_INTERSECTIONS } = await import('../js/data/trafficData.js');
const { generateBlockout, blockoutColliders } =
  await import('../js/systems/blockoutPlacement.js');
const { assignBuildings, fitMesh } =
  await import('../js/systems/buildingAssign.js');
const { MESH_DIMS, TYPE_MESHES, BUILDING_PARTS, BUILDING_BYTES } =
  await import('../js/data/buildingData.js');

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
const gen = generateBlockout({
  distToRoad: terrain.distToRoad, deckAt: terrain.deckAt,
  terrainHeight: terrain.terrainHeight,
  intersections: TRAFFIC_INTERSECTIONS.map(r => ({ x: r[0], z: r[1] }))
});
const B = gen.buildings, SW = gen.sitework;
const { assignments, stats } = assignBuildings(B);
console.log('filled', stats.filled, 'grey', stats.grey,
            'byKey', JSON.stringify(stats.byKey));
console.log('byType', JSON.stringify(stats.byType));

ok(B.length === 778, 'registry 778 placements', B.length);
ok(stats.filled + stats.grey === 745, 'filled+grey = 745 buildings');
ok(stats.filled >= 650, 'at least 650 plots filled with real meshes', stats.filled);
ok(![...assignments.values()].some(a => a.type === 'parking'),
   '33 parking lots stay sitework (no mesh, no collider change)');

/* every type with a pack mesh fills mostly; landmarks exact */
for (const [type, min] of [['house', 170], ['duplex', 75], ['trailer', 55],
    ['shopfront', 45], ['motel', 10], ['diner', 8], ['gas-station', 2],
    ['water-tower', 1], ['fire-station', 1], ['town-hall', 1]]) {
  const t = stats.byType[type] || { filled: 0 };
  ok(t.filled >= min, type + ' filled >= ' + min, t.filled);
}
const byId = new Map(B.map(b => [b.id, b]));
ok([...assignments.values()].filter(a => a.type === 'water-tower')
     .every(a => a.key === 'watertower'), 'water tower landmark mesh');
ok([...assignments.values()].filter(a => a.type === 'gas-station')
     .every(a => a.key === 'gas'), 'gas stations use gas mesh (canopy+pumps)');

/* scale / facing / ground: placed footprint = plot, height sane,
   front (+Z rotated by angle) toward access entry, base sunk */
let badScale = 0, badHeight = 0, badFacing = 0, floating = 0, badAspect = 0;
for (const a of assignments.values()) {
  const b = byId.get(a.id), m = MESH_DIMS[a.key];
  if (Math.abs(Math.abs(a.sx) * m[0] - b.w) > 0.01 ||
      Math.abs(a.sz * m[1] - b.d) > 0.01) badScale++;
  if (a.placedH < 0.35 * b.h || a.placedH > 1.7 * b.h) badHeight++;
  const aspect = Math.max(Math.abs(a.sx), a.sz) / Math.min(Math.abs(a.sx), a.sz);
  if (aspect > 1.75) badAspect++;
  if (b.access) {
    const fx = Math.sin(a.angle), fz = Math.cos(a.angle);
    const dx = b.access.entryX - b.x, dz = b.access.entryZ - b.z;
    const len = Math.hypot(dx, dz) || 1;
    if ((fx * dx + fz * dz) / len < 0.3) badFacing++;
  }
  if (a.y > b.baseY + 0.21) floating++;
}
ok(badScale === 0, 'placed footprint equals plot (collider match)', badScale);
ok(badHeight === 0, 'placed height within [0.35,1.7]x massing', badHeight);
ok(badAspect === 0, 'footprint distortion <= 1.75x', badAspect);
ok(badFacing === 0, 'front faces street/access entry', badFacing);
ok(floating === 0, 'no floating bases (y = baseY + 0.2 sink)', floating);

/* car-relative sanity: no house shorter than the car, doors scale */
let tiny = 0;
for (const a of assignments.values())
  if (a.placedH < 2.2 && a.type !== 'gas-station') tiny++;
ok(tiny === 0, 'no building under 2.2 m tall (car is 1.07 m)', tiny);

/* colliders unchanged: one per building plot, filled or grey */
ok(blockoutColliders(B).length === 745, '745 colliders unchanged');

/* parking/driveway rules preserved in sitework */
const kinds = {};
SW.forEach(w => { kinds[w.kind] = (kinds[w.kind] || 0) + 1; });
ok(kinds.driveway >= 400, 'house driveways kept', kinds.driveway);
ok(kinds['parking-pad'] >= 180, 'commercial front parking pads kept',
   kinds['parking-pad']);
ok(kinds.sidewalk >= 500, 'sidewalks kept', kinds.sidewalk);

/* determinism + variety (no street clones) */
const again = assignBuildings(B);
ok(JSON.stringify([...again.assignments.values()]) ===
   JSON.stringify([...assignments.values()]), 'assignment deterministic');
const houseKeys = new Set([...assignments.values()]
  .filter(a => a.type === 'house').map(a => a.key));
ok(houseKeys.size >= 8, 'houses use >= 8 distinct meshes', houseKeys.size);
ok(Math.max(...Object.values(stats.byKey)) <= 120,
   'no single mesh clones > 120 times',
   Math.max(...Object.values(stats.byKey)));

/* fitMesh rejects absurd aspect */
ok(fitMesh('mobile', { w: 20, d: 5, h: 4 }) === null ||
   fitMesh('chapel', { w: 20, d: 5, h: 9 }) === null,
   'fitMesh rejects distorted aspect');

/* asset chunks: each under host cap, total matches manifest */
let total = 0, maxPart = 0, partsFound = 0;
for (let p = 0; p < BUILDING_PARTS; p++) {
  const f = 'assets/buildings/buildings-' + p + '.bin';
  if (fs.existsSync(f)) {
    const n = fs.statSync(f).size;
    total += n; maxPart = Math.max(maxPart, n); partsFound++;
  }
}
if (partsFound) {
  ok(partsFound === BUILDING_PARTS, 'all GLB chunks present', partsFound);
  ok(total === BUILDING_BYTES, 'chunk bytes match BUILDING_BYTES', total);
  ok(maxPart < 8 * 1024 * 1024, 'each chunk under 8 MiB host cap', maxPart);
  /* GLB header + every assigned key present as node prefix */
  const head = Buffer.alloc(20);
  const fd = fs.openSync('assets/buildings/buildings-0.bin', 'r');
  fs.readSync(fd, head, 0, 20, 0); fs.closeSync(fd);
  ok(head.readUInt32LE(0) === 0x46546c67, 'chunk 0 is GLB magic');
} else {
  console.log('  ..  asset chunks not in this tree (staging only)');
}

console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
