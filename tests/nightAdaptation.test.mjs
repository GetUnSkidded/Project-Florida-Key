/* Night brightness + directional eye adaptation (Rev 26).
   Run: node tests/nightAdaptation.test.mjs (artifact root). */
import { NIGHT_ADAPTATION, cameraForward, estimateViewGlare,
  adaptationTarget, createNightAdaptation }
  from '../js/systems/nightAdaptation.js';
import { chooseStreetLamps, createStreetLightsPool,
  STREET_LIGHTS_POOL, streetLightIlluminance, streetLampWeights }
  from '../js/systems/streetLightsPool.js';
import { LIGHT_GLARE_DEFAULTS } from '../js/systems/lightGlare.js';
import { CAR_LIGHTS_DEFAULTS } from '../js/entities/carLightsMath.js';
import { SIGNAL_LIGHTS, signalLightIntensity }
  from '../js/systems/signalLights.js';
import { SIGNAL_GLARE } from '../js/systems/trafficFurniture.js';
import { sampleTimeCycle } from '../js/systems/timeCycle.js';

let pass = 0, fail = 0;
function ok(c, label, extra) {
  if (c) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const cam = { x: 0, y: 2, z: 0 };
const fwd = { x: 0, y: 0, z: -1 }; /* looking -Z */

/* camera forward from quaternion */
ok(near(cameraForward({ x: 0, y: 0, z: 0, w: 1 }).z, -1),
  'identity quaternion faces -Z');
const yawPi = cameraForward({ x: 0, y: 1, z: 0, w: 0 });
ok(near(yawPi.z, 1, 1e-9), '180deg yaw faces +Z (looking back)');

/* glare estimate: centred bright source vs off-axis/behind/away */
const headlight = [{ x: 0, y: 1.5, z: -7, fx: 0, fz: 1, intensity: 18 }];
const gInto = estimateViewGlare(cam, fwd, headlight);
ok(gInto > 0.8, 'looking INTO headlight: high glare', gInto.toFixed(3));
ok(estimateViewGlare(cam, { x: 0, y: 0, z: 1 }, headlight) === 0,
  'source behind camera: no glare (driving forward case)');
ok(estimateViewGlare(cam, fwd,
  [{ x: 30, y: 6, z: -10, intensity: 1 }]) < 0.05,
  'lamp far off-axis: negligible glare');
ok(estimateViewGlare(cam, fwd,
  [{ x: 0, y: 5, z: -20, fx: 0, fz: -1, intensity: 2.2 }]) === 0,
  'signal emitting away from camera: no glare');
const lampsAhead = [];
for (let i = 0; i < 8; i++)
  lampsAhead.push({ x: i % 2 ? 8 : -8, y: 7, z: -20 - i * 18, intensity: 1 });
const gRoad = estimateViewGlare(cam, fwd, lampsAhead);
ok(gRoad > 0 && gRoad < 0.45,
  'lit road ahead: moderate glare only', gRoad.toFixed(3));

/* target: day unchanged, night lift forward, darken into light */
ok(adaptationTarget(0, 1) === 1, 'day: factor exactly 1');
ok(adaptationTarget(0.15, 0) === 1, 'golden hour: no adaptation yet');
const tForward = adaptationTarget(1, gRoad);
const tInto = adaptationTarget(1, gInto);
ok(tForward > 1.03, 'night facing lit road: brighter', tForward.toFixed(3));
ok(tInto < 0.85, 'night looking into light: surroundings darken',
  tInto.toFixed(3));
ok(adaptationTarget(1, 0) === NIGHT_ADAPTATION.lift,
  'dark direction: full lift');
ok(adaptationTarget(1, 1) >= NIGHT_ADAPTATION.minFactor &&
   adaptationTarget(1, 0) <= NIGHT_ADAPTATION.maxFactor,
  'factor clamped subtle');

/* controller: smoothing asymmetric, exposure applied, disabled */
{
  const renderer = { toneMappingExposure: 0 };
  let sources = headlight;
  const adapt = createNightAdaptation(
    { renderer, getSources: () => sources });
  const camera = { position: cam, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
  let r = adapt.update(1 / 60, camera,
    { baseExposure: 1.0, streetLevel: 1, enabled: true });
  ok(r.factor > 0.95 && r.factor < 1,
    'no instant snap on first frame', r.factor.toFixed(3));
  for (let i = 0; i < 180; i++)
    r = adapt.update(1 / 60, camera,
      { baseExposure: 1.0, streetLevel: 1, enabled: true });
  ok(r.factor < 0.85 && near(renderer.toneMappingExposure, r.factor),
    'settles darkened, exposure = base*factor', r.factor.toFixed(3));
  sources = [];
  const before = r.factor;
  for (let i = 0; i < 60; i++)
    r = adapt.update(1 / 60, camera,
      { baseExposure: 1.0, streetLevel: 1, enabled: true });
  ok(r.factor > before && r.factor < NIGHT_ADAPTATION.lift,
    'brightening recovery is gradual (1s not full)',
    before.toFixed(3) + '->' + r.factor.toFixed(3));
  for (let i = 0; i < 600; i++)
    r = adapt.update(1 / 60, camera,
      { baseExposure: 1.05, streetLevel: 0, enabled: true });
  ok(near(r.factor, 1, 0.01) &&
     near(renderer.toneMappingExposure, 1.05, 0.02),
    'day returns to base exposure exactly');
  r = adapt.update(1 / 60, camera,
    { baseExposure: 1.0, streetLevel: 1, enabled: false });
  ok(r.target === 1, 'disabled (top-down): target neutral');
}

/* street-light real pool: choice + stubbed lights */
{
  const lamps = [
    { x: 5, y: 7, z: 0 }, { x: 15, y: 7, z: 0 },
    { x: 30, y: 7, z: 0 }, { x: 200, y: 7, z: 0 }];
  const chosen = chooseStreetLamps(lamps, cam, 4, []);
  ok(chosen.length === 3 && chosen[0] === 0,
    'nearest lamps chosen, out-of-range excluded', chosen.join(','));
  class Vec { set(x, y, z) { this.x = x; this.y = y; this.z = z; } }
  class Pt { constructor(c, i, d, dec) {
    this.intensity = i; this.distance = d; this.decay = dec;
    this.position = new Vec(); } }
  const pool = createStreetLightsPool(
    { THREE: { PointLight: Pt }, positions: lamps, color: 0xffc98a });
  ok(pool.slots.length === STREET_LIGHTS_POOL.pool,
    'fixed pool of real street lights');
  for (let i = 0; i < 40; i++) pool.update(cam, 1);
  const lit = pool.slots.filter(s => s.light.intensity > 1);
  ok(lit.length === 3 &&
     lit.every(s => s.light.intensity <= STREET_LIGHTS_POOL.intensity),
    'nearest lamps emit real light at night', '' + lit.length);
  pool.setOff();
  ok(pool.slots.every(s => s.light.intensity === 0), 'day: pool off');
}

/* range/brightness constants (Rev 26; Rev30/85 streetlight
   range: user — road lights only bright up close) */
ok(LIGHT_GLARE_DEFAULTS.poolDiameter <= 21 &&
   LIGHT_GLARE_DEFAULTS.poolOpacity <= 0.10 &&
   LIGHT_GLARE_DEFAULTS.fadeFar[0] >= 160 &&
   LIGHT_GLARE_DEFAULTS.fadeFar[1] >= 380 &&
   LIGHT_GLARE_DEFAULTS.poolFadeFar[1] >= 340,
  'pool decal wide/flat/low-peak, halo range cut (Rev34)');
ok(STREET_LIGHTS_POOL.pool === 6 &&
   STREET_LIGHTS_POOL.range >= 160 &&
   STREET_LIGHTS_POOL.distance >= 200 &&
   STREET_LIGHTS_POOL.decay <= 0.25,
  'pooled real lights: 6 = 3 pairs, flatter decay (Rev34)');
/* Rev32 (94) scene illuminance Rev31 (4.2/160/0.7) ->
   (3.0/200/0.5): 6 m 1.20->1.22 (close ~flat, no hotspot),
   15 m 0.63->0.77, 30 m 0.39->0.55, 60 m 0.23->0.38,
   100 m 0.12->0.26, 150 m 0.01->0.11. This pooled-light
   system is what brightens the scene near lamps (user
   clarification); night adaptation darkens into lamps and
   was deliberately not widened. Row sum (14.3 m spacing,
   4 nearest, incidence cos): under 2.64->2.83, midway
   2.18->2.45, min/max 0.82->0.86. */
{
  const old = { intensity: 4.2, distance: 160, decay: 0.7 };
  const ill = d => streetLightIlluminance(d);
  /* Rev33 (96): intensity 3.0->3.25 offsets weighted slots'
     lower mean; single-lamp 6 m rises 1.22->1.33 (+9%), while
     the weighted row peak (below) stays under Rev31's. */
  ok(ill(6) > 1.1 && ill(6) < 1.4 &&
     Math.abs(ill(6) - streetLightIlluminance(6, old)) < 0.15,
    'close range ~unchanged at 6 m (no hotspot)', ill(6).toFixed(3));
  /* Rev34: decay 0.25/I1.89 keeps 6 m at Rev31 level while
     30-100 m lift hard (spatial field flattening). */
  ok(ill(15) > 1.15 * streetLightIlluminance(15, old),
    '15 m scene light up >15% (0.63 -> ~0.77)', ill(15).toFixed(3));
  ok(ill(30) > 1.3 * streetLightIlluminance(30, old),
    '30 m scene light up >30% (0.39 -> ~0.55)', ill(30).toFixed(3));
  ok(ill(60) > 1.5 * streetLightIlluminance(60, old),
    '60 m scene light up >50% (0.23 -> ~0.38)', ill(60).toFixed(3));
  ok(ill(100) > 2 * streetLightIlluminance(100, old),
    '100 m scene light >2x (0.12 -> ~0.26)', ill(100).toFixed(3));
  ok(ill(190) > 0 && ill(200) === 0, 'reach to 200 m cutoff (was 160)');
  ok(ill(10) / ill(60) < 3,
    'falloff evened: 10 m/60 m ratio <3 (Rev31 ~4.1)',
    (ill(10) / ill(60)).toFixed(1));
  const lamps = [];
  for (let i = -8; i <= 8; i++) { lamps.push([i * 14.3, -2.06]); lamps.push([i * 14.3, 2.06]); }
  /* Rev33 (96): current row = WEIGHTED slots (what the pool
     actually emits); opts row = old instant nearest-4 ideal. */
  const lampObjs = lamps.map(([lx, ly]) => ({ x: lx, y: 6.1, z: ly }));
  const row = (x, opts) => {
    if (opts) return lamps.map(([lx, ly]) => {
        const d = Math.hypot(x - lx, ly, 6.1);
        return [d, streetLightIlluminance(d, opts) * 6.1 / d];
      }).sort((a, b) => a[0] - b[0]).slice(0, 4)
      .reduce((a, e) => a + e[1], 0);
    return streetLampWeights(lampObjs, { x, y: 0, z: 0 }, STREET_LIGHTS_POOL.pool)
      .reduce((a, e) => {
        const p = lampObjs[e.index];
        const d = Math.hypot(x - p.x, p.z, 6.1);
        return a + e.weight * streetLightIlluminance(d) * 6.1 / d;
      }, 0);
  };
  let mn = Infinity, mx = 0;
  for (let x = 0; x <= 14.3; x += 0.25) { const v = row(x); mn = Math.min(mn, v); mx = Math.max(mx, v); }
  ok(mn / mx >= 0.78, 'weighted row min/max >=0.78 (Rev34 spatial field)', (mn / mx).toFixed(2));
  ok(row(7.15) > 1.1 * row(7.15, old),
    'midway scene light >1.1x Rev31 (continuity without decal)',
    row(7.15).toFixed(2) + ' vs ' + row(7.15, old).toFixed(2));
  ok(row(0) < 1.35 * row(0, old),
    'under-lamp scene light <1.35x Rev31 (6 slots, mean matched at car)',
    row(0).toFixed(2) + ' vs ' + row(0, old).toFixed(2));
}
ok(CAR_LIGHTS_DEFAULTS.spotDistance >= 74 &&
   CAR_LIGHTS_DEFAULTS.spotIntensity >= 115,
  'headlight beam longer/brighter');
ok(SIGNAL_LIGHTS.nightIntensity === 82 &&
   signalLightIntensity(1, 'red') === 82 &&
   SIGNAL_LIGHTS.distance >= 88 && SIGNAL_LIGHTS.range >= 125,
  'signal emission stronger/farther');
ok(SIGNAL_GLARE.nightAlpha >= 0.52 && SIGNAL_GLARE.farEnd >= 430 &&
   SIGNAL_GLARE.dayAlpha === 0.30,
  'signal glare night up, day preserved');

/* night keyframes brighter, sky still black, sunset untouched */
{
  const night = sampleTimeCycle(23), sunset = sampleTimeCycle(18.75);
  ok(night.exposure >= 1.0 && night.hemiI >= 0.3 && night.env >= 0.02,
    'night exposure/hemi/env lifted');
  ok(night.bg <= 0.00035, 'night sky bg unchanged (black)');
  ok(sunset.exposure === 1.12 && sunset.bg === 1.15,
    'sunset keyframe untouched');
  ok(sampleTimeCycle(12).exposure === 1.05, 'noon untouched');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
