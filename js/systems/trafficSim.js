/* js/systems/trafficSim.js — NPC driver simulation (Rev 33,
   task 99). Pure, no THREE. Agents follow the Rev 27 lane graph
   (lane -> connector -> lane), pure-pursuit steering, obey
   movement-level signals (protected-left-first), stop signs
   with gap acceptance, queue behind NPCs/player, recover to
   lane after a bump. OBB collisions in trafficCollide; the
   player's push share is returned for carState. Horn decisions
   here; trafficHorns plays them. */
import { TRAFFIC_CAR_MODELS } from '../data/trafficCarData.js';
import { collideAgent } from './trafficCollide.js';
import { initAgentChassis, collideNpcWorld } from './trafficChassis.js';
import { createTrafficDriver } from './trafficDriver.js';
import { rollDriver, spawnCandidates, pointAt, densityAt, projectOnEdge,
  TRAFFIC_CAP, DESPAWN_DIST, INITIAL_RING } from './trafficSpawn.js';
var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
var wrap = function (a) { return Math.atan2(Math.sin(a), Math.cos(a)); };
var nextId = 1; // agent ids
export function createTrafficSim(opts) {
  var paths = opts.paths, signals = opts.signals;
  var ground = opts.ground || null, collisionWorld = opts.collisionWorld || null;
  var rng = opts.rng || Math.random;
  var cap = opts.cap || TRAFFIC_CAP;
  var agents = [], honkEvents = [], time = 0, spawnTimer = 0;
  var driver = createTrafficDriver({ paths: paths, signals: signals, agents: agents });
  var leader = driver.leader, controlStop = driver.controlStop,
    exitBlocked = driver.exitBlocked;
  var playerPush = { dx: 0, dz: 0, dvx: 0, dvz: 0, impact: 0 };
  function chooseConnector(a) {
    var list = paths.connectorsFrom(a.edge.to);
    if (!list.length) return null;
    var w = { through: 0.62, left: 0.19, right: 0.19, uturn: 1 }, total = 0;
    list.forEach(function (c) { total += w[c.movement] || 0.2; });
    var r = rng() * total;
    for (var i = 0; i < list.length; i++) {
      r -= w[list[i].movement] || 0.2;
      if (r <= 0) return list[i];
    }
    return list[0];
  }
  function spawn(px, pz, initial) {
    var cands = spawnCandidates(paths, px, pz, agents, rng,
      initial ? INITIAL_RING : undefined);
    if (!cands.length) return null;
    var c = cands[0], d = rollDriver(c.x, c.z, rng);
    var m = TRAFFIC_CAR_MODELS[d.model];
    var a = { id: nextId++, model: d.model, colour: d.colour,
      zone: d.zone, x: c.x, z: c.z, y: c.y, heading: c.heading,
      v: c.edge.speedLimit * d.speedMul * 0.8, vx: 0, vz: 0,
      yawRate: 0, edge: c.edge, s: c.s, next: null,
      speedMul: d.speedMul, accel: d.accel, brake: d.brake,
      followGap: d.followGap, reaction: d.reaction,
      patience: d.patience, hornVariant: d.hornVariant,
      halfW: m.width / 2, halfL: m.length / 2, mass: m.mass, height: m.height,
      wheelR: m.wheels.FL[3], wheelbase: m.wheels.FL[2] - m.wheels.RL[2],
      steer: 0, wheelAngle: rng() * 6.28, brakeLight: false,
      reverse: false, hazard: false, indicator: null,
      state: 'drive', blockedTime: 0, hornCooldown: 0, honks: 0,
      stopServed: false, stopTimer: 0, stuckTime: 0,
      recoverTime: 0, reverseTime: 0, goDelay: 0, desired: 0,
      blockedBy: null, lateral: 0 };
    initAgentChassis(a, m, ground); /* task 104: player-style grounding */
    a.next = chooseConnector(a);
    agents.push(a);
    return a;
  }
  function stepAgent(a, dt, player) {
    var proj = projectOnEdge(a);
    a.s = proj.s; a.lateral = proj.lateral;
    /* task 104: lane point is only a hint/gradient for the
       chassis; per-wheel raycast owns a.y/pitch/roll now. */
    a._hintY = proj.p.y;
    var pa = pointAt(a.edge, Math.min(a.edge.length, a.s + 2));
    var pb = pointAt(a.edge, Math.max(0, a.s - 2));
    var slope = (pa.y - pb.y) / Math.max(1, Math.hypot(pa.x - pb.x, pa.z - pb.z));
    a._gradX = slope * Math.sin(proj.p.heading);
    a._gradZ = slope * Math.cos(proj.p.heading);
    var recovering = Math.abs(proj.lateral) > 0.45 ||
      Math.abs(wrap(proj.p.heading - a.heading)) > 0.5;
    a.state = a.reverseTime > 0 ? 'reverse' :
      recovering ? 'recover' : 'drive';
    if (recovering) a.recoverTime += dt; else a.recoverTime = 0;
    a.hazard = recovering && a.recoverTime > 0.4;
    /* desired speed */
    var desired = a.edge.speedLimit * a.speedMul;
    if (a.edge.kind === 'lane' && a.next) {
      var dEnd = Math.max(0, a.edge.length - a.s);
      var vConn = a.next.speedLimit * a.speedMul;
      desired = Math.min(desired, Math.sqrt(vConn * vConn +
        2 * a.brake * 0.7 * dEnd));
    }
    if (recovering) desired = Math.min(desired, 3.2);
    var lead = leader(a, player);
    a.blockedBy = null;
    if (lead) {
      var gapDes = a.followGap + Math.max(0, a.v) * 0.55;
      var vGap = Math.sqrt(Math.max(0,
        2 * a.brake * 0.75 * (lead.gap - a.followGap)));
      var vLead = lead.gap < gapDes + 6 ?
        Math.max(0, lead.v) + (lead.gap - gapDes) * 0.55 : 99;
      var vLim = Math.min(vGap, vLead);
      if (vLim < desired) { desired = Math.max(0, vLim); a.blockedBy = lead; }
    }
    /* Knocked out of the lane corridor, a stop line must not
       pin the agent forever (bump at a red light): recovery
       creep (capped above) steers it back, signal obedience
       resumes once it is back in corridor. */
    var stop = Math.abs(proj.lateral) > 1.2 ? null
      : controlStop(a, player);
    a.stopWhy = stop ? stop.why : null; a.stopDist = stop ? stop.dist : 999;
    if (stop && stop.dist < 42) {
      var vStop = Math.sqrt(Math.max(0, 2 * a.brake * 0.8 *
        Math.max(0, stop.dist)));
      if (vStop < desired) { desired = vStop; a.blockedBy = null; }
      if (stop.dist <= 0.05 && a.v < 0.15) desired = 0;
    }
    if (!stop && a.edge.kind === 'lane' && exitBlocked(a) &&
        a.edge.length - a.s < 14) desired = Math.min(desired, 0.4);
    /* pull-away reaction: armed while held, counts down on go */
    if (a.v < 0.2 && (stop || a.blockedBy)) a.goDelay = a.reaction;
    else if (a.v < 0.2 && desired > 1 && a.goDelay > 0) {
      a.goDelay -= dt; desired = 0;
    }
    a.desired = desired;
    var dv = desired - a.v;
    var acc = dv > 0 ? Math.min(a.accel, dv / Math.max(dt, 0.01))
                     : Math.max(-a.brake, dv / Math.max(dt, 0.01));
    if (a.reverseTime > 0) { acc = a.v > -1.6 ? -1.6 : 0; }
    a.accNow = acc; a.v += acc * dt;
    if (Math.abs(a.v) < 0.02 && desired === 0) a.v = 0;
    a.brakeLight = acc < -0.55 || (a.v < 0.15 && !!stop) ||
      (a.v < 0.15 && !!a.blockedBy);
    a.reverse = a.reverseTime > 0 && a.v < -0.1;
    if (stop && stop.why === 'stop-sign' && stop.dist < 0.6 &&
        Math.abs(a.v) < 0.15) {
      a.stopTimer += dt;
      if (a.stopTimer > 0.7) { a.stopServed = true; a.stopTimer = 0; }
    }
    /* steering: pure pursuit to a lookahead point on the edge */
    var look = a.edge.kind === 'connector'
      ? clamp(2.2 + Math.abs(a.v) * 0.5, 2.6, 7)
      : clamp(3 + Math.abs(a.v) * 0.85, 3.5, 15);
    var tp = pointAt(a.edge, Math.min(a.edge.length, a.s + look));
    if (a.s + look > a.edge.length) {
      var over = a.s + look - a.edge.length;
      var nxt = a.edge.kind === 'lane' ? a.next
        : paths.nextEdges(a.edge.to)[0];
      if (nxt) tp = pointAt(nxt, Math.min(nxt.length, over));
    }
    var alpha = wrap(Math.atan2(tp.x - a.x, tp.z - a.z) - a.heading);
    var steerT = clamp(Math.atan2(2 * a.wheelbase * Math.sin(alpha),
      look), -0.62, 0.62);
    if (a.reverseTime > 0) steerT = -steerT;
    a.steer += clamp(steerT - a.steer, -2.6 * dt, 2.6 * dt);
    var yaw = a.v / a.wheelbase * Math.tan(a.steer) + a.yawRate;
    a.heading = wrap(a.heading + clamp(yaw, -1.5, 1.5) * dt);
    a.yawRate *= Math.exp(-3.2 * dt);
    a.x += (Math.sin(a.heading) * a.v + a.vx) * dt;
    a.z += (Math.cos(a.heading) * a.v + a.vz) * dt;
    a.chassis.update(a, dt, player ?
      Math.hypot(a.x - player.x, a.z - player.z) : 0);
    a.vx *= Math.exp(-2.4 * dt); a.vz *= Math.exp(-2.4 * dt);
    a.wheelAngle += a.v / a.wheelR * dt;
    a.indicator = (a.edge.kind === 'connector' ||
      (a.next && a.edge.length - a.s < 26)) && a.next &&
      (a.next.movement === 'left' || a.next.movement === 'right')
      ? a.next.movement : null;
    /* edge transition */
    if (a.s >= a.edge.length - (a.edge.kind === 'connector' ? 2.6 : 1.2) &&
        Math.abs(proj.lateral) < 2.2) {
      if (a.edge.kind === 'lane' && a.next) {
        if (!stop) {
          a.edge = a.next; a.s = 0; a.stopServed = false;
        }
      } else if (a.edge.kind === 'connector') {
        var nx = paths.nextEdges(a.edge.to)[0];
        if (nx) { a.edge = nx; a.s = 0; a.next = chooseConnector(a); }
      }
    }
    a.hornCooldown -= dt;
    var wantsGo = !stop || stop.why === 'gap' || stop.dist > 25;
    if (a.v < 0.35 && a.blockedBy && wantsGo &&
        a.blockedBy.gap < a.followGap + 3.5 &&
        (!a.blockedBy.other || a.blockedBy.other.v < 0.35)) {
      a.blockedTime += dt;
      if (a.blockedTime > a.patience && a.hornCooldown <= 0) {
        a.honks++;
        honkEvents.push({ id: a.id, x: a.x, z: a.z, model: a.model,
          variant: a.hornVariant, long: a.honks > 1,
          atPlayer: !!a.blockedBy.isPlayer });
        a.hornCooldown = 4.5 + rng() * 3.5;
        a.blockedTime = 0;
      }
    } else a.blockedTime = 0;
    if (a.reverseTime > 0) a.reverseTime -= dt;
    var stuck = Math.abs(a.v) < 0.2 && desired > 1.6 && !lead && !stop;
    a.stuckTime = stuck ? a.stuckTime + dt : 0;
    if (a.stuckTime > 7 && a.reverseTime <= 0) {
      a.reverseTime = 1.4; a.stuckTime = 0; }
  }
  function update(dt, player) {
    dt = Math.min(dt, 0.05); time += dt;
    playerPush = { dx: 0, dz: 0, dvx: 0, dvz: 0, impact: 0 };
    spawnTimer -= dt;
    var target = Math.round(cap * (player ? densityAt(player.x, player.z) : 1));
    target = clamp(target, 5, cap);
    if (agents.length < target && spawnTimer <= 0) {
      spawn(player ? player.x : 0, player ? player.z : 0, agents.length === 0);
      spawnTimer = agents.length < 6 ? 0.25 : 1.4;
    }
    for (var i = agents.length - 1; i >= 0; i--) {
      var a = agents[i];
      var dP = player ? Math.hypot(a.x - player.x, a.z - player.z) : 0;
      if (dP > DESPAWN_DIST || (a.recoverTime > 16 && dP > 55) ||
          (a.stuckTime > 18 && dP > 55)) agents.splice(i, 1);
    }
    agents.forEach(function (a) { stepAgent(a, dt, player); });
    for (var i2 = 0; i2 < agents.length; i2++)
      for (var j = i2 + 1; j < agents.length; j++) {
        var A = agents[i2], B = agents[j];
        if (Math.hypot(A.x - B.x, A.z - B.z) > 9) continue;
        var c = collideAgent(A, B.x, B.z, B.heading, B.halfW, B.halfL,
          Math.sin(B.heading) * B.v + B.vx,
          Math.cos(B.heading) * B.v + B.vz, B.mass);
        if (c) {
          B.x -= c.nx * c.depth * (1 - c.share);
          B.z -= c.nz * c.depth * (1 - c.share);
          B.vx -= c.j / B.mass * c.nx; B.vz -= c.j / B.mass * c.nz;
          B.v *= 0.8;
        }
      }
    if (player) agents.forEach(function (a) {
      if (Math.hypot(a.x - player.x, a.z - player.z) > 9) return;
      var c = collideAgent(a, player.x, player.z, player.heading,
        0.735, 1.725, player.vx, player.vz, 1.25);
      if (c) {
        playerPush.dx -= c.nx * c.depth * (1 - c.share);
        playerPush.dz -= c.nz * c.depth * (1 - c.share);
        playerPush.dvx -= c.j / 1.25 * c.nx;
        playerPush.dvz -= c.j / 1.25 * c.nz;
        playerPush.impact = Math.max(playerPush.impact, c.impact);
        if (c.impact > 2.2 && a.hornCooldown <= 0 && rng() < 0.6) {
          honkEvents.push({ id: a.id, x: a.x, z: a.z, model: a.model,
            variant: a.hornVariant, long: true, atPlayer: true });
          a.hornCooldown = 6;
        }
      }
    });
    if (collisionWorld) agents.forEach(function (a) {
      var dP = player ? Math.hypot(a.x - player.x, a.z - player.z) : 0;
      if (dP < 130 || a.state === 'recover')
        collideNpcWorld(a, collisionWorld, dt);
    });
    return playerPush;
  }
  return { agents: agents, update: update, spawn: spawn,
    setGround: function (g) { ground = g;
      agents.forEach(function (a) { a.chassis.setGround(g); }); },
    setCollisionWorld: function (w) { collisionWorld = w; },
    drainHonks: function () { var h = honkEvents; honkEvents = []; return h; },
    get time() { return time; },
    counts: function () { return { agents: agents.length, cap: cap }; } };
}
