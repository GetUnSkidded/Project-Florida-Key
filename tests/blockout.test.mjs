/* Grey building blockout placement (Rev 26 refactor: island
   edge, sidewalks, driveways, parking).
   Run: node tests/blockout.test.mjs (artifact root, after merge;
   staging overlay mirrors js/ layout). */
globalThis.THREE = {
  Color: class { copy() { return this; } lerp() { return this; } },
  MeshStandardMaterial: class { constructor(o) { Object.assign(this, o || {}); } },
  Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } }
};
const terrain = await import('../js/systems/terrain.js');
const { TRAFFIC_INTERSECTIONS } = await import('../js/data/trafficData.js');
const { generateBlockout, blockoutColliders, buildingCorners, zoneAt,
        obbOverlap } = await import('../js/systems/blockoutPlacement.js');

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
const deps = {
  distToRoad: terrain.distToRoad, deckAt: terrain.deckAt,
  terrainHeight: terrain.terrainHeight,
  intersections: TRAFFIC_INTERSECTIONS.map(r => ({ x: r[0], z: r[1] }))
};
const t0 = Date.now();
const a = generateBlockout(deps);
const genMs = Date.now() - t0;
const b = generateBlockout(deps);
const B = a.buildings, SW = a.sitework;
console.log('counts', JSON.stringify(a.counts), 'genMs', genMs);
ok(B.length > 700 && B.length < 1100, 'congested count 700-1100 (access land reserved)', B.length);
ok(genMs < 4000, 'generation < 4 s', genMs);
ok(a.counts.byZone['C-1'] > 100, 'downtown dense >100', a.counts.byZone['C-1']);
ok(a.counts.byZone['R-B'] > 60, 'beachfront dense >60', a.counts.byZone['R-B']);
ok(JSON.stringify(B) === JSON.stringify(b.buildings), 'deterministic (seeded)');
ok(!a.counts.byZone['P-1'], 'conservation P-1 empty');
['C-1','MU','R-B','M-1','I-1','CV','R-1','R-2'].forEach(z =>
  ok(a.counts.byZone[z] > 10, 'zone populated ' + z, a.counts.byZone[z]));
ok(a.counts.byType['gas-station'] === 2, 'two gas stations');
ok(a.counts.byType['water-tower'] === 1, 'water tower landmark');
ok(a.counts.byType['town-hall'] === 1, 'town hall landmark');

/* island edge: footprint + 3 m margin sampled every 2 m must
   stay on usable land (Rev 25 audit: 43-86 buildings failed the
   0.45 m beach line at 2-4 m margin, 253 at 0.85 m/2 m) */
function sampleMin(bd, grow) {
  let min = 1e9;
  const fx = Math.sin(bd.angle), fz = Math.cos(bd.angle), rx = fz, rz = -fx;
  for (let u = -bd.w / 2 - grow; u <= bd.w / 2 + grow; u += 2)
    for (let v = -bd.d / 2 - grow; v <= bd.d / 2 + grow; v += 2)
      min = Math.min(min, terrain.terrainHeight(bd.x + rx * u + fx * v,
                                                bd.z + rz * u + fz * v));
  for (const [x, z] of buildingCorners(bd, grow))
    min = Math.min(min, terrain.terrainHeight(x, z));
  return min;
}
let hanging = 0, beach = 0, offRoad = 0, onDeck = 0, nearJunction = 0,
    floating = 0;
for (const bd of B) {
  if (sampleMin(bd, 3) < 0.6) hanging++;
  if (sampleMin(bd, 0) < 0.6) beach++;
  for (const [x, z] of buildingCorners(bd, 0)) {
    if (terrain.distToRoad(x, z) < 3) offRoad++;
    if (terrain.deckAt(x, z) !== null) onDeck++;
  }
  for (const it of deps.intersections)
    if (Math.hypot(bd.x - it.x, bd.z - it.z) < 27) nearJunction++;
  const lo = Math.min(...buildingCorners(bd, 0)
    .map(([x, z]) => terrain.terrainHeight(x, z)));
  if (bd.baseY > lo) floating++;
}
ok(hanging === 0, 'coast audit: 0 hanging (footprint+3m margin >= 0.6m)', hanging);
ok(beach === 0, 'no footprint on beach/water', beach);
ok(offRoad === 0, 'no corner within 3 m of road cells (sidewalk band)', offRoad);
ok(onDeck === 0, 'no corner on road deck', onDeck);
ok(nearJunction === 0, 'junction sightlines clear (>=27 m)', nearJunction);
ok(floating === 0, 'no floating bases', floating);

/* access: every building has a reserved corridor to a road,
   never blocked by another building */
ok(B.every(x => x.access && x.access.entryX !== undefined),
   'every building has access anchor');
const res = B.filter(x => ['house','duplex','cottage'].includes(x.type));
ok(res.every(x => x.access.kind === 'driveway'),
   'every house/duplex/cottage has a driveway', res.length);
ok(a.counts.driveways > 300, 'driveway slabs >300', a.counts.driveways);
ok(a.counts.sidewalks > 350, 'sidewalk strips >350', a.counts.sidewalks);
ok(a.counts.parkingLots > 20, 'parking lots >20', a.counts.parkingLots);
ok(a.counts.parkingPads > 120, 'front parking pads >120', a.counts.parkingPads);
let blocked = 0;
for (const bd of B)
  for (const n of B)
    if (n !== bd && n.type !== 'parking' && obbOverlap(bd.access, n, 0)) {
      blocked++; break;
    }
ok(blocked === 0, 'no access corridor blocked by a building', blocked);
const entryDist = B.map(x => terrain.distToRoad(x.access.entryX, x.access.entryZ))
  .sort((p, q) => p - q);
ok(entryDist[Math.floor(B.length * 0.9)] < 8,
   '90% of access entries reach road edge (<8m)',
   entryDist[Math.floor(B.length * 0.9)].toFixed(1));
/* front setback: front-row facades leave sidewalk + yard/pad */
const frontRow = B.filter(x => x.access.frontDist <= 16);
ok(frontRow.length > 300 &&
   frontRow.every(x => x.access.frontDist >= 2.5),
   'front-row setback >= sidewalk band (2.5m min, diagonal roads)', frontRow.length);
ok(SW.length > 1200 && SW.every(w => w.y1 > w.y0 && w.buildingId),
   'sitework slabs well-formed', SW.length);

const heights = B.filter(x => x.type !== 'parking').map(x => x.h);
ok(Math.max(...heights) <= 24, 'max height <= 24 m (water tower)');
const hotels = B.filter(x => x.type === 'hotel');
ok(hotels.every(x => x.h >= 11.9 && x.h <= 20.1), 'hotels 12-20 m');
const houses = B.filter(x => x.type === 'house');
ok(houses.length > 120 && houses.every(x => x.h <= 7.1), 'houses low + many');
const colliders = blockoutColliders(B);
ok(colliders.length === a.counts.colliders, 'collider count matches (sitework none)');
ok(colliders.every(c => c.kind === 'box' && c.tag === 'building' &&
  c.y1 > c.y0 && c.ha > 0 && c.hb > 0), 'colliders well-formed building boxes');
ok(zoneAt(120, 470).code === 'C-1', 'zone lookup downtown');
ok(zoneAt(-380, -100).code === 'P-1', 'zone lookup conservation');
console.log(`\nblockout: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
