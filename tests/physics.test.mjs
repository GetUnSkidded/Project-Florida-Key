/* Synthetic tests for the staged physics/collision modules.
   Run: node tests/physics.test.mjs   (from the staging folder) */
import assert from 'node:assert';
import { createGroundSampler } from '../js/systems/groundSampler.js';
import { createCollisionWorld } from '../js/systems/collision.js';
import { buildColliders, classifyPart } from '../js/systems/colliderBuilder.js';
import { createVehiclePhysics, inputFromKeys } from '../js/systems/vehiclePhysics.js';

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; console.log('ok -', msg); }
function near(a, b, eps, msg) { ok(Math.abs(a - b) <= eps, `${msg} (${a} ~= ${b})`); }

/* ---------- geometry helpers ---------- */
function boxGeo(cx, cy, cz, sx, sy, sz) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
  const v = [x0,y0,z0, x1,y0,z0, x1,y1,z0, x0,y1,z0, x0,y0,z1, x1,y0,z1, x1,y1,z1, x0,y1,z1];
  const idx = [0,1,2, 0,2,3, 4,6,5, 4,7,6, 0,4,5, 0,5,1, 1,5,6, 1,6,2, 2,6,7, 2,7,3, 3,7,4, 3,4,0];
  return { attributes: { position: { array: new Float32Array(v), count: 8 } },
           index: { array: new Uint32Array(idx), count: idx.length } };
}
function mergeGeos(geos) { /* concatenate indexed boxes into one part */
  let pos = [], idx = [], base = 0;
  for (const g of geos) {
    pos.push(...g.attributes.position.array);
    for (const i of g.index.array) idx.push(i + base);
    base += g.attributes.position.count;
  }
  return { attributes: { position: { array: new Float32Array(pos), count: base } },
           index: { array: new Uint32Array(idx), count: idx.length } };
}

/* ---------- ground sampler ---------- */
{
  // deck rises 0.01/m in x; cell centres every 5 m in world
  const s = createGroundSampler({
    deckAt: (x) => 1.73 + x * 0.01,
    distToRoad: () => 0,
    terrainHeight: () => 1.43
  });
  const a = s.sample(0, 0, 1.73, {}), b = s.sample(2.5, 0, 1.73, {});
  ok(b.y > a.y && b.y - a.y < 0.05, 'bilinear deck is smooth inside a cell');
  near(a.gradX, 0.01, 0.004, 'deck gradient recovered');
  ok(a.surface === 'road' && a.grip === 1, 'road surface classified');
}
{
  // bridge deck 12 m over terrain: on it with refY at deck, terrain under it
  const s = createGroundSampler({
    deckAt: () => 13.79, distToRoad: () => 0, terrainHeight: () => 1.43
  });
  near(s.sample(0, 0, 13.79, {}).y, 13.79, 0.01, 'on bridge deck');
  near(s.sample(0, 0, 1.43, {}).y, 1.43, 0.01, 'under bridge stays on terrain');
  const off = createGroundSampler({
    deckAt: () => 13.79, distToRoad: () => 4, terrainHeight: () => 1.43
  });
  near(off.sample(0, 0, 13.79, {}).y, 1.43, 0.01, 'bridge edge is a hard drop, no glide ramp');
}
{
  const s = createGroundSampler({
    deckAt: () => null, distToRoad: () => 100,
    terrainHeight: (x) => (x > 50 ? -2 : 2)
  });
  ok(s.sample(0, 0, 2, {}).surface === 'grass', 'grass classified off-road');
  ok(s.sample(100, 0, 2, {}).surface === 'water', 'water classified below sea level');
}

/* ---------- collider extraction ---------- */
const parts = [
  { name: 'TrafficLights', geometry: mergeGeos([
      boxGeo(0, 2.6, 0, 0.24, 5.0, 0.24),          // pole, deck 0.1 -> 5.1
      boxGeo(1.6, 4.9, 0, 3.2, 0.18, 0.18) ]) },  // arm overhead
  { name: 'Railing', geometry: boxGeo(0, 0.6, 6, 20, 1.0, 0.12) },
  { name: 'Pavement', geometry: boxGeo(0, 0.075, 3, 20, 0.15, 2) },
  { name: 'BridgeSupport', geometry: boxGeo(20, 0, 0, 2, 10, 2) },
  { name: 'Asphalt', geometry: boxGeo(0, 0.05, 0, 40, 0.1, 12) },
  { name: 'MysteryPart', geometry: boxGeo(-20, 1, 0, 1, 2, 1) }
];
const built = buildColliders(parts, { scale: 1, lift: 0, deckHeightAtModel: () => 0.1 });
console.log('builder stats:', JSON.stringify(built.stats.byTag), 'samples', built.stats.samples);
ok(classifyPart('TrafficLights_White') === 'furniture', 'original node name classified');
ok(classifyPart('Pavement_Side') === 'pavement', 'pavement alias classified');
const poles = built.colliders.filter(c => c.tag === 'pole');
ok(poles.length === 1 && Math.abs(poles[0].x) < 0.3 && Math.abs(poles[0].z) < 0.3,
   'street-light pole extracted as one circle');
ok(poles[0].r > 0.12 && poles[0].r < 0.6, 'pole radius sane: ' + poles[0].r.toFixed(2));
ok(built.colliders.some(c => c.tag === 'railing'), 'railing colliders built');
ok(built.colliders.some(c => c.tag === 'kerb' && c.step > 0), 'pavement kerb colliders built');
ok(built.colliders.some(c => c.tag === 'support'), 'bridge support colliders built');
ok(built.stats.unknownParts.includes('MysteryPart'), 'unknown part reported, not collided');
const dims = { halfWidth: 0.7, halfLength: 1.73, height: 1.09 };
ok(built.world.collideCar({ x: 0, z: -1.2, y: 0.1, heading: 0 }, dims).length > 0,
   'car overlapping pole registers contact');
ok(built.world.collideCar({ x: 2.6, z: 0, y: 0.1, heading: 0 }, dims).length === 0,
   'overhead lamp arm does not block');
ok(built.world.collideCar({ x: 0, z: 4.6, y: 0.1, heading: 0 }, dims)
     .some(c => c.collider.tag === 'railing'), 'railing blocks at deck level');
ok(built.world.collideCar({ x: 0, z: 4.6, y: -3, heading: 0 }, dims)
     .every(c => c.collider.tag !== 'railing'), 'railing does not block underneath');

/* parametric width: 1.39 m car fits a 1.6 m gap, 1.85 m car does not */
{
  const w = createCollisionWorld();
  w.add({ kind: 'circle', tag: 'pole', x: -0.95, z: 0, r: 0.15, y0: 0, y1: 5, step: 0 });
  w.add({ kind: 'circle', tag: 'pole', x: 0.95, z: 0, r: 0.15, y0: 0, y1: 5, step: 0 });
  const pose = { x: 0, z: 0, y: 0, heading: 0 };
  ok(w.collideCar(pose, { halfWidth: 1.39 / 2, halfLength: 1.73, height: 1.09 }).length === 0,
     'shrunk 1.39 m car fits the gap');
  ok(w.collideCar(pose, { halfWidth: 1.85 / 2, halfLength: 2.3, height: 1.45 }).length > 0,
     'old 1.85 m car does not');
}

/* ---------- physics on flat road ---------- */
function flatGround() {
  return createGroundSampler({ deckAt: () => 1.73, distToRoad: () => 0, terrainHeight: () => 1.43 });
}
const drive = (phys, input, seconds) => {
  for (let t = 0; t < seconds; t += 1 / 60) phys.step(1 / 60, input);
};
{
  const p = createVehiclePhysics({ ground: flatGround(), spawn: { x: 0, z: 0, heading: Math.PI / 2 } });
  drive(p, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 4);
  ok(p.state.speed > 15 && p.state.speed <= 22.6, 'heavy accel toward ~50mph top speed: ' + p.state.speed.toFixed(1)); /* Rev22 */
  ok(p.state.x > 30, 'travels east from spawn heading (heavy Rev22)');
  near(p.state.y, 1.73, 0.05, 'grounded on deck height');
  drive(p, { throttle: 0, brake: 1, steer: 0, handbrake: false }, 4);
  ok(p.state.speed < -3, 'brake pedal brakes then reverses: ' + p.state.speed.toFixed(1));
}
{
  const p = createVehiclePhysics({ ground: flatGround(), spawn: { x: 0, z: 0, heading: 0 } });
  drive(p, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 2);
  const h0 = p.state.heading;
  drive(p, { throttle: 1, brake: 0, steer: 1, handbrake: false }, 1);
  ok(p.state.heading > h0 + 0.15, 'steer left (A) turns left');
  /* Rev 11: cornering roll is a SHELL-only visual (state.shellRoll);
     state.roll is the ground-plane fit and stays ~0 on flat ground
     by design, so tyres can never be lifted by body roll. */
  ok(Math.abs(p.state.shellRoll) > 0.005, 'shell roll under cornering: ' + (p.state.shellRoll || 0).toFixed(3));
  ok(Math.abs(p.state.roll) < 0.01, 'ground-plane roll stays flat on flat ground: ' + p.state.roll.toFixed(3));
  // handbrake drift: lateral velocity should appear and persist longer
  drive(p, { throttle: 0, brake: 0, steer: 1, handbrake: true }, 0.8);
  ok(Math.abs(p.state.lateralSpeed) > 0.8, 'handbrake produces drift: lat=' + p.state.lateralSpeed.toFixed(2));
}
{
  // pole dead ahead: car must stop/slide, never pass through
  const w = createCollisionWorld();
  w.add({ kind: 'circle', tag: 'pole', x: 30, z: 0, r: 0.22, y0: 1.7, y1: 7, step: 0 });
  let impacts = 0;
  const p = createVehiclePhysics({ ground: flatGround(), world: w,
    spawn: { x: 0, z: 0, heading: Math.PI / 2 }, onImpact: () => impacts++ });
  drive(p, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 6);
  ok(p.state.x < 30, 'car does not pass through pole, stopped at x=' + p.state.x.toFixed(2));
  ok(impacts >= 1, 'impact callback fired');
}
{
  // kerb: slow mount vs fast deflection
  const mkKerb = () => {
    const w = createCollisionWorld();
    w.add({ kind: 'box', tag: 'kerb', x: 10, z: 0, ha: 0.25, hb: 20, ax: 1, az: 0, bx: 0, bz: 1,
            y0: 1.73, y1: 1.94, step: 0.19 });
    return w;
  };
  const slow = createVehiclePhysics({ ground: flatGround(), world: mkKerb(),
    spawn: { x: 7, z: 0, heading: Math.PI / 2 } });
  drive(slow, { throttle: 0.25, brake: 0, steer: 0, handbrake: false }, 5);
  ok(slow.state.x > 11, 'slow car mounts kerb and crosses, x=' + slow.state.x.toFixed(2));
  const fast = createVehiclePhysics({ ground: flatGround(), world: mkKerb(),
    spawn: { x: -40, z: 0, heading: Math.PI / 2 } });
  drive(fast, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 3.2);
  ok(fast.state.x < 11.5, 'fast car is deflected/scrubbed by kerb, x=' + fast.state.x.toFixed(2));
}
{
  // off-road grass: lower top speed than asphalt
  const grass = createGroundSampler({ deckAt: () => null, distToRoad: () => 100, terrainHeight: () => 2 });
  const p = createVehiclePhysics({ ground: grass, spawn: { x: 0, z: 0, heading: Math.PI / 2 } });
  drive(p, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 6);
  ok(p.state.surface === 'grass' && p.state.speed < 30,
     'grass drag caps speed: ' + p.state.speed.toFixed(1));
}
{
  // cliff drop: goes airborne, lands, keeps driving
  const cliff = createGroundSampler({ deckAt: () => null, distToRoad: () => 100,
    terrainHeight: (x) => (x < 20 ? 6 : 1.5) });
  const p = createVehiclePhysics({ ground: cliff, spawn: { x: 0, z: 0, heading: Math.PI / 2 } });
  let sawAir = false;
  for (let t = 0; t < 5; t += 1 / 60) {
    p.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    if (!p.state.grounded) sawAir = true;
  }
  ok(sawAir, 'car goes airborne off a drop');
  ok(p.state.grounded && Math.abs(p.state.y - 1.5) < 0.1, 'lands on lower ground');
}
ok(inputFromKeys({ w: true, ' ': true }).handbrake === true, 'space = handbrake in key adapter');

console.log(`\nAll ${passed} checks passed.`);
