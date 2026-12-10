/* js/systems/physicsDefaults.js — vehicle physics tuning,
   dimensions, key-input adapter (split from vehiclePhysics.js
   Rev 18; re-exported there). */
import { GEARING_DEFAULTS } from './gearing.js';
export var PHYSICS_DEFAULTS={
  topSpeed:22.35, maxReverse:7,        /* m/s: Rev 16 top speed ~50 mph
                                          (was 38 m/s / 85 mph; user asked
                                          2/3, topped out ~50 mph);
                                          reverse capped 15.7 mph (was 22) */
  /* HEAVY BOAT CAR (Rev 22): user — acceleration too fast off
     the line, brakes way too fast; wants a heavy car that takes
     a while to slow down for sense of speed. Launch accel
     15.5 -> 7.0 m/s^2 with a throttle tip-in ramp (torque
     converter / mass), gearing tail softened (tailC in
     gearing.js), brake 24 -> 5.4 m/s^2: 40-0 mph 6.5 -> ~27 m,
     50-0 10 -> ~40 m, 0-30 ~1.25 -> ~2.8 s, 0-50 ~9.5 ->
     ~14.3 s. Asymptote unchanged (54.1 mph). Brakes also cancel
     the downhill slope component first (driveForces.js) so the
     weak pedal still holds/stops on inclines. Reverse gentler
     to match. Knobs: engineAccel (launch), throttleRampUp
     (tip-in lag), brakeAccel (stop length), tailC (top-end
     creep, gearing.js). */
  engineAccel:7.0, brakeAccel:5.4, reverseAccel:4.6,
  throttleRampUp:2.4, throttleRampDown:7, /* 1/s tip-in / lift-off */
  /* GTA gearing (Rev 17): topSpeed above is now only the nominal
     ~50 mph reference (FOV/blur/HUD curves); actual power is the
     asymptotic gearing.js curve (vInf 24.2 m/s = 54.1 mph). */
  shiftCutS:GEARING_DEFAULTS.shiftCutS,
  shiftCutFactor:GEARING_DEFAULTS.shiftCutFactor,
  dragCoef:0.0038, rollingDrag:0.45,
  /* BOAT STEERING (Rev 30): user — turning slower, more like a
     boat. Lock 0.62/0.16 -> 0.52/0.13 rad, steer rate 3.6 ->
     2.2 rad/s (full lock at crawl 0.17 -> 0.24 s), return
     5.5 -> 3.4, yaw response 8 -> 5 /s (driveForces). Steady
     yaw at 15 m/s full lock 1.68 -> 1.38 rad/s, radius
     8.9 -> 10.9 m; at 8 m/s 1.29 -> 1.06 rad/s, 6.2 -> 7.5 m.
     Handbrake drift yaw response/boost unchanged. */
  steerLockLow:0.52, steerLockHigh:0.13, steerRate:2.2, steerReturn:3.4,
  yawResponse:5,
  gripRate:9.5,
  /* Handbrake = slide, NOT a brake (Rev 18, retuned Rev 31):
     user — it slowed the car too much mid-drift; it should
     focus on making the car slide, not stop. Straight-line
     decel stays 2.0 m/s^2 (40 mph stop ~53 m, vs brake pedal
     ~28 m) so a straight pull still slows the car, but once
     slip builds the decel fades to handbrakeDriftDecel (0.25)
     and rolling drag mostly lets go (driveForces.js). Rear
     grip rate 1.3 -> 0.75: the old rate scrubbed the lateral
     velocity away, which was the biggest speed killer in a
     held slide. Yaw boost 1.15 -> 0.95 with earlier slip
     damping: less wind-up into huge slip angles, so the slide
     sustains ~35-45 deg instead of rotating toward a stop.
     Measured 2 s held drift (steer 0.6): speed retained at
     15 m/s 28% -> 56% (no throttle) / 69% -> 96% (throttle);
     at 25 m/s 27% -> 51% / 47% -> 69%. Straight stop and
     parked hold unchanged. Knobs: handbrakeDriftDecel (speed
     bleed while sliding), handbrakeGripRate (how loose),
     handbrakeYawBoost (rotation), handbrakeDecel (straight). */
  handbrakeGripRate:0.75, handbrakeDecel:2.0, handbrakeDriftDecel:0.25,
  handbrakeYawBoost:0.95,
  gravity:22,                          /* arcade-heavy, snappier landings */
  substep:1/240, maxSubsteps:12,
  kerbMountSpeed:3.0, hillTorque:0.8,  /* incline: slope-compensation
     fraction at low speed (Rev 22: 0.55 -> 0.8 so the weaker
     engine/reverse still climb steep grades from a stop —
     low-gear torque, only below 8 m/s) */
  restitution:0.16,                    /* bounce above 2 m/s impacts */
  launchGap:0.055,    /* m ballistic shadow must clear support to launch */
  launchMinSpeed:4,   /* m/s planar; slow crests/kerbs stay glued */
  ledgeDrop:0.45,     /* m unsupported axle drop that counts as a ledge */
  /* Burnout (Rev 16): gas+brake at near-standstill. Rear tyres
     break loose (rearSlip = slip surface speed m/s, consumed by
     smoke/trail sibling + engine squeal), car holds station and
     steering pivots it around the front axle, GTA-style. */
  burnoutEnterSpeed:1.5,   /* |vf| below this (and >-1) can enter */
  burnoutSlipSpeed:18,     /* m/s rear-tyre slip at full throttle */
  burnoutYawRate:0.55,     /* rad/s pivot rate at full lock */
  burnoutLaunch:2.6,       /* m/s launch impulse on brake release */
  /* Static-friction standstill hold (Rev 21, staticFriction.js):
     parked car holds on inclines (sideways too) up to
     atan(staticMu*grip): asphalt ~28.8 deg, grass ~22, sand ~17.
     Capture = speed below which residual creep is braked to a
     stop; cap fades out by staticFadeSpeed so rolling/coasting
     keeps full slope gravity. */
  staticMu:0.55, staticCaptureSpeed:0.4, staticFadeSpeed:2.5,
  staticHoldDecel:6,       /* m/s^2 residual-creep capture braking */
  bounds:{minX:-580,maxX:580,minZ:-860,maxZ:860}
};
export var DEFAULT_DIMENSIONS={width:1.39,length:3.45,height:1.09,
  wheelbase:2.25,track:1.29,wheelRadius:0.25}; /* 0.75x of 1.85x4.6 */

export function clamp(v,a,b){return v<a?a:(v>b?b:v);}
export function approach(v,target,maxDelta){
  return v<target?Math.min(target,v+maxDelta):Math.max(target,v-maxDelta);
}

export function inputFromKeys(keys){
  return {
    throttle:(keys['w']||keys['arrowup'])?1:0,
    brake:(keys['s']||keys['arrowdown'])?1:0,
    steer:((keys['a']||keys['arrowleft'])?1:0)-((keys['d']||keys['arrowright'])?1:0),
    handbrake:!!(keys[' ']||keys['shift'])
  };
}

