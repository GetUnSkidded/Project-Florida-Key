/* Tyre smoke + skid marks: slip thresholds, emission, pools,
   ribbon geometry. Run: node tests/tyreEffects.test.mjs */
import { computeWheelSlip, wheelWorldPositions } from '../js/systems/tyreSlip.js';
import { createTyreSmoke, smokeEmissionRate, smokeAlpha, smokeTint, smokeNightAlphaScale,
  TYRE_SMOKE_DEFAULTS }
  from '../js/systems/tyreSmoke.js';
import { createSkidMarks, shouldMark, skidAlpha }
  from '../js/systems/skidMarks.js';

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; } else { fail++; console.log('FAIL', name); }
}
function near(a, b, eps, name) { ok(Math.abs(a - b) <= eps, name + ` (${a} vs ${b})`); }

/* --- minimal THREE stub (instancing bookkeeping only) --- */
class V3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
  set(x,y,z){this.x=x;this.y=y;this.z=z;return this;} }
class M4 { constructor(){this.elements=new Array(16).fill(0);}
  compose(p,q,s){this.elements[12]=p.x;this.elements[13]=p.y;this.elements[14]=p.z;return this;}
  makeBasis(x,y,z){this.elements=[x.x,x.y,x.z,0,y.x,y.y,y.z,0,z.x,z.y,z.z,0,0,0,0,1];return this;}
  setPosition(x,y,z){this.elements[12]=x;this.elements[13]=y;this.elements[14]=z;return this;}
  fromArray(a){this.elements=a.slice();return this;} }
class Q { copy(){return this;} multiply(){return this;} setFromAxisAngle(){return this;} }
class InstancedMesh {
  constructor(geo, mat, cap){this.geometry=geo;this.material=mat;this.cap=cap;
    this.count=0;this.matrices=[];this.colors=[];
    this.instanceMatrix={needsUpdate:false};this.instanceColor=null;}
  setMatrixAt(i,m){this.matrices[i]=m.elements.slice();}
  setColorAt(i,c){this.colors[i]=[c.r,c.g,c.b];this.instanceColor={needsUpdate:false};}
}
const THREE = {
  Group: class { constructor(){this.children=[];} add(c){this.children.push(c);}
    removeFromParent(){} },
  PlaneGeometry: class { dispose(){} },
  MeshBasicMaterial: class { constructor(o){Object.assign(this,o);} dispose(){} },
  InstancedMesh, Matrix4: M4, Quaternion: Q, Vector3: V3,
  Color: class { setRGB(r,g,b){this.r=r;this.g=g;this.b=b;return this;} },
  DoubleSide: 2, SRGBColorSpace: 'srgb'
};
const fakeTex = { dispose(){} };

/* --- slip model --- */
const cruise = computeWheelSlip({ speed: 18, lateralSpeed: 0.4, yawRate: 0.15,
  throttle: 0.4, grounded: true, surface: 'road' });
ok(cruise.max === 0 && !cruise.active, 'normal cornering: no slip');
const drift = computeWheelSlip({ speed: 12, lateralSpeed: 6, yawRate: 0.8,
  handbrake: true, grounded: true, surface: 'road' });
ok(drift.wheels[2].intensity > 0.8, 'handbrake drift: rear intensity high');
ok(drift.wheels[0].intensity < drift.wheels[2].intensity, 'fronts smoke less');
const air = computeWheelSlip({ speed: 12, lateralSpeed: 6, handbrake: true,
  grounded: false, surface: 'road' });
ok(air.max === 0, 'airborne: no slip');
const grass = computeWheelSlip({ speed: 12, lateralSpeed: 6, handbrake: true,
  grounded: true, surface: 'grass' });
ok(grass.max === 0, 'grass: no tyre smoke/marks');
const burn = computeWheelSlip({ speed: 0, throttle: 1, brake: 1, burnout: 1,
  grounded: true, surface: 'road' });
ok(burn.wheels[2].intensity === 1 && burn.wheels[0].intensity === 0,
  'burnout: rears 1, fronts 0');
const exact = computeWheelSlip({ speed: 5, grounded: true, surface: 'road',
  wheelSlip: [0.1, 0.2, 0.9, 0.9] });
near(exact.wheels[2].intensity, 0.9, 1e-9, 'exact wheelSlip wins');
const launch = computeWheelSlip({ speed: 1, throttle: 1, grounded: true, surface: 'road' });
ok(launch.wheels[2].intensity > 0.2 && launch.wheels[2].intensity < 0.5,
  'launch wheelspin estimate modest');

/* --- wheel positions --- */
const pos = wheelWorldPositions({ x: 10, z: 20, heading: 0 },
  { wheelY: [1.6, 1.6, 1.7, 1.7], contacts: [1, 1, 1, 1] },
  { track: 1.29, wheelbase: 2.25 });
near(pos[0].x, 10.645, 1e-9, 'wheel0 x'); near(pos[0].z, 21.125, 1e-9, 'wheel0 z');
near(pos[2].y, 1.7, 1e-9, 'wheel y from suspension info');

/* --- pure curves --- */
ok(smokeEmissionRate(0, 1) === 0, 'no emission at zero slip');
ok(smokeEmissionRate(1, 1) > smokeEmissionRate(1, 0) * 1.3, 'burnout emits >> drift');
ok(smokeAlpha(0, 0.5) === 0 && smokeAlpha(1, 0.5) === 0, 'smoke alpha ends 0');
near(smokeAlpha(0.5, 0.5), 0.5, 1e-9, 'smoke alpha peaks mid-life');
/* translucency (Rev18): Rev17 0.58 still way too visible —
   effective peaks ~0.09/0.10, tiers never round up past peak */
const effDrift = TYRE_SMOKE_DEFAULTS.peakAlphaDrift
  * TYRE_SMOKE_DEFAULTS.opacityScale;
const effBurn = TYRE_SMOKE_DEFAULTS.peakAlphaBurnout
  * TYRE_SMOKE_DEFAULTS.opacityScale;
near(effDrift, 0.0884, 1e-9, 'effective drift peak ~0.088');
near(effBurn, 0.0988, 1e-9, 'effective burnout peak ~0.099');
ok(Math.max(...TYRE_SMOKE_DEFAULTS.alphaTiers) <= effBurn + 1e-9,
  'top alpha tier does not exceed max puff peak');
ok(TYRE_SMOKE_DEFAULTS.alphaTiers.every((t, i, a) => i === 0 || t > a[i - 1]),
  'alpha tiers strictly increasing');
ok(smokeAlpha(0.15, 1) < Math.pow(Math.sin(Math.PI * 0.15), 0.7),
  'envelope fades in slower than Rev16 curve 0.7');
near(smokeEmissionRate(1, 1), 24, 1e-9, 'burnout emission cut (fewer puffs stacking)');
near(smokeEmissionRate(1, 0), 17, 1e-9, 'drift emission cut');
ok(effBurn < 0.11 && effDrift < 0.10, 'peaks faint: under ~0.10');
ok(TYRE_SMOKE_DEFAULTS.opacityScale <= 0.3, 'opacityScale hard cut from Rev17 0.58');
ok(smokeTint(0)[0] > smokeTint(1)[0], 'night tint dimmer than day');
/* Rev28/29 night smoke: dark linear tint + alpha scale, day
   intact. Rev29: still too bright white at night, so
   nightAlphaScale 0.45 -> 0.22 and tintNight halved (linear). */
ok(smokeTint(1).every(v => v <= 0.05), 'night tint genuinely dark (linear)');
near(smokeTint(1)[0], 0.028, 1e-9, 'night tint R 0.028');
near(smokeTint(1)[1], 0.033, 1e-9, 'night tint G 0.033');
near(smokeTint(1)[2], 0.045, 1e-9, 'night tint B 0.045');
ok(smokeTint(1).every((v, i) => v < [0.055, 0.065, 0.085][i]),
  'night tint darker than Rev28 in every channel');
near(smokeTint(0)[0], 0.96, 1e-9, 'day tint unchanged');
near(smokeTint(0)[2], 0.95, 1e-9, 'day tint B unchanged');
near(smokeTint(0.5)[0], 1.0, 1e-9, 'sunset tint unchanged');
near(smokeTint(0.5)[1], 0.86, 1e-9, 'sunset tint G unchanged');
near(smokeNightAlphaScale(0), 1, 1e-9, 'day alpha scale 1');
near(smokeNightAlphaScale(0.5), 1, 1e-9, 'dusk alpha scale 1');
near(smokeNightAlphaScale(1), 0.22, 1e-9, 'full-night alpha scale 0.22');
ok(smokeNightAlphaScale(0.75) < 1 && smokeNightAlphaScale(0.75) > 0.22,
  'alpha scale ramps through late dusk');
near(effBurn * smokeNightAlphaScale(1), 0.021736, 1e-9,
  'night burnout peak alpha ~0.0217 (Rev28 ~0.0445)');
near(effDrift * smokeNightAlphaScale(1), 0.019448, 1e-9,
  'night drift peak alpha ~0.0194 (Rev28 ~0.0398)');
ok(effBurn * smokeNightAlphaScale(1) < 0.025, 'night burnout peak alpha < 0.025');
ok(!shouldMark(0.1) && shouldMark(0.5), 'mark threshold');
near(skidAlpha(0, 0.6), 0.6, 1e-9, 'skid alpha fresh');
ok(skidAlpha(1, 0.6) === 0, 'skid alpha faded');

/* --- smoke pool --- */
let seed = 7; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const smoke = createTyreSmoke({ THREE, texture: fakeTex, random: rng, maxParticles: 60 });
const cam = { quaternion: new Q() };
const wheels = wheelWorldPositions({ x: 0, z: 0, heading: 0 },
  { wheelY: [0, 0, 0, 0], contacts: [1, 1, 1, 1] }, { track: 1.29, wheelbase: 2.25 });
for (let t = 0; t < 180; t++)
  smoke.update(1 / 60, cam, { slip: burn, wheels, vx: 0, vz: 0, heading: 0, speed: 0 });
ok(smoke.aliveCount() > 30, 'burnout fills smoke pool');
ok(smoke.aliveCount() <= 60, 'smoke pool capped');
ok(smoke.group.children.every((m, i) =>
  m.material.opacity === TYRE_SMOKE_DEFAULTS.alphaTiers[i]),
  'tier material opacities match lowered tiers');
const tierTotal = smoke.group.children.reduce((a, m) => a + m.count, 0);
ok(tierTotal === smoke.aliveCount(), 'tier counts sum to alive');
/* Rev29: night scale multiplies tier MATERIAL opacities, so
   the 0.012 tier floor cannot round faint night puffs back up;
   day/dusk (scale 1) opacities are exactly the tiers. */
smoke.setLightLevel(1);
smoke.update(1 / 60, cam, { slip: burn, wheels, vx: 0, vz: 0, heading: 0, speed: 0 });
ok(smoke.group.children.every((m, i) =>
  Math.abs(m.material.opacity - TYRE_SMOKE_DEFAULTS.alphaTiers[i] * 0.22) < 1e-12),
  'full night: tier opacities = tiers x 0.22 (no 0.012 floor)');
ok(Math.max(...smoke.group.children.map(m => m.material.opacity)) < 0.025,
  'full night: top tier opacity < 0.025');
const nightCols = smoke.group.children.flatMap(m => m.colors.slice(0, m.count));
ok(nightCols.length > 0 && nightCols.every(c => c.every(v => v <= 0.045 + 1e-9)),
  'full night: instance colours capped at dark tint');
smoke.setLightLevel(0.5);
smoke.update(1 / 60, cam, { slip: burn, wheels, vx: 0, vz: 0, heading: 0, speed: 0 });
ok(smoke.group.children.every((m, i) =>
  m.material.opacity === TYRE_SMOKE_DEFAULTS.alphaTiers[i]),
  'dusk (street 0.5): tier opacities back to exact day tiers');
smoke.setLightLevel(0);
smoke.update(1 / 60, cam, { slip: burn, wheels, vx: 0, vz: 0, heading: 0, speed: 0 });
ok(smoke.group.children.every((m, i) =>
  m.material.opacity === TYRE_SMOKE_DEFAULTS.alphaTiers[i]),
  'day: tier opacities exactly the day tiers (unchanged)');
for (let t = 0; t < 300; t++)
  smoke.update(1 / 60, cam, { slip: cruise, wheels, vx: 0, vz: 0, heading: 0, speed: 18 });
ok(smoke.aliveCount() === 0, 'smoke dies out after grip returns');

/* --- skid marks --- */
const marks = createSkidMarks({ THREE, texture: fakeTex, maxSegments: 120, life: 5 });
let car = { x: 0, z: 0, heading: 0 };
for (let t = 0; t < 120; t++) {
  car = { x: t * 0.25, z: t * 0.1, heading: Math.PI / 2 };
  const w = wheelWorldPositions(car,
    { wheelY: [1.6, 1.6, 1.6 + t * 0.01, 1.6 + t * 0.01], contacts: [1, 1, 1, 1] },
    { track: 1.29, wheelbase: 2.25 });
  marks.update(1 / 60, { slip: drift, wheels: w, heading: car.heading });
}
ok(marks.aliveCount() > 40, 'drift lays segments');
ok(marks.aliveCount() <= 120, 'segment pool capped');
/* segment matrix: Y basis (length dir) has +y component on the ramp */
ok(marks.group.children.some(mesh =>
  mesh.matrices.slice(0, mesh.count).some(m => m && Math.abs(m[5]) > 0.005)),
  'segments pitched with deck (basis Y has y)');
/* stationary burnout stamps patches */
const marks2 = createSkidMarks({ THREE, texture: fakeTex });
for (let t = 0; t < 120; t++)
  marks2.update(1 / 60, { slip: burn, wheels, heading: 0 });
ok(marks2.aliveCount() >= 8, 'burnout stamps patches at standstill');
/* fade out */
for (let t = 0; t < 400; t++)
  marks.update(1 / 60, { slip: cruise, wheels, heading: 0 });
ok(marks.aliveCount() === 0, 'marks fade fully');
/* airborne breaks trail (no segment across the gap) */
const marks3 = createSkidMarks({ THREE, texture: fakeTex });
marks3.update(1 / 60, { slip: drift, wheels, heading: 0 });
marks3.update(1 / 60, { slip: air, wheels, heading: 0 });
const far = wheels.map(w => ({ ...w, x: w.x + 30 }));
marks3.update(1 / 60, { slip: drift, wheels: far, heading: 0 });
ok(marks3.aliveCount() === 0, 'no segment bridged across airborne gap');

console.log(`tyreEffects: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
