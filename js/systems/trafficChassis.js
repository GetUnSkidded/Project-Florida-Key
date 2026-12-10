/* js/systems/trafficChassis.js — NPC chassis grounding
   (Rev 34, task 104). NPCs used to sit flat at the lane-centre
   height (a.y = path point y, rotation.x/z ~ 0), so on an
   incline the uphill axle buried and the downhill/rear axle
   hovered by slope*wheelbase/2 (~13 cm on a 12% grade), and on
   a crest both axles floated. This gives every NPC the PLAYER's
   grounding model: the same createSuspension() raycast
   suspension (per-wheel ground sampling on the exact deck
   triangles via groundRaycast, terrain fallback, contact-plane
   pitch/roll with feedforward springs, per-wheel travel
   offsets), with the NPC model's own track/wheelbase. Path
   following in trafficSim still decides steering/throttle;
   this module owns y/pitch/roll/wheel offsets/shell dynamics.
   Perf for up to 18 NPCs: distance tiers — full raycast every
   frame near the player, 30 Hz mid, 15 Hz far, with velocity
   prediction between tier updates; all state preallocated per
   agent at spawn, no hot-loop allocation. World collision
   (kerbs/dividers/buildings) reuses the player's collision
   world collideCar() with the same kerb-mount rule as
   collisionResolver.js. */
import { createSuspension } from './suspension.js';

var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
/* suspension wheel order [FR,FL,RR,RL] -> agent order
   [FL,FR,RL,RR] (trafficCars tags). */
var MAP = [1, 0, 3, 2];
export var NPC_CHASSIS_TIERS = [
  { maxDist: 70, interval: 0 },        /* near: every frame */
  { maxDist: 150, interval: 1 / 30 },  /* mid */
  { maxDist: Infinity, interval: 1 / 15 } /* far */];

export function createNpcChassis(spec, ground) {
  var realGround = ground || null;
  var agentRef = null;
  /* Ground delegate: the real raycast/fallback sampler when
     wired (main.js swaps fallback -> raycast exactly like the
     player), else a plane through the lane point with the
     path gradient trafficSim measured — still pitches on
     inclines in headless tests with no world loaded. */
  var delegate = { sample: function (x, z, refY, out) {
    if (realGround) return realGround.sample(x, z, refY, out);
    var a = agentRef;
    out = out || {};
    out.y = (a ? a._hintY : 0) +
      (a ? a._gradX * (x - a.x) + a._gradZ * (z - a.z) : 0);
    out.grip = 1; out.drag = 0; out.rough = 0.02;
    out.surface = 'road'; out.rayHit = false;
    return out;
  } };
  var susp = createSuspension({ ground: delegate, dimensions: {
    width: spec.width, length: spec.length, height: spec.height,
    track: spec.wheels.FR[0] - spec.wheels.FL[0],
    wheelbase: spec.wheels.FL[2] - spec.wheels.RL[2],
    wheelRadius: spec.wheels.FL[3] } });
  var state = { x: 0, z: 0, y: 0, vy: 0, heading: 0, pitch: 0,
    roll: 0, pitchVel: 0, rollVel: 0, bodyY: 0, bodyYVel: 0,
    grounded: true, justLanded: 0 };
  var acc = 0, time = 0, lastX = null, lastZ = 0, samples = 0;
  var lastGradX = null, lastGradZ = 0; /* measured plane gradient */
  var shell = { pitch: 0, pitchVel: 0, roll: 0, rollVel: 0,
    heave: 0, heaveVel: 0 };
  var ignoreUntil = new Map(); /* kerb-mount ignores, as player */

  function writeOut(a) {
    var info = susp.info;
    a.y = state.bodyY; a.pitch = state.pitch; a.roll = state.roll;
    a.pitchTarget = info.pitch; a.rollTarget = info.roll;
    a.contacts = info.contactCount;
    a.maxResidual = info.maxResidual;
    for (var i = 0; i < 4; i++) {
      a.wheelOff[MAP[i]] = info.wheelOffsets[i];
      a.wheelGround[MAP[i]] = info.wheelY[i];
    }
    /* Measured world gradient from the contact plane, for
       tier prediction (path gradient alone underestimates). */
    var sF = -Math.tan(info.pitch), sR = Math.tan(info.roll);
    lastGradX = sF * Math.sin(a.heading) + sR * Math.cos(a.heading);
    lastGradZ = sF * Math.cos(a.heading) - sR * Math.sin(a.heading);
    a.shellPitch = shell.pitch; a.shellRoll = shell.roll;
    a.shellHeave = shell.heave;
  }
  function sync(a) {
    agentRef = a;
    state.x = a.x; state.z = a.z; state.heading = a.heading;
    state.y = state.bodyY;
  }
  /* Spawn/teleport: snap pose to the contact plane. */
  function snap(a, hintY) {
    a._hintY = hintY !== undefined ? hintY : a.y;
    state.bodyY = a._hintY; state.y = a._hintY;
    state.pitch = 0; state.roll = 0;
    sync(a); susp.reset(state);
    lastX = a.x; lastZ = a.z; acc = 0;
    writeOut(a);
  }
  function shellStep(a, dt) {
    /* Visual shell only (never moves tyres): weight-transfer
       pitch/roll + heave, ~0.9 Hz, zeta 0.35 — boat-like lag
       on top of the exact contact pose, as bodyDynamics does
       for the player. */
    var wn = 5.65, damp = 2 * 0.35 * wn, k = wn * wn;
    var pT = clamp(-(a.accNow || 0) * 0.007, -0.032, 0.038);
    var rT = clamp(-a.steer * Math.min(1, Math.abs(a.v) / 9) *
      0.04, -0.045, 0.045);
    var hT = clamp(-Math.abs(a.accNow || 0) * 0.004, -0.025, 0);
    shell.pitchVel += (k * (pT - shell.pitch) -
      damp * shell.pitchVel) * dt;
    shell.pitch += shell.pitchVel * dt;
    shell.rollVel += (k * (rT - shell.roll) -
      damp * shell.rollVel) * dt;
    shell.roll += shell.rollVel * dt;
    shell.heaveVel += (k * (hT - shell.heave) -
      damp * shell.heaveVel) * dt;
    shell.heave += shell.heaveVel * dt;
  }
  /* Advance grounding. playerDist drives the perf tier;
     force bypasses it (after a collision push). */
  function update(a, dt, playerDist, force) {
    time += dt; acc += dt;
    var interval = playerDist === undefined || playerDist === null
      ? 0 : playerDist < 70 ? 0 : playerDist < 150 ? 1 / 30 : 1 / 15;
    if (!force && interval > 0 && acc < interval) {
      /* Predict between tier updates so y/pitch keep tracking
         the slope instead of freezing while x/z move: y from
         the path gradient dotted with total velocity, pitch/
         roll blended toward the gradient-implied pose. */
      var gx = lastGradX !== null ? lastGradX : (a._gradX || 0);
      var gz = lastGradX !== null ? lastGradZ : (a._gradZ || 0);
      var tvx = Math.sin(a.heading) * a.v + a.vx;
      var tvz = Math.cos(a.heading) * a.v + a.vz;
      a.y += (gx * tvx + gz * tvz) * dt;
      var slopeF = gx * Math.sin(a.heading) + gz * Math.cos(a.heading);
      var slopeR = gx * Math.cos(a.heading) - gz * Math.sin(a.heading);
      var blend = 1 - Math.exp(-8 * dt);
      a.pitch += (-Math.atan(slopeF) - a.pitch) * blend;
      a.roll += (Math.atan(slopeR) - a.roll) * blend;
      return false;
    }
    var step = Math.max(acc, dt); acc = 0;
    if (lastX !== null &&
        Math.hypot(a.x - lastX, a.z - lastZ) > 6) {
      snap(a, a._hintY); return true; /* teleport (tests/spawn) */
    }
    lastX = a.x; lastZ = a.z;
    sync(a);
    /* Substep the spring at <=60 Hz (player runs 240 Hz; the
       feedforward makes 60 Hz track ramps with ~0 lag, and
       tier dt up to 1/15 stays stable). Ground is sampled
       per substep at the same x/z — cheap and exact. */
    var n = Math.min(8, Math.max(1, Math.ceil(step / (1 / 60))));
    for (var i = 0; i < n; i++) susp.update(state, step / n);
    samples += 4;
    shellStep(a, step);
    writeOut(a);
    return true;
  }
  return { update: update, snap: snap,
    refresh: function (a) { return update(a, 0.001, 0, true); },
    setGround: function (g) { realGround = g; },
    get samples() { return samples; },
    get time() { return time; },
    _ignoreUntil: ignoreUntil, _state: state };
}

/* Spawn-time agent fields + chassis (trafficSim.spawn). */
export function initAgentChassis(a, spec, ground) {
  a.pitch = 0; a.roll = 0; a.pitchTarget = 0; a.rollTarget = 0;
  a.shellPitch = 0; a.shellRoll = 0; a.shellHeave = 0;
  a.accNow = 0; a.contacts = 4; a.maxResidual = 0;
  a.wheelOff = [0, 0, 0, 0];       /* FL FR RL RR */
  a.wheelGround = [a.y, a.y, a.y, a.y];
  a._hintY = a.y; a._gradX = 0; a._gradZ = 0;
  a.chassis = createNpcChassis(spec, ground);
  a.chassis.snap(a, a.y);
  return a;
}

/* Player-consistent world collision for one NPC: same
   collideCar() contacts, height bands and kerb-mount rule
   (slow approach to a step collider mounts it; fast or solid
   contact pushes out, reflects, scrubs, torques yaw). NPC
   velocity is scalar forward v + residual (vx,vz); resolve in
   total-velocity space and decompose back. Returns impact. */
export function collideNpcWorld(a, world, dt) {
  if (!world || !a.chassis) return 0;
  var ignore = new Set(), now = a.chassis.time;
  a.chassis._ignoreUntil.forEach(function (until, id) {
    if (until > now) ignore.add(id);
    else a.chassis._ignoreUntil.delete(id);
  });
  var dims = { halfWidth: a.halfW, halfLength: a.halfL,
    height: a.height || 1.4 };
  var fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  var impact = 0;
  for (var iter = 0; iter < 2; iter++) {
    var contacts = world.collideCar(
      { x: a.x, z: a.z, y: a.y, heading: a.heading,
        gradX: a._gradX, gradZ: a._gradZ }, dims, { ignore: ignore });
    if (!contacts.length) break;
    var moved = false;
    for (var i = 0; i < contacts.length; i++) {
      var ct = contacts[i], c = ct.collider;
      var tvx = fx * a.v + a.vx, tvz = fz * a.v + a.vz;
      var vn = tvx * ct.nx + tvz * ct.nz;
      if (c.step > 0 && vn > -2.2) { /* mount kerb, as player */
        a.chassis._ignoreUntil.set(c.id, now + 0.7);
        ignore.add(c.id); continue;
      }
      a.x += ct.nx * (ct.depth + 0.001);
      a.z += ct.nz * (ct.depth + 0.001);
      moved = true;
      if (vn < 0) {
        impact = Math.max(impact, -vn);
        var rest = -vn > 2 ? 0.25 : 0;
        tvx -= (1 + rest) * vn * ct.nx;
        tvz -= (1 + rest) * vn * ct.nz;
        var tx = -ct.nz, tz = ct.nx, vt = tvx * tx + tvz * tz;
        var scrub = 1 - Math.exp(-(c.step > 0 ? 18 : 6) *
          Math.max(dt, 1 / 240));
        tvx -= tx * vt * scrub; tvz -= tz * vt * scrub;
        a.v = clamp(tvx * fx + tvz * fz, -2, 30);
        a.vx = tvx - fx * a.v; a.vz = tvz - fz * a.v;
        var rx = ct.px - a.x, rz = ct.pz - a.z;
        var inertia = (a.halfW * a.halfW + a.halfL * a.halfL) / 3;
        a.yawRate += clamp((rz * ct.nx - rx * ct.nz) *
          (-vn) / inertia * 0.35, -1.2, 1.2);
      }
    }
    if (!moved) break;
  }
  if (impact > 0) a.chassis.refresh(a); /* re-ground same frame */
  return impact;
}
