import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHASE_CAMERA_DEFAULTS, createChaseCamera,
  chaseFovForAspect, estimateCarWidthFraction
} from '../js/systems/chaseCamera.js';
import {
  FIXED_HDRI_ROTATION_Y, skyRotationYForState, applyFixedSkyOrientation
} from '../js/systems/skyOrientation.js';

let passed = 0;
function ok(cond, msg){ assert(cond, msg); passed++; }
function near(a, b, eps, msg){
  assert(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`); passed++;
}
function fakeCamera(aspect = 16 / 9){
  return {
    fov: 58, aspect, near: 0.3,
    position: { x: 0, y: 0, z: 0,
      set(x, y, z){ this.x = x; this.y = y; this.z = z; } },
    lookTarget: null, projections: 0,
    lookAt(x, y, z){ this.lookTarget = { x, y, z }; },
    updateProjectionMatrix(){ this.projections++; }
  };
}
const car = (over = {}) => Object.assign({
  x: 0, y: 1.6, z: 0, heading: Math.PI / 2, /* east, +X */
  vx: 0, vz: 0, speed: 0, yawRate: 0, slipAngle: 0
}, over);

/* Reference framing maths */
near(chaseFovForAspect(42, 16 / 9), 42, 0.01, '16:9 keeps 42deg');
ok(chaseFovForAspect(42, 4 / 3) > 52 && chaseFovForAspect(42, 4 / 3) < 55,
  '4:3 widens to preserve horizontal framing');
ok(chaseFovForAspect(42, 0.5) <= 74, 'portrait FOV capped');
const frac = estimateCarWidthFraction(
  CHASE_CAMERA_DEFAULTS.baseDistance, 42, 16 / 9, 1.39, 3.45);
ok(frac > 0.30 && frac < 0.38, `car ~34% frame width raised cam (${frac})`);

/* Stationary framing: behind (west of) an east-facing car, low, 42deg */
{
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, {});
  chase.activate(car());
  near(cam.position.x, -4.8, 0.01, 'camera 4.8m behind centre');
  near(cam.position.y, 1.6 + 1.18, 0.01, 'camera raised height');
  near(cam.position.z, 0, 0.01, 'centred laterally');
  near(cam.fov, 42, 0.01, 'long-focal FOV applied');
  ok(cam.lookTarget.x > 3 && cam.lookTarget.y < cam.position.y,
    'looks ahead and down: road visible over the car');
  chase.deactivate();
  near(cam.fov, 58, 0.01, 'previous FOV restored for top/orbit');
}

/* Speed framing is subtle: pull back + widen, never to old 12m/58 */
{
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, {});
  chase.activate(car());
  let out;
  for (let i = 0; i < 240; i++)
    out = chase.update(1 / 60, car({ x: i * 0.5, vx: 30, speed: 30 }));
  ok(out.distance > 4.9 && out.distance < 5.3, 'speed pull-back ~5.1m');
  ok(out.fov > 66 && out.fov < 71, 'speed FOV ~70deg dramatic at top speed');
}

/* Drift: camera yaw pulled toward velocity, capped */
{
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, {});
  chase.activate(car());
  let out;
  /* heading east, velocity 40deg off heading */
  const a = Math.PI / 2 + 0.7;
  for (let i = 0; i < 180; i++)
    out = chase.update(1 / 60, car({
      vx: Math.sin(a) * 18, vz: Math.cos(a) * 18, speed: 13.8 }));
  const offset = out.yaw - Math.PI / 2;
  ok(offset > 0.08, 'drift pulls camera toward travel direction');
  ok(offset <= CHASE_CAMERA_DEFAULTS.maxDriftYawOffset + 1e-6,
    'drift yaw offset capped at 28deg');
}

/* Reverse: no instant flip; sustained reverse swings around capped */
{
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, {});
  chase.activate(car());
  let out = chase.update(1 / 60, car({ vx: -4, speed: -4 }));
  ok(!out.reversing, 'brief reverse does not swing camera');
  for (let i = 0; i < 180; i++)
    out = chase.update(1 / 60, car({ vx: -4, speed: -4 }));
  ok(out.reversing, 'sustained reverse engages swing-around');
  ok(Math.abs(Math.abs(out.yaw - Math.PI / 2) - Math.PI) < 0.05,
    'camera ends in front, looking back along travel');
  for (let i = 0; i < 180; i++)
    out = chase.update(1 / 60, car({ vx: 6, speed: 6 }));
  ok(!out.reversing, 'forward driving returns to chase');
}

/* Incline ground clamp: deck rising behind car lifts camera clear */
{
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, {
    groundHeightAt: (x) => 1.6 + Math.max(0, -x) * 0.55 /* steep rise west */
  });
  chase.activate(car());
  const out = chase.update(1 / 60, car());
  ok(out.position.y >= 1.6 + 4.8 * 0.55 + 0.45 - 1e-9,
    `camera clamped above rising deck (${out.position.y})`);
}

/* Rev 14 low camera: crest / ramp descent / bridge clamp.
   Car heading east (+X); camera sits west of it. */
{
  /* Crest: car on top (y=10), deck falls away behind/ahead.
     Camera keeps low framing, never below deck+clearance. */
  const deck = (x) => 10 - Math.max(0, Math.abs(x) - 2) * 0.45;
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, { groundHeightAt: deck });
  chase.activate(car({ y: 10 }));
  const out = chase.update(1 / 60, car({ y: 10 }));
  ok(out.position.y >= deck(out.position.x) + 0.45 - 1e-9,
    `crest: camera clear of deck (${out.position.y})`);
  ok(out.position.y < 10 + 1.8,
    `crest: framing stays low (${out.position.y})`);
}
{
  /* Ramp descent: deck rises steeply behind the car (25 deg).
     Clamp lifts camera clear; once on flat it settles back low. */
  const ramp = (x) => 1.6 + Math.max(0, -x) * 0.466;
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, { groundHeightAt: ramp });
  chase.activate(car());
  let out = chase.update(1 / 60, car());
  ok(out.position.y >= ramp(out.position.x) + 0.45 - 1e-9,
    `descent: camera clear of rising deck (${out.position.y})`);
  const flat = createChaseCamera(fakeCamera(), {});
  flat.activate(car());
  for (let i = 0; i < 120; i++) out = flat.update(1 / 60, car());
  near(out.position.y, 1.6 + 1.18, 0.05, 'flat: settles back to raised height');
}
{
  /* Bridge deck: flat at y=13.8, low framing preserved. */
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, { groundHeightAt: () => 13.8 });
  chase.activate(car({ y: 13.8 }));
  const out = chase.update(1 / 60, car({ y: 13.8 }));
  near(out.position.y, 13.8 + 1.18, 0.01, 'bridge: raised height above deck');
}

/* Obstruction hook pulls camera in before a pole/railing */
{
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, { findObstruction: () => 0.6 });
  chase.activate(car());
  const out = chase.update(1 / 60, car());
  ok(Math.abs(cam.position.x) < 4.5 && Math.abs(cam.position.x) >= 2.6,
    'camera pulled in, never inside min distance');
  ok(out.distance === CHASE_CAMERA_DEFAULTS.baseDistance,
    'obstruction does not corrupt smoothed distance state');
}

/* Teleport/reset snaps instead of swooping across the island */
{
  const cam = fakeCamera();
  const chase = createChaseCamera(cam, {});
  chase.activate(car());
  chase.update(1 / 60, car({ x: 500, z: 500, heading: 0 }));
  near(cam.position.z, 500 - 4.8, 0.01, 'snap behind reset car');
}

/* Zoom is API/+/- only: no wheel listener anywhere in the module */
{
  const src = readFileSync(new URL('../js/systems/chaseCamera.js',
    import.meta.url), 'utf8');
  ok(!/addEventListener\(\s*['"]wheel|onwheel/i.test(src),
    'no wheel handling (radio owns scroll)');
  const chase = createChaseCamera(fakeCamera(), {});
  near(chase.setZoomScale(99), CHASE_CAMERA_DEFAULTS.maxZoomScale, 1e-9,
    'zoom clamped far');
  near(chase.setZoomScale(0), CHASE_CAMERA_DEFAULTS.minZoomScale, 1e-9,
    'zoom clamped close');
}

/* HDRI orientation is constant for every hour/azimuth/scrub state */
{
  for (const s of [{ hour: 18.55, az: 290 }, { hour: 19.4, az: 298 },
                   { hour: 20.5, az: 150 }, { hour: 0, az: 215 },
                   { hour: 12, az: 180 }, null, undefined])
    near(skyRotationYForState(s), FIXED_HDRI_ROTATION_Y, 0,
      'fixed HDRI rotation');
  const scene = {
    backgroundRotation: { v: 9, set(x, y, z){ this.v = y; } },
    environmentRotation: { v: 9, set(x, y, z){ this.v = y; } }
  };
  applyFixedSkyOrientation(scene);
  near(scene.backgroundRotation.v, -2.688, 0, 'bg rotation fixed');
  near(scene.environmentRotation.v, -2.688, 0, 'env rotation fixed');
}

console.log(`cameraSky.test.mjs: ${passed} checks passed`);
