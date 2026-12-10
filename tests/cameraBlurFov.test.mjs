/* Rev 13: camera pitch / speed FOV / motion blur unit tests.
   Run: node tests/cameraBlurFov.test.mjs */
import { CHASE_CAMERA_DEFAULTS as C, chasePitchDeg, chaseFovForSpeed,
  createChaseCamera } from '../js/systems/chaseCamera.js';
import { MOTION_BLUR_DEFAULTS as B, blurPxForSpeed }
  from '../js/systems/motionBlur.js';

let pass = 0, fail = 0;
function ok(cond, name){
  if (cond){ pass++; } else { fail++; console.log('FAIL:', name); }
}
function near(a, b, eps){ return Math.abs(a - b) <= (eps || 0.01); }

/* --- Pitch: Rev 14 low camera. Axis pitch is shallower than
   Rev 13 (14.2 deg) because height dropped 2.95 -> 1.55 -> 1.22 m;
   the low height is what hides the roof. --- */
const pitchRest = chasePitchDeg(C.baseDistance, C.baseHeight,
  C.baseLookAhead, C.baseLookHeight);
const pitchSpeed = chasePitchDeg(C.speedDistance, C.speedHeight,
  C.speedLookAhead, C.speedLookHeight);
ok(pitchRest > 2.5 && pitchRest < 5.5, 'rest pitch ~3.8deg: ' + pitchRest.toFixed(1));
ok(pitchSpeed > 2.5 && pitchSpeed < 5.5, 'speed pitch ~3.6deg: ' + pitchSpeed.toFixed(1));
ok(C.baseHeight > 1.1 && C.baseHeight < 1.25 && C.speedHeight > 1.2 && C.speedHeight < 1.4,
  'camera low: rest/speed height ' + C.baseHeight + '/' + C.speedHeight);
ok(C.baseDistance > 4.5 && C.baseDistance < 5.2, 'camera a little back: ' + C.baseDistance + 'm behind centre');

/* --- FOV curve --- */
ok(near(chaseFovForSpeed(0), 42), 'FOV rest 42');
ok(near(chaseFovForSpeed(4), 42), 'FOV deadzone edge 42');
ok(near(chaseFovForSpeed(-4), 42), 'FOV reverse deadzone 42');
ok(near(chaseFovForSpeed(22.35), 70), 'FOV top speed 70 dramatic');
ok(near(chaseFovForSpeed(60), 70), 'FOV clamps above top speed');
const fovMid = chaseFovForSpeed(13);
ok(fovMid > 52 && fovMid < 62, 'FOV mid dramatic ~57: ' + fovMid.toFixed(1));
let mono = true, prev = 0;
for (let s = 0; s <= 40; s += 0.5){
  const f = chaseFovForSpeed(s);
  if (f < prev - 1e-9) mono = false;
  prev = f;
}
ok(mono, 'FOV monotonic in speed');
/* No pumping: +-1 m/s wobble at town speed moves desired FOV
   < 1deg, and fovRate damping (checked below) filters it further */
ok(Math.abs(chaseFovForSpeed(8) - chaseFovForSpeed(7)) < 1.6,
  'FOV wobble at town speed is small');

/* --- Blur curve --- */
ok(blurPxForSpeed(0) === 0, 'blur zero at rest');
ok(blurPxForSpeed(6) === 0, 'blur zero at start speed');
ok(near(blurPxForSpeed(22.35), B.maxBlurPx), 'blur full at top speed');
ok(blurPxForSpeed(14) > 0.8 && blurPxForSpeed(14) < 3.2,
  'blur mid: ' + blurPxForSpeed(14).toFixed(2));
ok(B.maxBlurPx <= 4.5, 'blur capped (<=4.5px)');

/* --- Integrated chase update: framing + FOV easing --- */
function fakeCam(){
  return { fov: 55, aspect: 16 / 9, near: 0.5,
    position: { x: 0, y: 0, z: 0,
      set(x, y, z){ this.x = x; this.y = y; this.z = z; } },
    lookAt(){}, updateProjectionMatrix(){} };
}
const cam = fakeCam();
const chase = createChaseCamera(cam, {});
chase.activate({ x: 0, y: 1.6, z: 0, heading: 0, vx: 0, vz: 0, speed: 0 });
let r = chase.update(0.016,
  { x: 0, y: 1.6, z: 0, heading: 0, vx: 0, vz: 0, speed: 0 });
ok(near(r.fov, 42, 0.5), 'applied FOV rest ~42: ' + r.fov.toFixed(1));
ok(r.position.y > 1.6 + 1.1 && r.position.y < 1.6 + 1.26,
  'camera low: y=' + r.position.y.toFixed(2));
ok(r.lookAt.y < 1.6 + 0.8, 'look point low: y=' + r.lookAt.y.toFixed(2));
ok(r.pitchDeg > 2.5 && r.pitchDeg < 5.5, 'reported pitch ~3.8: ' + r.pitchDeg.toFixed(1));
/* Accelerate to top speed over 4 s: FOV eases to ~70, no jump */
let maxStep = 0, prevFov = r.fov;
for (let i = 0; i < 240; i++){
  const sp = Math.min(22.35, i * 0.15);
  r = chase.update(1 / 60, { x: 0, y: 1.6, z: i * 0.4, heading: 0,
    vx: 0, vz: sp, speed: sp });
  maxStep = Math.max(maxStep, Math.abs(r.fov - prevFov));
  prevFov = r.fov;
}
ok(r.fov > 67 && r.fov <= 70.01, 'applied FOV top ~70: ' + r.fov.toFixed(1));
ok(maxStep < 0.45, 'FOV per-frame step smooth: ' + maxStep.toFixed(3));
ok(r.distance > 4.9 && r.distance < 5.3, 'pulled back at speed: ' + r.distance.toFixed(2));
/* Decelerate: FOV returns to 42 */
for (let i = 0; i < 300; i++)
  r = chase.update(1 / 60, { x: 0, y: 1.6, z: 100, heading: 0,
    vx: 0, vz: 0, speed: 0 });
ok(near(r.fov, 42, 0.3), 'FOV returns to 42: ' + r.fov.toFixed(2));
/* Zoom keys still work, wheel untouched (no wheel listener in module) */
chase.setZoomScale(0.82);
r = chase.update(0, { x: 0, y: 1.6, z: 100, heading: 0, vx: 0, vz: 0, speed: 0 });
ok(r.distance < C.baseDistance, 'zoom-in shortens distance');

console.log(`cameraBlurFov: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
