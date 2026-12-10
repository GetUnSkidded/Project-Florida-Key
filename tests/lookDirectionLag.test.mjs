/* Rev31 staging 90 — look-direction lag soak/regression.
   Simulates the main loop's exact per-frame calls at night over a
   1,226-lamp field (shipped count) with repeated heading sweeps:
   timeCycle -> glare.setLevel(level) AND glare.update(camera),
   plus setStreetLightsOn(level) for the lens material.
   Counts instance writes + buffer-upload flags (needsUpdate sets)
   and material version bumps — the stacking/per-frame costs.
   Run: node tests/lookDirectionLag.test.mjs */
import { createLightGlare } from '../js/systems/lightGlare.js';
import { setStreetLightsOn, applyPartMaterials }
  from '../js/systems/partMaterials.js';
import { createSkidMarks } from '../js/systems/skidMarks.js';

let pass = 0, fail = 0;
function ok(c, label, extra) {
  if (c) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}

/* ---- fake THREE counting writes/uploads ---- */
const stats = { matrixWrites: 0, colorWrites: 0, uploads: 0, composes: 0 };
function uploadFlag() {
  let v = false;
  return { get needsUpdate() { return v; },
    set needsUpdate(x) { if (x) stats.uploads++; v = x; } };
}
class Vec { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
  set(x,y,z){this.x=x;this.y=y;this.z=z;return this;} }
class Quat { setFromEuler(){return this;} identity(){return this;} }
class Euler { constructor(x,y,z){this.x=x;this.y=y;this.z=z;} }
class Mat4 { constructor(){this.elements=new Array(16).fill(0);}
  compose(){stats.composes++;return this;}
  makeBasis(){return this;} setPosition(){return this;}
  fromArray(a){this.elements=a.slice();return this;} }
class Col { constructor(c){this.r=1;this.g=1;this.b=1;}
  setRGB(r,g,b){this.r=r;this.g=g;this.b=b;return this;}
  copy(c){this.r=c.r;this.g=c.g;this.b=c.b;return this;}
  multiplyScalar(s){this.r*=s;this.g*=s;this.b*=s;return this;}
  setHex(){return this;} }
class Inst {
  constructor(geo, mat, count) { this.geometry=geo; this.material=mat;
    this.capacity=count; this.count=count; this.visible=true;
    this.instanceMatrix=uploadFlag(); this.instanceColor=null; }
  setMatrixAt(){ stats.matrixWrites++; }
  setColorAt(){ stats.colorWrites++;
    if (!this.instanceColor) this.instanceColor=uploadFlag(); }
  dispose(){} removeFromParent(){} }
class Group { constructor(){this.children=[];this.visible=true;}
  add(c){this.children.push(c);} removeFromParent(){} }
class PointLight { constructor(){this.position=new Vec();this.intensity=0;}
  dispose(){} removeFromParent(){} }
const THREE = { Group, InstancedMesh: Inst, PointLight,
  PlaneGeometry: class { dispose(){} }, CircleGeometry: class { dispose(){} },
  MeshBasicMaterial: class { constructor(o){Object.assign(this,o);} dispose(){} },
  MeshStandardMaterial: class { constructor(o){Object.assign(this,o);
    this.color=new Col(); this.version=0;}
    set needsUpdate(x){ if (x) this.version++; }
    get needsUpdate(){ return false; } dispose(){} },
  Matrix4: Mat4, Quaternion: Quat, Vector3: Vec, Euler, Color: Col,
  AdditiveBlending: 2, DoubleSide: 2, SRGBColorSpace: 'srgb' };
globalThis.THREE = THREE;

/* 1,226 lamps on a town grid (model space; scale 1.25 applied) */
function lampPart(n) {
  const pos = [];
  for (let i = 0; i < n; i++) {
    const x = (i % 35) * 28 - 476, z = Math.floor(i / 35) * 40 - 700;
    pos.push(x, 4.89, z, x + 0.1, 4.89, z, x, 4.89, z + 0.1);
  }
  return { name: 'TrafficLights', geometry: { attributes:
    { position: { array: new Float32Array(pos), count: n * 3 } },
    index: null } };
}

const glare = createLightGlare({ THREE, parts: [lampPart(1226)],
  texture: { dispose(){} } });
ok(glare.count === 1226, 'lamp field = shipped 1,226', 'count=' + glare.count);

/* lens material via partMaterials (registers lensMaterial) */
const lensPart = { name: 'TrafficLights_White',
  mesh: { material: null } };
applyPartMaterials([lensPart], () => null, { THREE });
const lensMat = lensPart.mesh.material;
ok(!!lensMat, 'lens material registered');

/* ---- soak: 3,600 frames (60 s) night, heading sweeps, car moving.
   Per frame exactly as main.js: timeCycle apply -> setStreet(level)
   [setStreetLightsOn + glare.setLevel], then glare.update(camera). */
stats.matrixWrites = stats.colorWrites = stats.uploads = stats.composes = 0;
const lensVersion0 = lensMat.version || 0;
const FRAMES = 3600;
for (let f = 0; f < FRAMES; f++) {
  const heading = Math.sin(f / 90) * Math.PI; /* snap sweeps */
  const cam = { position: { x: Math.sin(f / 600) * 200, y: 8,
      z: Math.cos(f / 600) * 300 },
    quaternion: { x: 0, y: Math.sin(heading / 2), z: 0,
      w: Math.cos(heading / 2) } };
  setStreetLightsOn(1);
  glare.setLevel(1);
  glare.update(cam);
}
const per = (n) => (n / FRAMES).toFixed(1);
console.log('  soak/frame: matrixWrites=' + per(stats.matrixWrites) +
  ' colorWrites=' + per(stats.colorWrites) +
  ' uploads=' + per(stats.uploads) +
  ' composes=' + per(stats.composes) +
  ' lensVersionBumps=' + ((lensMat.version || 0) - lensVersion0));
/* One refresh/frame max: <=1 matrix write per lamp per frame,
   and distance-compacted (most lamps >650 m from any point here
   are alpha-0 and must not be rewritten/uploaded). */
ok(stats.matrixWrites / FRAMES <= 1226,
  'glare refresh at most once per frame (no setLevel+update double)',
  per(stats.matrixWrites) + '/frame');
ok(stats.matrixWrites / FRAMES < 900,
  'far alpha-0 lamps compacted out of per-frame writes',
  per(stats.matrixWrites) + '/frame');
ok(stats.uploads / FRAMES <= 4,
  'at most 4 instance-buffer uploads per frame (was 6, full-size)',
  per(stats.uploads) + '/frame');
ok((lensMat.version || 0) - lensVersion0 <= 2,
  'lens material needsUpdate not bumped per frame at steady level',
  'bumps=' + ((lensMat.version || 0) - lensVersion0));

/* setLevel alone (paused time cycle / build) still shows state */
glare.setLevel(0);
ok(glare.group.visible === false, 'setLevel(0) hides glare group');
glare.setLevel(1);
glare.update({ position: { x: 0, y: 8, z: 0 },
  quaternion: { x: 0, y: 0, z: 0, w: 1 } });
ok(glare.group.visible === true, 'setLevel(1)+update shows glare group');

/* ---- skid marks idle: no alive segments => no buffer uploads ---- */
const skid = createSkidMarks({ THREE, texture: { dispose(){} } });
stats.uploads = 0;
for (let f = 0; f < 600; f++) skid.update(1 / 60, {});
console.log('  skid idle uploads/600f=' + stats.uploads);
ok(stats.uploads === 0, 'idle skid tiers flag no uploads', '' + stats.uploads);

console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
