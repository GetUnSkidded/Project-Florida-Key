/* Rev33 staging 96 — streetlight flicker + vanishing flares.
   Root causes pinned here:
   (1) Pooled lights faded out, waited for a 15-frame assignment
       tick, then faded in (sequential, never overlapping): at
       16 m/s ground illuminance averaged 62% of the instant
       nearest-4 ideal, min 24%, on a real lamp row. Weighted
       slots (weight -> 0 at the pool boundary) crossfade
       continuously; illuminance is speed-independent.
   (2) lightGlare ranged uploads counted instances, but Three
       updateRanges are array ELEMENTS: 1/16 of halo matrices
       and 1/3 of colours reached the GPU, so most flares kept
       stale/black instance data and vanished while driving.
   Lamp row = measured geometry: pairs every 14.3 m, lenses
   lateral +-2.06 m, height 7.71 m, deck 1.64 m, camera 4.1 m.
   Run: node tests/streetlightFlicker.test.mjs */
import { createStreetLightsPool, streetLampWeights,
  streetLightIlluminance, chooseStreetLamps, STREET_LIGHTS_POOL }
  from '../js/systems/streetLightsPool.js';
import { createLightGlare, glareAlpha, glareBehindFade,
  poolBehindFade, poolFalloff, LIGHT_GLARE_DEFAULTS }
  from '../js/systems/lightGlare.js';

let pass = 0, fail = 0;
function ok(c, label, extra) {
  if (c) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}

const lamps = [];
for (let i = -4; i < 30; i++) {
  lamps.push({ x: i * 14.3, y: 7.71, z: -2.06 });
  lamps.push({ x: i * 14.3, y: 7.71, z: 2.06 });
}
class Vec { set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
class Pt {
  constructor(c, i, d, dec) {
    this.intensity = i; this.distance = d; this.decay = dec;
    this.position = new Vec();
  }
}
const contrib = (g, p, opts) => {
  const d = Math.hypot(p.x - g.x, p.y - 0.3 - g.y, p.z - g.z);
  return streetLightIlluminance(d, opts) * ((p.y - 0.3 - g.y) / d);
};

/* --- weights: boundary lamp is 0, nearest ~full, continuous --- */
{
  ok(STREET_LIGHTS_POOL.pool === 6, 'pool 6 = 3 lamp pairs (Rev34: 4 = 2 pairs, tie-weights collapsed)');
  /* midway between pairs: slots 3-4 tie with 5-6 -> weight ~0 */
  const mid = streetLampWeights(lamps, { x: 7.15, y: 4.1, z: 0 }, STREET_LIGHTS_POOL.pool);
  ok(mid.length === STREET_LIGHTS_POOL.pool && mid[0].weight > 0.95,
    'nearest lamp ~full weight', mid.map(e => e.weight.toFixed(2)).join(','));
  let maxJump = 0, prev = null;
  for (let x = 0; x < 60; x += 0.05) {
    const w = streetLampWeights(lamps, { x, y: 4.1, z: 0 }, STREET_LIGHTS_POOL.pool);
    const byIndex = {};
    w.forEach(e => { byIndex[e.index] = e.weight; });
    if (prev) for (const k in byIndex)
      if (k in prev) maxJump = Math.max(maxJump,
        Math.abs(byIndex[k] - prev[k]));
    /* a lamp leaving the pool must do so at ~0 weight */
    if (prev) for (const k in prev)
      if (!(k in byIndex))
        ok(prev[k] < 0.02, 'lamp leaves pool at ~0 weight',
          'w=' + prev[k].toFixed(3));
    prev = byIndex;
  }
  ok(maxJump < 0.02, 'weight change <0.02 per 0.05 m (continuous)',
    maxJump.toFixed(4));
}

/* --- drive: illuminance continuity at speed (was: mean 0.62,
       min 0.24 of ideal, 17% frame steps at 16 m/s) --- */
for (const speed of [8, 16, 22]) {
  const pool = createStreetLightsPool(
    { THREE: { PointLight: Pt }, positions: lamps });
  const vals = [], ratios = [], carVals = [], aheadVals = [];
  let step = 0, prev = null, swapMax = 0;
  let prevIdx = pool.slots.map(s => s.index);
  for (let f = 0; f < 60 * 20; f++) {
    const x = speed * f / 60;
    if (x > 300) break;
    const cam = { x, y: 4.1, z: 0 };
    pool.update(cam, 1);
    pool.slots.forEach((s, i) => {
      if (prevIdx[i] >= 0 && s.index !== prevIdx[i])
        swapMax = Math.max(swapMax, s.level);
    });
    prevIdx = pool.slots.map(s => s.index);
    const g = { x, y: 1.64, z: 0 };
    const illAt = gx => pool.slots.reduce((a, s) =>
      s.index >= 0 ? a + s.level * contrib({ x: gx, y: 1.64, z: 0 },
        lamps[s.index]) : a, 0);
    let sum = illAt(x);
    let ideal = 0;
    for (const i of chooseStreetLamps(lamps, cam, 4, []))
      ideal += contrib(g, lamps[i],
        { intensity: 3.0, distance: 200, decay: 0.5 });
    if (x > 30) {
      vals.push(sum); ratios.push(sum / ideal);
      carVals.push(illAt(x + 5.6)); aheadVals.push(illAt(x + 40.6));
      if (prev) step = Math.max(step, Math.abs(sum - prev) / prev);
      prev = sum;
    }
  }
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const meanRatio = ratios.reduce((a, b) => a + b) / ratios.length;
  /* Rev34 (103): 96 measured only under the camera (0.92) and
     missed the car point 5.6 m ahead (0.48) + dark road ahead.
     Assert all three points now; thresholds are the measured
     Rev34 field (cam/car/+35 ~0.79/0.76/0.79 synthetic). */
  ok(mn / mx >= 0.70,
    speed + ' m/s under-camera min/max >=0.70 (Rev32 0.23)',
    (mn / mx).toFixed(3));
  const cmn = Math.min(...carVals), cmx = Math.max(...carVals);
  ok(cmn / cmx >= 0.70,
    speed + ' m/s at-car min/max >=0.70 (Rev33 0.48)',
    (cmn / cmx).toFixed(3));
  const amn = Math.min(...aheadVals), amx = Math.max(...aheadVals);
  ok(amn / amx >= 0.70,
    speed + ' m/s +35m-ahead min/max >=0.70 (Rev33 0.43)',
    (amn / amx).toFixed(3));
  ok(step < 0.04, speed + ' m/s max frame step <4% (was 17%)',
    (100 * step).toFixed(2) + '%');
  ok(meanRatio > 0.95 && meanRatio < 1.06,
    speed + ' m/s mean vs Rev32 ideal ~1 (was 0.62)',
    meanRatio.toFixed(3));
  ok(swapMax <= 0.02,
    speed + ' m/s slots only change lamp at ~0 level',
    swapMax.toFixed(3));
}

/* --- day / dusk behaviour preserved --- */
{
  const pool = createStreetLightsPool(
    { THREE: { PointLight: Pt }, positions: lamps });
  pool.update({ x: 0, y: 4.1, z: 0 }, 0);
  ok(pool.slots.every(s => s.light.intensity === 0),
    'day: pooled lights exactly off');
  pool.update({ x: 0, y: 4.1, z: 0 }, 1);
  ok(pool.slots.some(s => s.light.intensity > 1),
    'night: pooled lights on');
  pool.setOff();
  ok(pool.slots.every(s => s.light.intensity === 0), 'setOff: all zero');
}

/* --- behind fade: alpha reaches 0 at the cull angle --- */
{
  ok(glareBehindFade(1) === 1 && glareBehindFade(0) === 1,
    'behind fade = 1 ahead and side-on (look unchanged)');
  ok(glareBehindFade(-0.35) === 0 && glareBehindFade(-1) === 0,
    'behind fade = 0 at/past cull angle (no pop)');
  let mono = true, maxStep = 0, prev = 1;
  for (let c = 0; c >= -0.35; c -= 0.005) {
    const v = glareBehindFade(c);
    if (v > prev + 1e-9) mono = false;
    maxStep = Math.max(maxStep, Math.abs(v - prev));
    prev = v;
  }
  ok(mono && maxStep < 0.03,
    'behind fade monotonic + continuous vs angle',
    'maxStep=' + maxStep.toFixed(3));
  /* flare alpha vs distance continuous through near fade */
  let dStep = 0; prev = glareAlpha(1, 0.5);
  for (let d = 0.55; d < 80; d += 0.05) {
    const v = glareAlpha(1, d);
    dStep = Math.max(dStep, Math.abs(v - prev)); prev = v;
  }
  ok(dStep < 0.02, 'flare alpha continuous vs distance',
    dStep.toFixed(4));
}

/* --- Rev34: pool fill, halo size, pool behind fade --- */
{
  ok(poolBehindFade(0) === 1 && poolBehindFade(-0.35) === 1,
    'pool full beside/behind car (was fading out beside it)');
  ok(poolBehindFade(-0.9) === 0, 'pool gone well behind (no pop)');
  const D = LIGHT_GLARE_DEFAULTS;
  ok(D.haloDiameter <= 2.0 && D.haloOpacity <= 0.40,
    'halo glow not orb (1.9 m/0.36, was 2.8/0.62)');
  const row = x => {
    let a = 0;
    for (let i = -8; i <= 8; i++) for (const ly of [-2.06, 2.06])
      a += D.poolOpacity * poolFalloff(
        Math.hypot(x - i * 14.3, ly) / (D.poolDiameter / 2));
    return a;
  };
  ok(row(7.15) > 0.04, 'pool midway fill >0.04 (Rev33 exactly 0)',
    row(7.15).toFixed(3));
  ok(row(0) < 0.16 && row(7.15) / row(0) > 0.35,
    'pool under <0.16, midway/under >0.35 (Rev31 carpet 0.34/0.88)',
    row(0).toFixed(3) + '/' + (row(7.15) / row(0)).toFixed(2));
}

/* --- ranged uploads cover every compacted instance --- */
{
  const ranges = [];
  function attr(itemSize, tag) {
    return { itemSize, needsUpdate: false,
      clearUpdateRanges() {},
      addUpdateRange(start, count) { ranges.push({ tag, start, count }); } };
  }
  class V3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
    set(x,y,z){this.x=x;this.y=y;this.z=z;return this;} }
  class Quat { setFromEuler(){return this;} }
  class Euler { constructor(x,y,z){this.x=x;this.y=y;this.z=z;} }
  class Mat4 { compose(){return this;} }
  class Col { constructor(){this.r=1;this.g=1;this.b=1;}
    setRGB(r,g,b){this.r=r;this.g=g;this.b=b;return this;}
    copy(c){this.r=c.r;this.g=c.g;this.b=c.b;return this;}
    multiplyScalar(s){this.r*=s;this.g*=s;this.b*=s;return this;} }
  class Inst {
    constructor(geo, mat, count) {
      this.geometry = geo; this.material = mat;
      this.capacity = count; this.count = count; this.visible = true;
      this.instanceMatrix = attr(16, 'matrix');
      this.instanceColor = null; this.colors = [];
    }
    setMatrixAt() {}
    setColorAt(i, c) {
      if (!this.instanceColor) this.instanceColor = attr(3, 'color');
      this.colors[i] = c.r;
    }
    dispose() {} removeFromParent() {}
  }
  class Group { constructor(){this.children=[];this.visible=true;}
    add(c){this.children.push(c);} removeFromParent(){} }
  const THREE = { Group, InstancedMesh: Inst, PointLight: Pt,
    PlaneGeometry: class { dispose(){} },
    CircleGeometry: class { dispose(){} },
    MeshBasicMaterial: class { constructor(o){Object.assign(this,o);}
      dispose(){} },
    Matrix4: Mat4, Quaternion: Quat, Vector3: V3, Euler, Color: Col,
    AdditiveBlending: 2, DoubleSide: 2, SRGBColorSpace: 'srgb' };
  const pos = [];
  for (const l of lamps)
    pos.push(l.x, l.y, l.z, l.x + 0.1, l.y, l.z, l.x, l.y, l.z + 0.1);
  const glare = createLightGlare({ THREE, scale: 1, lift: 0,
    texture: { dispose(){} },
    parts: [{ name: 'TrafficLights', geometry: { attributes:
      { position: { array: new Float32Array(pos), count: pos.length / 3 } },
      index: null } }] });
  glare.setLevel(1);
  /* drive east along the row, camera facing +x */
  const q = { x: 0, y: -Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };
  ranges.length = 0;
  glare.update({ position: { x: 50, y: 4.1, z: 0 }, quaternion: q });
  const meshes = glare.group.children.filter(c => c instanceof Inst);
  ok(meshes.length === 2 && meshes.every(m => m.count > 10),
    'halos+pools compacted to visible lamps',
    meshes.map(m => m.count).join('/'));
  /* every upload range must span count*itemSize ELEMENTS */
  const expect = [];
  meshes.forEach(m => {
    expect.push(m.count * 16); expect.push(m.count * 3);
  });
  const got = ranges.map(r => r.count).sort((a, b) => a - b);
  ok(JSON.stringify(got) === JSON.stringify(expect.sort((a, b) => a - b)),
    'updateRanges = count*itemSize elements (was count: 1/16 uploaded)',
    'got ' + got.join(',') + ' want ' + expect.join(','));
  /* forward lamps carry non-black flare colour */
  const halos = meshes.find(m => m.name === 'lampHalos') || meshes[1];
  const lit = halos.colors.slice(0, halos.count).filter(v => v > 0.01);
  ok(lit.length > 10, 'forward lamp flares have alpha > 0',
    lit.length + '/' + halos.count);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
