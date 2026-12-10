/* Night glare + crosswalk collision regression tests.
   Run: node tests/nightGlare.test.mjs (from artifact root after
   integration; staged copy mirrors that layout). */
import { buildGroundIndex, createRaycastGround, classifyDrivablePart }
  from '../js/systems/groundRaycast.js';
import { buildColliders, classifyPart } from '../js/systems/colliderBuilder.js';
import { createVehiclePhysics } from '../js/systems/vehiclePhysics.js';
import { extractLampPositions, glareAlpha, poolAlpha, poolFalloff, LIGHT_GLARE_DEFAULTS }
  from '../js/systems/lightGlare.js';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
function near(a, b, eps, label) { ok(Math.abs(a - b) <= eps, label, a + ' vs ' + b); }

function quad(name, a, b, c, d) {
  const pos = new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]);
  return { name, geometry: { attributes: { position: { array: pos, count: 6 } }, index: null } };
}
const OPTS = { scale: 1, lift: 0 };

/* --- classification: paint is not ground, pads still are --- */
ok(classifyDrivablePart('Crossing') === null, 'Crossing excluded from ground index');
ok(classifyDrivablePart('ZebraCrossing') === null, 'zebra excluded');
ok(classifyDrivablePart('LaneMarking') === 'road', 'LaneMarking (intersection pads) still road');
ok(classifyDrivablePart('Lane') === 'road', 'Lane pads still road');
ok(classifyDrivablePart('Asphalt') === 'road', 'asphalt still road');
ok(classifyDrivablePart('Pavement') === 'pavement', 'pavement still drivable');
ok(classifyDrivablePart('Detail') === null, 'poles still excluded');
ok(classifyPart('Crossing') === 'ground', 'colliderBuilder: Crossing is ground class (no colliders)');

/* --- raycast: tyre rests under the paint ---
   Real lifts: asphalt 0, intersection pad +0.10, crossing +0.16. */
{
  const idx = buildGroundIndex([
    quad('Asphalt', [-20, 0, -20], [20, 0, -20], [20, 0, 20], [-20, 0, 20]),
    quad('Lane', [-4, 0.10, -6], [4, 0.10, -6], [4, 0.10, 6], [-4, 0.10, 6]),
    quad('Crossing', [-1.5, 0.16, -6], [1.5, 0.16, -6], [1.5, 0.16, 6], [-1.5, 0.16, 6]),
    quad('Crossing', [8, 0.16, -6], [11, 0.16, -6], [11, 0.16, 6], [8, 0.16, 6]),
  ], OPTS);
  near(idx.raycastDown(0, 0, 0.3, {}).y, 0.10, 1e-6,
    'over crossing on pad: rests on pad (0.10), not paint (0.16)');
  near(idx.raycastDown(9.5, 0, 0.3, {}).y, 0, 1e-6,
    'over crossing on asphalt: rests on asphalt (0), not paint (0.16)');
  near(idx.raycastDown(3, 0, 0.3, {}).y, 0.10, 1e-6, 'pad itself unchanged');
  ok(idx.stats.parts.find(p => p.name === 'Crossing').tag === null,
    'ground index stats: Crossing untagged');
}

/* --- colliders: crossing makes none, kerb/pole still do --- */
{
  const box = (name, cx, cy, cz, sx, sy, sz) => {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2,
          z0 = cz - sz / 2, z1 = cz + sz / 2;
    const v = [x0,y0,z0, x1,y0,z0, x1,y1,z0, x0,y1,z0, x0,y0,z1, x1,y0,z1, x1,y1,z1, x0,y1,z1];
    const idx = [0,1,2, 0,2,3, 4,6,5, 4,7,6, 0,4,5, 0,5,1, 1,5,6, 1,6,2, 2,6,7, 2,7,3, 3,7,4, 3,4,0];
    return { name, geometry: { attributes: { position: { array: new Float32Array(v), count: 8 } },
      index: { array: new Uint32Array(idx), count: idx.length } } };
  };
  const only = buildColliders([box('Crossing', 0, 0.08, 0, 3, 0.16, 12)], OPTS);
  ok(only.colliders.length === 0, 'Crossing geometry -> 0 colliders', JSON.stringify(only.stats.byTag));
  const pave = buildColliders([box('Pavement', 0, 0.1, 0, 4, 0.2, 12)], OPTS);
  ok(pave.colliders.length > 0 && pave.stats.byTag.kerb > 0,
    'pavement kerb colliders preserved', JSON.stringify(pave.stats.byTag));
}

/* --- drive over a crosswalk: no bump, no speed loss ---
   Shipped physics + shipped raycast ground; asphalt at y=0 with
   a +0.16 crossing band across the lane (the shipped lift). */
{
  const idx = buildGroundIndex([
    quad('Asphalt', [-60, 0, -10], [60, 0, -10], [60, 0, 10], [-60, 0, 10]),
    quad('Crossing', [-1.5, 0.16, -10], [1.5, 0.16, -10], [1.5, 0.16, 10], [-1.5, 0.16, 10]),
    quad('Crossing', [12, 0.16, -10], [15, 0.16, -10], [15, 0.16, 10], [12, 0.16, 10]),
  ], OPTS);
  const fallback = { sample(x, z, r, out) { out = out || {}; out.y = 0; out.terrainY = 0;
    out.deckWeight = 0; out.distToRoad = 99; out.gradX = 0; out.gradZ = 0;
    out.surface = 'grass'; out.grip = 0.74; out.drag = 0; out.rough = 0.05; return out; } };
  const ground = createRaycastGround({ index: idx, fallback });
  const phys = createVehiclePhysics({ ground, spawn: { x: -25, z: 0, heading: Math.PI / 2 } });
  let maxY = -Infinity, minY = Infinity, speedBefore = 0, speedAfter = 0, crossed = false;
  for (let t = 0; t < 8; t += 1 / 60) {
    phys.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    const s = phys.state;
    if (s.x > -8 && s.x < 20) { maxY = Math.max(maxY, s.y); minY = Math.min(minY, s.y); }
    if (s.x < -4) speedBefore = Math.hypot(s.vx, s.vz);
    if (s.x > 4 && !crossed) { speedAfter = Math.hypot(s.vx, s.vz); crossed = true; }
    if (s.x > 22) break;
  }
  ok(crossed, 'car crossed both crosswalks');
  ok(maxY - minY < 0.02, 'no bump over crosswalks (body y range < 2 cm)',
    'range=' + (maxY - minY).toFixed(4));
  ok(speedAfter >= speedBefore, 'no speed loss at crosswalk',
    speedBefore.toFixed(2) + ' -> ' + speedAfter.toFixed(2));
}

/* --- lamp extraction: clusters, Detail ignored, world transform --- */
{
  /* one lamp = 3 small triangles near (10, 4.89, 20); another at
     (-30, 14.65, -40) (bridge height); a Detail pole between. */
  const tri = (cx, cy, cz) => [cx - 0.05, cy, cz, cx + 0.05, cy, cz, cx, cy, cz + 0.08];
  const lampGeo = { attributes: { position: { array: new Float32Array([
    ...tri(10, 4.89, 20), ...tri(10.15, 4.9, 20.1), ...tri(9.9, 4.88, 19.9),
    ...tri(-30, 14.65, -40), ...tri(-29.85, 14.66, -39.9),
  ]), count: 15 } }, index: null };
  const detailGeo = { attributes: { position: { array: new Float32Array([
    ...tri(0, 2, 0), ...tri(0, 4, 0), ...tri(0, 4.89, 0)]), count: 9 } }, index: null };
  const lamps = extractLampPositions([
    { name: 'TrafficLights', geometry: lampGeo },
    { name: 'Detail', geometry: detailGeo },
  ], { scale: 1.25, lift: 1.6 });
  ok(lamps.length === 2, 'two lamp clusters extracted (Detail ignored)', 'got ' + lamps.length);
  const flat = lamps.find(l => Math.abs(l.x - 12.5) < 0.5);
  ok(!!flat, 'flat lamp at world x~12.5');
  if (flat) near(flat.y, 4.89 * 1.25 + 1.6, 0.05, 'flat lamp world y = lens height');
  const bridge = lamps.find(l => l.y > 15);
  ok(!!bridge, 'bridge lamp extracted at bridge height');
  ok(extractLampPositions([], {}).length === 0, 'no parts -> no lamps (safe)');
}

/* --- alpha curves: day off, dusk ramp, distance fade --- */
{
  ok(glareAlpha(0, 20) === 0, 'daytime: glare off');
  ok(poolAlpha(0, 20) === 0, 'daytime: pool off');
  const dusk = glareAlpha(0.4, 25), night = glareAlpha(1, 25);
  ok(dusk > 0 && dusk < night, 'dusk partial, night full', dusk.toFixed(3) + ' < ' + night.toFixed(3));
  near(night, LIGHT_GLARE_DEFAULTS.haloOpacity, 1e-9, 'night near alpha = haloOpacity');
  ok(glareAlpha(1, 1) < night * 0.2, 'near fade: no blob under the lamp');
  /* Rev30 (85) range: halo full to 220 m (was 130), gone 650
     (was 460); pool full to 190 (was 110), gone 560 (was 360),
     opacity 0.24 (was 0.20). Alpha before -> after at
     10/30/60/100 m: halo 0.72 -> 0.72 (already full),
     pool 0.20 -> 0.24; at 200 m halo 0.64 -> 0.72,
     pool 0.14 -> 0.24; at 300 m halo 0.34 -> 0.66,
     pool 0.03 -> 0.19. */
  near(glareAlpha(1, 100), 0.36, 1e-9, 'halo full 0.36 at 100 m (Rev34, was 0.62 orbs)');
  near(glareAlpha(1, 160), 0.36, 1e-9, 'halo full to 160 m');
  ok(glareAlpha(1, 300) > 0.05 && glareAlpha(1, 300) < 0.16,
    'halo ~0.11 at 300 m (Rev34)', glareAlpha(1, 300).toFixed(3));
  ok(glareAlpha(1, 370) > 0 && glareAlpha(1, 380) === 0,
    'halo visible 370 m, gone by 380 m');
  near(poolAlpha(1, 100), 0.10, 1e-9, 'pool peak 0.10 at 100 m (Rev34, was 0.18 patch)');
  near(poolAlpha(1, 150), 0.10, 1e-9, 'pool full to 150 m');
  ok(poolAlpha(1, 300) > 0.005 && poolAlpha(1, 300) < 0.03,
    'pool ~0.01 at 300 m', poolAlpha(1, 300).toFixed(3));
  ok(poolAlpha(1, 330) > 0 && poolAlpha(1, 340) === 0,
    'pool visible 330 m, gone by 340 m');
  ok(LIGHT_GLARE_DEFAULTS.poolDiameter === 21, 'pool diameter 21 m midway fill (Rev34)');
  ok(LIGHT_GLARE_DEFAULTS.haloDiameter <= 2.0, 'halo glow not orb (<=2.0 m)');
}

/* --- Rev32 (94): pool decal must NOT wash the floor orange ---
   Lamp row: pole pairs every 14.3 m, lenses lateral +-2.06 m.
   Summed centreline pool alpha Rev31 (26 m flat, 0.20) ->
   Rev32 (13 m tight-core, 0.18): under 0.344 -> 0.060,
   quarter 0.331 -> 0.016, midway 0.303 -> 0.000. Continuity
   between lamps now comes from the pooled REAL lights
   (nightAdaptation test), not the decal. */
{
  const lamps = [];
  for (let i = -8; i <= 8; i++) { lamps.push([i * 14.3, -2.06]); lamps.push([i * 14.3, 2.06]); }
  const D = LIGHT_GLARE_DEFAULTS.poolDiameter, OP = LIGHT_GLARE_DEFAULTS.poolOpacity;
  const row = x => lamps.reduce((a, [lx, ly]) =>
    a + OP * poolFalloff(Math.hypot(x - lx, ly) / (D / 2)), 0);
  ok(row(0) < 0.16, 'centreline under-lamp pool alpha <0.16 (Rev31 0.344)', row(0).toFixed(3));
  ok(row(3.575) < 0.11, 'quarter pool alpha <0.11 (Rev31 0.331)', row(3.575).toFixed(3));
  ok(row(7.15) > 0.04 && row(7.15) < 0.09, 'midway pool fill 0.04-0.09 (Rev33 0, Rev31 0.303)', row(7.15).toFixed(3));
  ok(poolFalloff(0) === 1 && poolFalloff(1) === 0 && poolFalloff(0.5) > 0.2,
    'pool falloff flat enough to overlap midway (Rev34)');
  const sat = c => { const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
    return (Math.max(r, g, b) - Math.min(r, g, b)) / 255; };
  ok(sat(LIGHT_GLARE_DEFAULTS.realLightColor) < 0.32 &&
     sat(LIGHT_GLARE_DEFAULTS.realLightColor) < sat(LIGHT_GLARE_DEFAULTS.color),
    'pooled scene-light colour desaturated (sat ~0.30 vs decal 0.46)',
    sat(LIGHT_GLARE_DEFAULTS.realLightColor).toFixed(2));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
