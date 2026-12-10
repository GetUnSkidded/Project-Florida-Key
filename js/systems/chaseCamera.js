/* js/systems/chaseCamera.js — close, long-focal GTA-style chase cam.
   Pure math + duck-typed camera: no THREE import, no DOM unless the
   integrator explicitly enables +/- zoom keys. Plain mouse wheel is
   deliberately never touched (the radio owns wheel station changes).
   Heading convention matches vehiclePhysics/collision:
   heading 0 = +Z, forward = (sin heading, cos heading) in XZ.
   Target may be physics state {x,y/bodyY,z,heading,vx,vz,speed,
   slipAngle,yawRate,steer} or {position:{x,y,z},heading,velocity}.
   Only chase mode is owned here; top-down (M) and orbit (C) remain
   with the existing camera code. Call deactivate() when leaving
   chase so the previous FOV is restored for those modes. */
import { createCrashShake } from './crashFx.js';
import { CHASE_CAMERA_DEFAULTS, clamp, clamp01, lerp, smooth, damp,
  wrapAngle, dampAngle, moveAngleToward, finite, chaseFovForAspect,
  chaseFovForSpeed, windShakeOffset, chasePitchDeg,
  chaseInclineAngle } from './chaseCameraMath.js';
export { CHASE_CAMERA_DEFAULTS, chaseFovForAspect, estimateCarWidthFraction,
  chasePitchDeg, chaseFovForSpeed, windShakeOffset,
  chaseInclineAngle } from './chaseCameraMath.js';


function readTarget(target){
  var p = target.position || target;
  var v = target.velocity || target;
  var heading = finite(target.heading, 0);
  var vx = finite(v.vx !== undefined ? v.vx : v.x, 0);
  var vz = finite(v.vz !== undefined ? v.vz : v.z, 0);
  var fx = Math.sin(heading), fz = Math.cos(heading);
  var signedSpeed = finite(target.speed, vx * fx + vz * fz);
  return {
    x: finite(p.x, 0),
    y: finite(p.y !== undefined ? p.y : target.bodyY, 0),
    z: finite(p.z, 0),
    heading: heading, vx: vx, vz: vz,
    speed: signedSpeed,
    grounded: target.grounded !== false,
    planarSpeed: Math.hypot(vx, vz),
    yawRate: finite(target.yawRate, 0),
    slipAngle: finite(target.slipAngle, 0),
    pitch: finite(target.pitch, 0) /* alignment, nose-up < 0 */
  };
}

function groundYAt(fn, x, z, refY){
  if (!fn) return null;
  var v = fn(x, z, refY);
  if (v && typeof v === 'object') v = v.y;
  return Number.isFinite(v) ? v : null;
}

export function createChaseCamera(camera, options){
  options = options || {};
  var cfg = {};
  var k;
  for (k in CHASE_CAMERA_DEFAULTS) cfg[k] = CHASE_CAMERA_DEFAULTS[k];
  if (options.config) for (k in options.config) cfg[k] = options.config[k];
  var active = false;
  var previousFov = camera && Number.isFinite(camera.fov) ? camera.fov : null;
  var yaw = null;              /* direction camera looks / travel frame */
  var distance = cfg.baseDistance;
  var height = cfg.baseHeight;
  var fov = cfg.baseFov;
  var look = null;
  var lastCar = null;
  var reverseTime = 0;
  var reversing = false;
  var shakeTime = 0; /* wind-shake phase clock (s) */
  var incline = 0; /* damped slope tilt applied to frame (rad) */
  var crashShake = createCrashShake(); /* Rev 19 impact jolt */
  var zoomScale = clamp(cfg.zoomScale, cfg.minZoomScale, cfg.maxZoomScale);
  function setZoomScale(v){
    zoomScale = clamp(finite(v, 1), cfg.minZoomScale, cfg.maxZoomScale);
    return zoomScale;
  }
  function onKey(e){
    if (!active || !e) return;
    if (e.key === '+' || e.key === '=') setZoomScale(zoomScale - cfg.zoomStep);
    else if (e.key === '-' || e.key === '_') setZoomScale(zoomScale + cfg.zoomStep);
    else if (e.key === '0') setZoomScale(1);
  }
  if (options.bindZoomKeys && typeof window !== 'undefined')
    window.addEventListener('keydown', onKey);
  function activate(target){
    active = true;
    if (camera && Number.isFinite(camera.fov)) previousFov = camera.fov;
    if (target) snap(target);
  }
  function deactivate(restoreFov){
    active = false;
    reverseTime = 0; reversing = false;
    if (restoreFov !== false && camera && previousFov !== null){
      camera.fov = previousFov;
      if (camera.updateProjectionMatrix) camera.updateProjectionMatrix();
    }
  }
  function snap(target){
    var t = readTarget(target);
    yaw = t.heading;
    distance = cfg.baseDistance * zoomScale;
    height = cfg.baseHeight;
    fov = chaseFovForAspect(cfg.baseFov,
      camera && camera.aspect, cfg);
    look = null; lastCar = t; reverseTime = 0; reversing = false;
    incline = chaseInclineAngle(t.pitch, cfg);
    return update(0, target, true);
  }
  function update(dt, target, forceSnap){
    if (!camera || !target) return null;
    dt = clamp(finite(dt, 0), 0, 0.1);
    var t = readTarget(target);
    var jumped = lastCar &&
      Math.hypot(t.x - lastCar.x, t.z - lastCar.z) > cfg.teleportSnapDistance;
    if (yaw === null || jumped || forceSnap){
      yaw = t.heading; look = null; reverseTime = 0; reversing = false;
    }
    lastCar = t;
    /* Reverse swing: only after sustained reversing, then capped yaw
       travel so it reads as a deliberate camera move, not a snap. */
    if (t.speed < cfg.reverseSpeed) reverseTime += Math.max(dt, 0.001);
    else if (t.speed > -0.5) reverseTime = 0;
    if (!reversing && reverseTime >= cfg.reverseDelay) reversing = true;
    if (reversing && t.speed > 1) reversing = false;
    var speedF = smooth(Math.abs(t.speed) / cfg.speedForFullEffect);
    var desiredDistance = lerp(cfg.baseDistance, cfg.speedDistance, speedF);
    var desiredHeight = lerp(cfg.baseHeight, cfg.speedHeight, speedF);
    var desiredLookAhead = lerp(cfg.baseLookAhead, cfg.speedLookAhead, speedF);
    var desiredLookHeight = lerp(cfg.baseLookHeight, cfg.speedLookHeight, speedF);
    var desiredFov = chaseFovForSpeed(t.speed, cfg);
    if (!t.grounded) desiredHeight += cfg.airHeightBonus;
    if (reversing){
      desiredDistance = cfg.reverseDistance;
      desiredHeight = cfg.reverseHeight;
      desiredLookAhead = cfg.reverseLookAhead;
      desiredFov = cfg.baseFov + 2;
    }
    desiredDistance *= zoomScale;
    if (camera.aspect && camera.aspect < 1) desiredDistance *= 1.18;
    /* Desired yaw: car heading, pulled toward velocity heading in a
       drift so the road/travel direction stays framed. */
    var desiredYaw = t.heading;
    if (!reversing && t.planarSpeed > 5){
      var velocityYaw = Math.atan2(t.vx, t.vz);
      var slip = Math.abs(wrapAngle(velocityYaw - t.heading));
      var blend = cfg.driftBlend * smooth((slip - 0.08) / 0.45);
      var offset = clamp(wrapAngle(velocityYaw - t.heading) * blend,
        -cfg.maxDriftYawOffset, cfg.maxDriftYawOffset);
      desiredYaw = t.heading + offset;
    }
    if (!reversing){
      desiredYaw += clamp(t.yawRate * cfg.turnLookOffset,
        -cfg.maxTurnLookOffset, cfg.maxTurnLookOffset);
    } else {
      desiredYaw = t.heading + Math.PI;
    }
    if (dt === 0) yaw = desiredYaw;
    else if (reversing || Math.abs(wrapAngle(desiredYaw - yaw)) > 1.2)
      yaw = moveAngleToward(yaw, desiredYaw, cfg.reverseYawRate * dt);
    else yaw = dampAngle(yaw, desiredYaw, cfg.yawRate, dt);
    distance = dt === 0 ? desiredDistance
      : damp(distance, desiredDistance, cfg.distanceRate, dt);
    height = dt === 0 ? desiredHeight
      : damp(height, desiredHeight, cfg.heightRate, dt);
    fov = dt === 0 ? desiredFov : damp(fov, desiredFov, cfg.fovRate, dt);
    /* Incline tilt: damped toward slope angle; reversing unwinds
       to level (camera is ahead of the car then, slope sign of
       the offset flips). Airborne keeps launch attitude follow
       at the same rate — pitch there is clamped +-0.65 rad. */
    var desiredIncline = reversing ? 0 : chaseInclineAngle(t.pitch, cfg);
    incline = dt === 0 ? desiredIncline
      : damp(incline, desiredIncline, cfg.inclinePitchRate, dt);
    var fx = Math.sin(yaw), fz = Math.cos(yaw);
    /* Rotate the behind/above offset by the incline tilt in the
       heading frame: uphill, the camera sits lower behind the
       car (down the slope) and the look point rises up it, so
       the view axis tilts up with the car and slope-relative
       framing is preserved. Flat: incline 0, identical to before. */
    var cosI = Math.cos(incline), sinI = Math.sin(incline);
    var backH = distance * cosI - height * sinI;
    var camX = t.x - fx * backH;
    var camZ = t.z - fz * backH;
    var camY = t.y - distance * sinI + height * cosI;
    /* Optional obstruction hook from the collider system:
       findObstruction(start,end) -> earliest t in [0,1], or null.
       Pull in before a pole/railing rather than clipping through. */
    if (options.findObstruction){
      var hitT = options.findObstruction(
        { x: t.x, y: t.y + 1.1, z: t.z },
        { x: camX, y: camY, z: camZ });
      if (Number.isFinite(hitT) && hitT < 1){
        var pulled = Math.max(cfg.minDistance, distance * clamp(hitT - 0.08, 0, 1));
        camX = t.x - fx * pulled;
        camZ = t.z - fz * pulled;
      }
    }
    var lookH = desiredLookAhead * cosI - desiredLookHeight * sinI;
    var lookTarget = {
      x: t.x + fx * lookH,
      y: t.y + desiredLookAhead * sinI + desiredLookHeight * cosI,
      z: t.z + fz * lookH
    };
    /* Wind shake: mm-scale tremor on camera + a counter-phase
       nudge on the look point (angular component). Applied
       BEFORE the ground clamp so the clamp still wins. */
    shakeTime += dt;
    if (!reversing && dt > 0){
      var sh = windShakeOffset(shakeTime, t.speed, cfg);
      var cs = crashShake.offset(dt); /* impact jolt, decays ~0.4 s */
      var shX = sh.x + cs.x, shY = sh.y + cs.y;
      if (sh.amount > 0 || cs.amount > 0){
        camX += fz * shX; camZ += -fx * shX; camY += shY;
        lookTarget.x -= fz * shX * 0.6;
        lookTarget.z -= -fx * shX * 0.6;
        lookTarget.y -= shY * 0.6;
      }
    } else if (dt > 0) crashShake.offset(dt); /* decay while reversing */
    /* Ground/deck clamp: sample below camera and halfway to car.
       Raise instantly when a rising deck would clip; normal height
       damping handles the return, avoiding a downward pop. */
    /* Floors are slope-relative: on a climb the camera is
       legitimately below car height (down-slope behind it);
       a flat t.y+floor would raise it and cancel the tilt.
       Ground-hook clearance below still wins outright. */
    /* (No look-relative floor: uphill the camera is legitimately
       BELOW the look point — axis tilts up. The old
       lookTarget.y+minHeightAboveLook floor cancelled the tilt.) */
    var minY = t.y - distance * sinI + cfg.minHeightAboveCar * cosI;
    var gCam = groundYAt(options.groundHeightAt, camX, camZ, t.y);
    var gMid = groundYAt(options.groundHeightAt,
      (camX + t.x) / 2, (camZ + t.z) / 2, t.y);
    if (gCam !== null) minY = Math.max(minY, gCam + cfg.minGroundClearance);
    if (gMid !== null) minY = Math.max(minY, gMid + cfg.minGroundClearance * 0.85);
    if (camY < minY){ camY = minY; height = Math.max(height,
      (camY - t.y + distance * sinI) / Math.max(0.5, cosI)); }
    if (!look || dt === 0) look = lookTarget;
    else {
      look.x = damp(look.x, lookTarget.x, cfg.lookRate, dt);
      look.y = damp(look.y, lookTarget.y, cfg.lookRate, dt);
      look.z = damp(look.z, lookTarget.z, cfg.lookRate, dt);
    }
    if (camera.position && camera.position.set)
      camera.position.set(camX, camY, camZ);
    else if (camera.position){
      camera.position.x = camX; camera.position.y = camY; camera.position.z = camZ;
    }
    var appliedFov = chaseFovForAspect(fov, camera.aspect, cfg);
    if (Math.abs((camera.fov || 0) - appliedFov) > 0.01){
      camera.fov = appliedFov;
      if (camera.updateProjectionMatrix) camera.updateProjectionMatrix();
    }
    if (cfg.nearPlane && camera.near > cfg.nearPlane){
      camera.near = cfg.nearPlane;
      if (camera.updateProjectionMatrix) camera.updateProjectionMatrix();
    }
    if (camera.lookAt) camera.lookAt(look.x, look.y, look.z);
    return {
      position: { x: camX, y: camY, z: camZ },
      lookAt: { x: look.x, y: look.y, z: look.z },
      yaw: yaw, distance: distance, height: height,
      fov: appliedFov, reversing: reversing, zoomScale: zoomScale,
      inclineDeg: incline * 180 / Math.PI,
      pitchDeg: chasePitchDeg(distance, height,
        desiredLookAhead, desiredLookHeight) - incline * 180 / Math.PI,
      speedFactor: speedF
    };
  }
  return {
    activate: activate,
    deactivate: deactivate,
    snap: snap,
    update: update,
    /* Rev 19: main.js feeds classified crash shake amplitude. */
    addCrashShake: function (peakAmp) { crashShake.add(peakAmp); },
    setZoomScale: setZoomScale,
    getZoomScale: function(){ return zoomScale; },
    isActive: function(){ return active; },
    dispose: function(){
      if (typeof window !== 'undefined')
        window.removeEventListener('keydown', onKey);
    }
  };
}