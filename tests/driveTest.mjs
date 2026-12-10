/* Whole-map drive test — SHIPPED modules + REAL model data.
   Parses map-source.glb in Node, builds the real raycast ground
   index + real colliders with the shipped builders, then drives
   the shipped vehiclePhysics/suspension with a road-following
   controller over scripted routes. Run from artifact root:
   node /tmp/drive-test.mjs */
import fs from 'node:fs';

/* minimal THREE stub: terrain.js/textures.js touch THREE at
   module top (Color / MeshStandardMaterial) but the functions we
   use (deckAt, terrainHeight, groundSampler) are pure math. */
globalThis.THREE = {
  Color: class { constructor(h){ this.h=h; } copy(){ return this; } lerp(){ return this; } },
  MeshStandardMaterial: class { constructor(o){ Object.assign(this, o||{}); } },
  Vector3: class { constructor(x,y,z){ this.x=x; this.y=y; this.z=z; } clone(){ return new THREE.Vector3(this.x,this.y,this.z); } },
};

const ROOT = process.cwd() + '/';
const buf = fs.readFileSync(ROOT + 'map-source.glb');
const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not GLB');
const jsonLen = dv.getUint32(12, true);
let jsonText = new TextDecoder().decode(new Uint8Array(buf.buffer, buf.byteOffset + 20, jsonLen));
while (jsonText.length && jsonText.charCodeAt(jsonText.length - 1) <= 32) jsonText = jsonText.slice(0, -1);
const json = JSON.parse(jsonText);
const binOff = 20 + jsonLen + 8;
const bin = new Uint8Array(buf.buffer, buf.byteOffset + binOff, dv.getUint32(20 + jsonLen, true));
function accessorData(ai){
  const acc = json.accessors[ai], bv = json.bufferViews[acc.bufferView];
  const start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const comp = {5126:[Float32Array,4],5125:[Uint32Array,4],5123:[Uint16Array,2],5121:[Uint8Array,1]}[acc.componentType];
  const ncomp = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[acc.type];
  const slice = bin.slice(start, start + comp[1] * ncomp * acc.count);
  return new comp[0](slice.buffer, 0, acc.count * ncomp);
}
const parts = json.meshes.map((mesh, mi) => {
  const prim = mesh.primitives[0];
  const pos = accessorData(prim.attributes.POSITION);
  const idx = prim.indices !== undefined ? accessorData(prim.indices) : null;
  return { name: mesh.name || ('mesh' + mi), texture: null,
    geometry: { attributes: { position: { array: pos, count: pos.length / 3 } },
                index: idx ? { array: idx, count: idx.length } : null } };
});
console.log('GLB parts:', parts.map(p => p.name).join(', '));

const { deckAt, distToRoad, terrainHeight } = await import(ROOT + 'js/systems/terrain.js');
const { GRID } = await import(ROOT + 'js/data/roadGrid.js');
const { MODEL_SCALE, MODEL_LIFT, CAR_DIMENSIONS } = await import(ROOT + 'js/core/config.js');
const { createGroundSampler } = await import(ROOT + 'js/systems/groundSampler.js');
const { buildGroundIndex, createRaycastGround } = await import(ROOT + 'js/systems/groundRaycast.js');
const { buildColliders } = await import(ROOT + 'js/systems/colliderBuilder.js');
const { createVehiclePhysics } = await import(ROOT + 'js/systems/vehiclePhysics.js');

const fallback = createGroundSampler({ deckAt, distToRoad, terrainHeight }, { grid: GRID, modelScale: MODEL_SCALE });
const deckHeightAtModel = (mx, mz) => { const d = deckAt(mx * MODEL_SCALE, mz * MODEL_SCALE); return d === null ? null : (d - MODEL_LIFT) / MODEL_SCALE; };

console.log('building ground index…');
let t0 = Date.now();
const gi = buildGroundIndex(parts, { scale: MODEL_SCALE, lift: MODEL_LIFT });
console.log('ground index', gi.stats, ((Date.now() - t0) / 1000).toFixed(1) + 's');
const ground = createRaycastGround({ index: gi, fallback });

console.log('building colliders WITHOUT deck filter (before)…');
t0 = Date.now();
const before = buildColliders(parts, { scale: MODEL_SCALE, lift: MODEL_LIFT });
console.log('before byTag', before.stats.byTag, 'total', before.stats.colliders, ((Date.now() - t0) / 1000).toFixed(1) + 's');
console.log('building colliders WITH deck filter (after, shipped wiring)…');
t0 = Date.now();
const after = buildColliders(parts, { scale: MODEL_SCALE, lift: MODEL_LIFT, deckHeightAtModel });
console.log('after byTag', after.stats.byTag, 'total', after.stats.colliders, 'unknownParts', after.stats.unknownParts, ((Date.now() - t0) / 1000).toFixed(1) + 's');

/* ---------- driving ---------- */
const SPAWN = { x: -262.5, z: 632.5, heading: Math.PI / 2 };
function newCar(spawn){
  const p = createVehiclePhysics({ ground, dimensions: CAR_DIMENSIONS, spawn });
  p.setWorld(after.world);
  return p;
}
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
function metrics(p){
  return { stuckRun: 0, maxStuck: 0, maxResid: 0, dist: 0, lastX: p.state.x, lastZ: p.state.z, airborne: 0, age: 0 };
}
function track(p, m, input){
  const s = p.state; m.age += 1 / 60; m.maxY = Math.max(m.maxY || 0, s.y);
  m.dist += Math.hypot(s.x - m.lastX, s.z - m.lastZ); m.lastX = s.x; m.lastZ = s.z;
  const sp = Math.hypot(s.vx, s.vz);
  if ((input.throttle > 0 || input._reverseIntent) && s.grounded && sp < 0.4) m.stuckRun += 1 / 60; else m.stuckRun = 0;
  m.maxStuck = Math.max(m.maxStuck, m.stuckRun);
  const info = p.getSuspensionInfo();
  if (info && s.grounded && info.contactCount >= 3){ m.maxResid = Math.max(m.maxResid, info.maxResidual);
    if (info.surface === 'road' || info.surface === 'pavement') m.maxResidRoad = Math.max(m.maxResidRoad || 0, info.maxResidual);
    for (let wi = 0; wi < 4; wi++) m.maxOff = Math.max(m.maxOff || 0, Math.abs(info.wheelOffsets[wi]));
    if (info.maxResidual > 0.04 && m.age > 1){ (m.residEvents = m.residEvents || []).push({ x: +s.x.toFixed(0), z: +s.z.toFixed(0), res: +info.maxResidual.toFixed(3), surf: info.surface, cc: info.contactCount, wy: info.wheelY.map(v => +v.toFixed(2)) }); } }
  if (!s.grounded) m.airborne += 1 / 60;
}
const POLES = after.world.colliders.filter(c => c.tag === 'pole').map(c => ({ x: c.x, z: c.z }));
function clearLane(zc, xMin, xMax){
  let bestZ = zc, bestD = 1e9;
  for (let z = zc - 9; z <= zc + 9; z += 0.5){
    let bad = false;
    for (const q of POLES){ if (q.x > xMin && q.x < xMax && Math.abs(q.z - z) < 3.4){ bad = true; break; } }
    if (!bad && Math.abs(z - zc) < bestD){ bestD = Math.abs(z - zc); bestZ = z; }
  }
  return bestZ;
}
function nearPole(x, z, r){
  for (const q of POLES){ const dx = q.x - x, dz = q.z - z; if (dx * dx + dz * dz < r * r) return true; }
  return false;
}
/* Road-following controller: fan of look-ahead points, prefer
   on-deck points with the smallest heading change; steer around
   pole colliders like a driver would. If wedged (speed~0 with
   input for >1.2 s), recover: reverse with opposite lock, the
   way a human unwedges from a pole/kerb. */
function roadInput(p){
  const s = p.state;
  const sp = Math.hypot(s.vx, s.vz);
  if (p._recT === undefined) p._recT = 0; if (p._stuckT === undefined) p._stuckT = 0;
  if (p._recT > 0){
    p._recT -= 1 / 60;
    return { throttle: 0, brake: 1, steer: p._recSteer || 0, handbrake: false, _reverseIntent: true };
  }
  if (sp < 0.4 && s.grounded) p._stuckT += 1 / 60; else p._stuckT = 0;
  let best = null, bestScore = -1e9, bestDa = 0;
  for (let da = -1.1; da <= 1.101; da += 0.1375){
    const a = s.heading + da, tx = s.x + Math.sin(a) * 15, tz = s.z + Math.cos(a) * 15;
    const d = deckAt(tx, tz), dr = distToRoad(tx, tz);
    let score = -Math.abs(da) * 2.2 - dr * 0.06;
    if (d !== null) score += 3;
    else { const gs = ground.sample(tx, tz, s.y, {}); if (gs.rayHit) score += 3; }
    if (nearPole(tx, tz, 3.2)) score -= 2.5;
    if (nearPole(s.x + Math.sin(a) * 7, s.z + Math.cos(a) * 7, 2.2)) score -= 2.0;
    if (score > bestScore){ bestScore = score; best = { tx, tz }; bestDa = da; }
  }
  if (p._stuckT > 1.2){ p._recT = 1.1; p._recSteer = bestDa > 0 ? -1 : 1; p._stuckT = 0; p._recoveries = (p._recoveries || 0) + 1;
    return { throttle: 0, brake: 1, steer: p._recSteer, handbrake: false }; }
  const want = Math.atan2(best.tx - s.x, best.tz - s.z);
  const err = wrap(want - s.heading);
  return { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, err * 2.4)), handbrake: false, _err: err };
}
function driveFor(p, secs, controller, m, onSecond){
  let prevDeck = null, intersections = 0;
  for (let t = 0; t < secs; t += 1 / 60){
    const input = controller(p, t);
    p.step(1 / 60, input);
    track(p, m, input);
    if (onSecond && Math.abs(t % 1) < 1 / 120) onSecond(p, t);
    /* intersection proxy: deck present in all 4 cardinal dirs 6 m out */
    if (Math.abs(t % 0.5) < 1 / 120){
      const s = p.state;
      if (deckAt(s.x, s.z) !== null && deckAt(s.x + 6, s.z) !== null && deckAt(s.x - 6, s.z) !== null && deckAt(s.x, s.z + 6) !== null && deckAt(s.x, s.z - 6) !== null){
        const key = Math.round(s.x / 18) + ',' + Math.round(s.z / 18);
        if (key !== prevDeck){ intersections++; prevDeck = key; }
      }
    }
  }
  return intersections;
}
const results = [];
function report(name, m, extra){
  const pass = m.maxStuck < 1.5 && m.maxResid < 0.04;
  results.push({ name, dist: +m.dist.toFixed(0), maxStuck: +m.maxStuck.toFixed(2), tyreGapCm: +(m.maxResid * 100).toFixed(1), suspTravelCm: +((m.maxOff || 0) * 100).toFixed(1), airborneS: +m.airborne.toFixed(1), pass, extra: extra || '' });
}

/* Route 1 — long network drive from spawn (perimeter-ish loop) */
{
  const p = newCar(SPAWN), m = metrics(p);
  const inter = driveFor(p, 300, roadInput, m);
  report('Long network drive from spawn (5 min, road-following)', m, 'intersections~' + inter + ', end x' + p.state.x.toFixed(0) + ' z' + p.state.z.toFixed(0) + ', recoveries ' + (p._recoveries || 0) + ', onRoadGap ' + ((m.maxResidRoad || 0) * 100).toFixed(1) + 'cm');
  if (m.residEvents) { const seen = {}; let shown = 0; for (const e of m.residEvents){ const k = Math.round(e.x / 25) + ',' + Math.round(e.z / 25); if (seen[k]) continue; seen[k] = 1; if (shown++ < 14) console.log('  resid>', e); } console.log('  resid events total', m.residEvents.length); }
}
/* Bridge routes — profiled on the COMBINED ground (raycast +
   baked-grid fallback, exactly what the wheels feel). The span
   runs E-W at z~112: ground road 1.6 m at x~-140, ramp up the
   N-S causeway junction, crest plateau 13.8 m at x 30..70,
   descent east to ~8.4 m. No road exists beneath the span
   (two-level scan found none) — the under-bridge route drives
   the terrain/water gap between the supports. */
function groundY(x, z, refY){ const s = ground.sample(x, z, refY, {}); return s.y; }
/* Waypoint driver with the same unwedge recovery. Waypoints are
   on road centres; lane offset avoids median light poles. */
function waypointDriver(wps){
  let wi = 0;
  return function(pp){
    const s = pp.state;
    while (wi < wps.length - 1 && Math.hypot(wps[wi][0] - s.x, wps[wi][1] - s.z) < 13) wi++;
    const wp = wps[wi];
    const want = Math.atan2(wp[0] - s.x, wp[1] - s.z);
    const err = wrap(want - s.heading);
    const sp = Math.hypot(s.vx, s.vz);
    if (pp._recT === undefined) pp._recT = 0; if (pp._stuckT === undefined) pp._stuckT = 0;
    if (pp._recT > 0){ pp._recT -= 1 / 60; return { throttle: 0, brake: 1, steer: pp._recSteer || 1, handbrake: false, _reverseIntent: true }; }
    if (sp < 0.4 && s.grounded) pp._stuckT += 1 / 60; else pp._stuckT = 0;
    if (pp._stuckT > 1.2){ pp._recT = 1.1; pp._recSteer = err > 0 ? -1 : 1; pp._stuckT = 0; pp._recoveries = (pp._recoveries || 0) + 1; return { throttle: 0, brake: 1, steer: pp._recSteer, handbrake: false, _reverseIntent: true }; }
    return { throttle: Math.abs(err) > 0.9 ? 0.35 : 1, brake: 0, steer: Math.max(-1, Math.min(1, err * 2.4)), handbrake: false };
  };
}
{
  const laneZ = clearLane(112, -60, 200);
  console.log('bridge clear lane z =', laneZ);
  /* climb: ground road south -> N-S causeway ramp -> junction ->
     E-W bridge -> crest -> east descent */
  const wps = [[-58, 262], [-60, 215], [-72, 160], [-80, 122], [-58, laneZ], [0, laneZ], [45, laneZ], [115, laneZ], [190, laneZ]];
  const p = newCar({ x: -58, z: 262, heading: Math.PI }), m = metrics(p);
  driveFor(p, 150, waypointDriver(wps), m); const maxY = m.maxY || 0;
  results.push({ name: 'Bridge climb + crest + descent (causeway approach)', dist: +m.dist.toFixed(0), maxStuck: +m.maxStuck.toFixed(2), tyreGapCm: +(m.maxResid * 100).toFixed(1), suspTravelCm: +((m.maxOff || 0) * 100).toFixed(1), airborneS: +m.airborne.toFixed(1), pass: m.maxStuck < 1.5 && maxY > 13 && p.state.x > 100, extra: 'maxY ' + maxY.toFixed(1) + ', end x ' + p.state.x.toFixed(0) + ' y ' + p.state.y.toFixed(1) + ', recoveries ' + (p._recoveries || 0) + ', onRoadGap ' + ((m.maxResidRoad || 0) * 100).toFixed(1) + 'cm' });
  /* mid-ramp stop -> restart (profile-walk spawn on the ramp) */
  let profY = 1.6, rampX = -20;
  for (let px = -140; px < 60; px += 3){ profY = groundY(px, 110, profY); if (profY > 10 && profY < 12){ rampX = px; break; } }
  const yMid = groundY(rampX, 110, 2);
  const p2 = newCar({ x: rampX, z: 110, heading: Math.PI / 2 }), m2 = metrics(p2);
  driveFor(p2, 3, () => ({ throttle: 0, brake: 1, steer: 0, handbrake: true }), m2);
  let maxY2 = 0;
  driveFor(p2, 40, roadInput, m2, (pp) => { maxY2 = Math.max(maxY2, pp.state.y); });
  results.push({ name: 'Bridge mid-ramp stop → restart uphill', dist: +m2.dist.toFixed(0), maxStuck: +m2.maxStuck.toFixed(2), tyreGapCm: +(m2.maxResid * 100).toFixed(1), suspTravelCm: +((m2.maxOff || 0) * 100).toFixed(1), airborneS: 0, pass: m2.maxStuck < 1.5 && maxY2 > 13.2, extra: 'spawn rampX ' + rampX + ' yMid ' + yMid.toFixed(1) + ' → crest ' + maxY2.toFixed(1) + ', recoveries ' + (p2._recoveries || 0) });
  if (m2.residEvents) console.log('  mid-ramp resid events:', m2.residEvents.slice(0, 5));
  /* reverse up the east descent in the clear lane */
  const p3 = newCar({ x: 170, z: laneZ, heading: Math.PI / 2 }), m3 = metrics(p3);
  const y0 = p3.state.y; let maxY3 = 0;
  driveFor(p3, 45, (pp) => { maxY3 = Math.max(maxY3, pp.state.y);
    const rear = pp.state.heading + Math.PI;
    const err = wrap(Math.atan2(40 - pp.state.x, laneZ - pp.state.z) - rear);
    return { throttle: 0, brake: 1, steer: Math.max(-1, Math.min(1, -err * 2.4)), handbrake: false, _reverseIntent: true }; }, m3);
  results.push({ name: 'Reverse up bridge descent to crest (clear lane)', dist: +m3.dist.toFixed(0), maxStuck: +m3.maxStuck.toFixed(2), tyreGapCm: +(m3.maxResid * 100).toFixed(1), suspTravelCm: +((m3.maxOff || 0) * 100).toFixed(1), airborneS: 0, pass: maxY3 > y0 + 3 && m3.maxStuck < 1.5, extra: 'y ' + y0.toFixed(1) + ' → ' + maxY3.toFixed(1) + ', end x ' + p3.state.x.toFixed(0) + ' z ' + p3.state.z.toFixed(0) });
  /* under-bridge: cross the gap beneath the span, south to north */
  const p4 = newCar({ x: 40, z: 185, heading: Math.PI }), m4 = metrics(p4);
  driveFor(p4, 45, waypointDriver([[40, 120], [40, 45]]), m4);
  results.push({ name: 'Under-bridge crossing (terrain/water gap beneath span)', dist: +m4.dist.toFixed(0), maxStuck: +m4.maxStuck.toFixed(2), tyreGapCm: +(m4.maxResid * 100).toFixed(1), suspTravelCm: +((m4.maxOff || 0) * 100).toFixed(1), airborneS: +m4.airborne.toFixed(1), pass: p4.state.z < 70, extra: 'end z ' + p4.state.z.toFixed(0) + ' (crossed z=112 span line), recoveries ' + (p4._recoveries || 0) });
}
/* Route — grass slope stop/restart */
{
  let spot = null;
  outer2: for (let x = -400; x <= 400; x += 6) for (let z = -700; z <= 700; z += 6){
    const h = terrainHeight(x, z);
    if (h > 3 && h < 6 && distToRoad(x, z) > 30){ spot = { x, z, h }; break outer2; }
  }
  console.log('grass spot', spot);
  if (spot){
    const p = newCar({ x: spot.x, z: spot.z, heading: 0 }), m = metrics(p);
    driveFor(p, 3, () => ({ throttle: 0, brake: 1, steer: 0, handbrake: true }), m);
    driveFor(p, 18, (pp) => { const want = Math.atan2(SPAWN.x - pp.state.x, SPAWN.z - pp.state.z); const err = wrap(want - pp.state.heading);
      const sp = Math.hypot(pp.state.vx, pp.state.vz);
      if (pp._recT === undefined) pp._recT = 0; if (pp._stuckT === undefined) pp._stuckT = 0;
      if (pp._recT > 0){ pp._recT -= 1 / 60; return { throttle: 0, brake: 1, steer: pp._recSteer || 1, handbrake: false, _reverseIntent: true }; }
      if (sp < 0.4 && pp.state.grounded) pp._stuckT += 1 / 60; else pp._stuckT = 0;
      if (pp._stuckT > 1.2){ pp._recT = 1.1; pp._recSteer = err > 0 ? -1 : 1; pp._stuckT = 0; pp._recoveries = (pp._recoveries || 0) + 1; return { throttle: 0, brake: 1, steer: pp._recSteer, handbrake: false }; }
      return { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, err * 2.4)), handbrake: false }; }, m);
    report('Grass slope stop → restart → drive to road', m, 'start h=' + spot.h.toFixed(1));
  }
}
/* Route — beach sand drive */
{
  let spot = null;
  outer3: for (let x = -400; x <= 400; x += 5) for (let z = -700; z <= 700; z += 5){
    const h = terrainHeight(x, z);
    if (h > 0.3 && h < 0.8 && distToRoad(x, z) > 18){ spot = { x, z, h }; break outer3; }
  }
  console.log('sand spot', spot);
  if (spot){
    const p = newCar({ x: spot.x, z: spot.z, heading: 0 }), m = metrics(p);
    driveFor(p, 15, (pp) => { const want = Math.atan2(SPAWN.x - pp.state.x, SPAWN.z - pp.state.z); const err = wrap(want - pp.state.heading); return { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, err * 2.4)), handbrake: false }; }, m);
    report('Beach sand drive toward road', m, 'start h=' + spot.h.toFixed(2) + ', surface=' + p.state.surface);
  }
}
/* Kerb mount on the real map: drive perpendicular off a road edge
   over the pavement boundary, slow then fast (fresh cars). */
for (const spd of ['slow', 'fast']){
  /* find a road-edge point: deck cell with non-deck 4 m to the east */
  let edge = null;
  outer4: for (let x = -400; x <= 400; x += 3) for (let z = -700; z <= 700; z += 3){
    if (deckAt(x, z) !== null && deckAt(x + 5, z) === null && distToRoad(x + 5, z) > 2 && distToRoad(x + 5, z) < 9){ edge = { x, z }; break outer4; }
  }
  if (edge){
    const p = newCar({ x: edge.x - 6, z: edge.z, heading: Math.PI / 2 }), m = metrics(p);
    if (spd === 'fast') driveFor(p, 2.2, () => ({ throttle: 1, brake: 0, steer: 0, handbrake: false }), m);
    driveFor(p, spd === 'slow' ? 16 : 8, () => ({ throttle: 1, brake: 0, steer: 0, handbrake: false }), m);
    results.push({ name: 'Road-edge / kerb exit (' + spd + ')', dist: +m.dist.toFixed(0), maxStuck: +m.maxStuck.toFixed(2), tyreGapCm: +(m.maxResid * 100).toFixed(1), suspTravelCm: +((m.maxOff || 0) * 100).toFixed(1), airborneS: +m.airborne.toFixed(1), pass: m.maxStuck < 2.5 && p.state.x > edge.x + 4, extra: 'crossed x ' + edge.x.toFixed(0) + ' → ' + p.state.x.toFixed(0) });
  }
}

console.log('\n=== DRIVE TEST RESULTS ===');
for (const r of results) console.log((r.pass ? 'PASS' : 'FAIL'), '|', r.name, '| dist', r.dist + 'm', '| maxStuck', r.maxStuck + 's', '| tyreGap', r.tyreGapCm + 'cm', '| suspTravel', (r.suspTravelCm ?? '-') + 'cm', '| airborne', r.airborneS + 's', '|', r.extra);
console.log('collider concrete before/after:', before.stats.byTag.concrete, '→', after.stats.byTag.concrete, '| total', before.stats.colliders, '→', after.stats.colliders);
