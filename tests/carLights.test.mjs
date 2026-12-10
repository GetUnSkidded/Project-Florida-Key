/* tests/carLights.test.mjs — auto head/tail lights (task 32).
   Run from artifact root: node tests/carLights.test.mjs
   Pure helpers + createCarLights against a minimal THREE stub
   (no renderer): auto-on curve, angle/distance glare fade,
   brake brightening, reverse lamps, El Camino bind by part
   name, fallback lenses, lamp positions inside the footprint. */
import assert from 'node:assert';
import { createCarLights, autoLightLevel, angleFade, distanceFade,
         EL_CAMINO_LIGHT_POSITIONS, BOX_LIGHT_POSITIONS,
         CAR_LIGHT_PARTS, CAR_LIGHTS_DEFAULTS }
  from '../js/entities/carLights.js';
import { CAR } from '../js/core/config.js';

let n = 0;
const ok = (cond, msg) => { assert(cond, msg); n++; console.log('ok -', msg); };
const near = (a, b, eps, msg) =>
  ok(Math.abs(a - b) <= eps, `${msg} (${a.toFixed(3)} vs ${b.toFixed(3)})`);

/* --- auto-on curve vs timeCycle street factors --- */
near(autoLightLevel(0), 0, 1e-9, 'noon street 0 -> lights off');
near(autoLightLevel(0.10), 0, 1e-9, 'below threshold -> off');
ok(autoLightLevel(0.15) > 0 && autoLightLevel(0.15) < 0.05,
   'golden hour 0.15 -> just starting');
near(autoLightLevel(0.85), 1, 1e-9, 'sunset 0.85 -> full');
near(autoLightLevel(1.0), 1, 1e-9, 'night 1.0 -> full');
ok(autoLightLevel(0.35) > 0.3 && autoLightLevel(0.35) < 0.7,
   'dawn 0.35 -> part-way faded');
ok(autoLightLevel(0.4) > autoLightLevel(0.3), 'monotonic in street factor');
near(autoLightLevel(NaN), 0, 1e-9, 'NaN street -> off, no crash');

/* --- angle fade: chase cam behind, orbit in front --- */
near(angleFade(-1, false), 1, 1e-9, 'tail glare full from behind');
near(angleFade(-1, true), 0, 1e-9, 'head glare hidden from behind');
near(angleFade(1, true), 1, 1e-9, 'head glare full from front');
near(angleFade(1, false), 0, 1e-9, 'tail glare hidden from front');
ok(angleFade(0, true) > 0.1 && angleFade(0, true) < 0.4,
   'side view: partial head glare');
near(angleFade(0, true), angleFade(0, false), 1e-9, 'side view symmetric');

/* --- distance fade --- */
near(distanceFade(4.5), 1, 1e-9, 'chase-cam distance: full glare');
ok(distanceFade(1.0) < 0.01, 'close orbit: no blob');
near(distanceFade(200), 0, 1e-9, 'far: glare gone');

/* --- lamp positions inside the car footprint --- */
for (const [label, pos] of [['elCamino', EL_CAMINO_LIGHT_POSITIONS],
                            ['box', BOX_LIGHT_POSITIONS]]) {
  for (const kind of ['head', 'tail', 'reverse']) {
    ok(pos[kind].length === 2, `${label} ${kind}: pair`);
    for (const p of pos[kind]) {
      ok(Math.abs(p[0]) < CAR.bodyW / 2, `${label} ${kind} x inside body`);
      ok(p[1] > 0.15 && p[1] < CAR.overallH, `${label} ${kind} y on body`);
      ok(Math.abs(p[2]) <= CAR.bodyL / 2 + 0.02, `${label} ${kind} z at body end`);
    }
    ok(pos[kind][0][0] > 0 && pos[kind][1][0] < 0, `${label} ${kind} L/R pair`);
  }
  ok(pos.head[0][2] > 1.4, `${label} headlights at nose (+z)`);
  ok(pos.tail[0][2] < -1.4, `${label} taillights at tail (-z)`);
}
ok(CAR_LIGHT_PARTS.head === 'WhiteHalogens', 'head part name from mesh');
ok(CAR_LIGHT_PARTS.tail === 'Tailight', 'tail part name from mesh (sic)');

/* --- minimal THREE stub --- */
class Vec {
  constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
  set(x,y,z){this.x=x;this.y=y;this.z=z;return this;}
  copy(v){this.x=v.x;this.y=v.y;this.z=v.z;return this;}
  sub(v){this.x-=v.x;this.y-=v.y;this.z-=v.z;return this;}
  length(){return Math.hypot(this.x,this.y,this.z);}
  normalize(){const l=this.length()||1;this.x/=l;this.y/=l;this.z/=l;return this;}
  dot(v){return this.x*v.x+this.y*v.y+this.z*v.z;}
}
class Obj {
  constructor(){this.children=[];this.position=new Vec();this.scale=new Vec(1,1,1);
    this.visible=true;this.name='';this.parent=null;}
  add(o){o.parent=this;this.children.push(o);return this;}
  removeFromParent(){if(this.parent)this.parent.children=
    this.parent.children.filter(c=>c!==this);}
  traverse(fn){fn(this);this.children.forEach(c=>c.traverse&&c.traverse(fn));}
  getWorldPosition(v){return v.set(0,0.5,0);}        /* car at origin */
  getWorldDirection(v){return v.set(0,0,1);}          /* nose +z */
}
class Mat { constructor(p){Object.assign(this,p);
  this.emissive={hex:0,setHex(h){this.hex=h;}};this.emissiveIntensity=0;}
  dispose(){} }
const THREE = {
  Group: class extends Obj {},
  Sprite: class extends Obj { constructor(m){super();this.material=m;this.isSprite=true;} },
  SpriteMaterial: Mat,
  Mesh: class extends Obj { constructor(g,m){super();this.geometry=g;this.material=m;this.isMesh=true;} },
  MeshStandardMaterial: Mat,
  BoxGeometry: class { dispose(){} },
  SpotLight: class extends Obj { constructor(c,i,d,a,p,dec){super();
    this.color=c;this.intensity=i;this.distance=d;this.angle=a;
    this.penumbra=p;this.decay=dec;this.target=new Obj();this.castShadow=true;} },
  PointLight: class extends Obj { constructor(c,i,d,dec){super();
    this.color=c;this.intensity=i;this.distance=d;this.decay=dec;} },
  Vector3: Vec,
  AdditiveBlending: 2
};

const lights = createCarLights({ THREE });
const sprites = [], spots = [], points = [];
lights.group.traverse(o => {
  if (o.isSprite) sprites.push(o);
  if (o instanceof THREE.SpotLight) spots.push(o);
  if (o instanceof THREE.PointLight) points.push(o);
});
ok(sprites.length === 6, '6 glare sprites (2 head, 2 tail, 2 reverse)');
ok(spots.length === 2, '2 headlight spotlights');
ok(spots.every(s => s.castShadow === false), 'spot shadows off');
ok(points.length === 1, '1 red tail point light');
ok(lights.group.visible === false, 'daytime: group hidden');
ok(spots.every(s => s.intensity === 0), 'daytime: beams off');

/* night, chase cam behind */
lights.setLevel(1.0);
near(lights.getLevel(), 1, 1e-9, 'street 1.0 -> level 1');
lights.update({ position: new Vec(0, 1.6, -4.5) }, { dt: 0.016 });
ok(lights.group.visible, 'night: group visible');
ok(spots.every(s => s.intensity === CAR_LIGHTS_DEFAULTS.spotIntensity),
   'night: beams at full intensity');
const tailSprites = sprites.filter(s => s.position.z < -1.5 && s.scale.x > 0.4);
ok(tailSprites.length === 2 && tailSprites.every(s => s.material.opacity > 0.5),
   'chase cam: red tail glare reads');
const headSprites = sprites.filter(s => s.position.z > 1.5);
ok(headSprites.every(s => s.material.opacity < 0.01),
   'chase cam: head glare angle-faded out');

/* orbit to the front */
lights.update({ position: new Vec(2.5, 1.2, 5) }, { dt: 0.016 });
ok(headSprites.every(s => s.material.opacity > 0.4),
   'front view: halogen glare reads');
ok(tailSprites.every(s => s.material.opacity < 0.05),
   'front view: tail glare angle-faded out');

/* brake brightening, day and night */
lights.setLevel(0);
lights.update({ position: new Vec(0, 1.6, -4.5) }, { dt: 0.05, brake: true });
lights.update({ position: new Vec(0, 1.6, -4.5) }, { dt: 0.05, brake: true });
ok(tailSprites.every(s => s.material.opacity > 0.7),
   'daytime braking: tail glare flares');
ok(points[0].intensity > 1.0, 'daytime braking: red point light on');
ok(spots.every(s => s.intensity === 0), 'daytime braking: beams stay off');
for (let i = 0; i < 6; i++)
  lights.update({ position: new Vec(0, 1.6, -4.5) }, { dt: 0.05, brake: false });
ok(tailSprites.every(s => s.material.opacity < 0.05),
   'brake released: tail glare back off (day)');

/* reverse lamps */
lights.update({ position: new Vec(0, 1.6, -4.5) }, { dt: 0.016, reverse: true });
const revSprites = sprites.filter(s => s.position.z < -1.5 && s.scale.x <= 0.35);
ok(revSprites.length === 2 && revSprites.every(s => s.material.opacity > 0.4),
   'reversing: reverse glare on');

/* bind El Camino shell by part name */
const shell = new THREE.Group();
const mkMesh = name => { const m = new THREE.Mesh(new THREE.BoxGeometry(),
  new THREE.MeshStandardMaterial({})); m.name = name; shell.add(m); return m; };
const headMesh = mkMesh('WhiteHalogens'), tailMesh = mkMesh('Tailight'),
      revMesh = mkMesh('ReverseLights'); mkMesh('body.002');
ok(lights.bindElCamino(shell) === true, 'bind finds named lamp parts');
ok(lights.isBound(), 'bound flag set');
near(headSprites[0].position.x, EL_CAMINO_LIGHT_POSITIONS.head[0][0], 1e-9,
     'glare moved to measured headlight centre');
const fb = lights.group.children.find(c => c.name === 'carLightsFallbackLenses');
ok(fb && fb.visible === false, 'fallback lenses hidden after bind');
lights.setLevel(1.0);
near(headMesh.material.emissiveIntensity, CAR_LIGHTS_DEFAULTS.headEmissive,
     1e-9, 'headlight lens emissive at full night');
ok(headMesh.material.emissive.hex === CAR_LIGHTS_DEFAULTS.headColor,
   'headlight emissive is halogen yellow-white');
near(tailMesh.material.emissiveIntensity, CAR_LIGHTS_DEFAULTS.tailEmissive,
     1e-9, 'taillight lens emissive at full night');
ok(tailMesh.material.emissive.hex === CAR_LIGHTS_DEFAULTS.tailColor,
   'taillight emissive is red');
for (let i = 0; i < 6; i++)
  lights.update({ position: new Vec(0, 1.6, -4.5) }, { dt: 0.05, brake: true });
near(tailMesh.material.emissiveIntensity,
     CAR_LIGHTS_DEFAULTS.tailBrakeEmissive, 1e-6,
     'braking: taillight emissive flares');
lights.setLevel(0);
near(headMesh.material.emissiveIntensity, 0, 1e-9, 'day: lens emissive off');

/* bind failure keeps fallback */
const lights2 = createCarLights({ THREE });
ok(lights2.bindElCamino(new THREE.Group()) === false,
   'bind with no lamp parts returns false');
ok(!lights2.isBound(), 'unbound after failed bind');

console.log(`\ncarLights: ${n} checks passed`);
