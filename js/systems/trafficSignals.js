/* js/systems/trafficSignals.js — signal controllers + the
   FUTURE-TRAFFIC OUTPUT API (Rev 22; protected-left-first 80).
   Each signalized junction: own two-group controller (group 0
   through pair, group 1 cross/stem). Within each group the
   PROTECTED LEFT goes FIRST, alone (Rev 29 screenshot:
   red-circled turn heads green, blue through/right red):
     turn green (through red) -> turn yellow 2.5 ->
     turn all-red 1.0 -> through/right green (turn red) ->
     yellow 3.5 -> all-red 1.5
   then the other group repeats left-first. Opposing
   approaches run together; cross group red throughout.
   No synced turn+through green. Cycle/offset UNCHANGED —
   network NOT synchronized. `phase` = through/right
   DISPLAY phase; future AI must obey `movements`.
     ts.getState('T7', 0[, 'left']) -> { phase, timeRemaining,
       group, control, turnPhase, stage, movements }
     ts.getStateAt(x, z, headingRad); ts.registry(); ts.counts()
   Registry approaches carry entry/stopLine/laneCentres queue
   anchors (inner = left-turn lane). Pure logic, no THREE.
   Depends on: js/data/trafficData.js. */

import { TRAFFIC_INTERSECTIONS, TRAFFIC_GEOMETRY } from '../data/trafficData.js';

export var TRAFFIC_TIMING = {
  yellow: 3.5, allRed: 1.5,          /* through-stage clearance */
  turnYellow: 2.5, turnAllRed: 1.0,  /* turn clearance before through */
  turnGreenShare: 0.22,              /* of the group's green */
  turnGreenMin: [6, 5],              /* per group 0 / 1 */
  turnGreenMax: [9, 8]
};

/* Protected turn green (0.5 s rounding); no turn lane = none. */
export function turnGreenFor(groupGreen, group, hasTurnLane) {
  if (!hasTurnLane) return 0;
  var T = TRAFFIC_TIMING;
  var g = Math.max(T.turnGreenMin[group], Math.min(
    T.turnGreenMax[group], groupGreen * T.turnGreenShare));
  return Math.round(g * 2) / 2;
}

function groupHasTurnLane(inter, group) {
  if (!inter.approaches) return true;
  return inter.approaches.some(function (a) {
    return a.group === group && a.turnLane !== false; });
}

/* Cycle segments {group, movement, phase, dur}; movement
   null = all-red between groups. Turn segments hold
   through red; through segments hold turn red. */
export function buildTimeline(inter) {
  var T = TRAFFIC_TIMING;
  var greens = [inter.greenA,
    inter.cycle - inter.greenA - 2 * (T.yellow + T.allRed)];
  var seg = [];
  for (var group = 0; group < 2; group++) {
    var turn = turnGreenFor(greens[group], group,
                            groupHasTurnLane(inter, group));
    if (turn > 0) {
      seg.push({ group: group, movement: 'turn', phase: 'green',
                 dur: turn });
      seg.push({ group: group, movement: 'turn', phase: 'yellow',
                 dur: T.turnYellow });
      seg.push({ group: group, movement: 'turn', phase: 'red',
                 dur: T.turnAllRed });
    }
    /* turn stage carved from the group's Rev 22 green, so
       cycle length is unchanged; through gets the remainder */
    var through = greens[group] -
      (turn > 0 ? turn + T.turnYellow + T.turnAllRed : 0);
    seg.push({ group: group, movement: 'through', phase: 'green', dur: through });
    seg.push({ group: group, movement: 'through', phase: 'yellow', dur: T.yellow });
    seg.push({ group: -1, movement: null, phase: 'red', dur: T.allRed });
  }
  return seg;
}

/* Per-group turn/through green seconds for the registry. */
function timingOf(inter) {
  var seg = buildTimeline(inter);
  function dur(group, movement) {
    var total = seg.reduce(function (a, x) {
      return a + (segmentPhase(x, group,
        movement === 'turn' ? 'left' : movement) === 'green' ? x.dur : 0);
    }, 0);
    return Math.round(total * 10) / 10;
  }
  return {
    turnGreen: [dur(0, 'turn'), dur(1, 'turn')],
    throughGreen: [dur(0, 'through'), dur(1, 'through')],
    turnYellow: TRAFFIC_TIMING.turnYellow,
    turnAllRed: TRAFFIC_TIMING.turnAllRed,
    yellow: TRAFFIC_TIMING.yellow,
    allRed: TRAFFIC_TIMING.allRed
  };
}

function decode(row, i) {
  var inter = {
    id: 'T' + (i + 1), x: row[0], z: row[1], y: row[2],
    control: row[3] ? 'signal' : 'stop',
    cycle: row[4], offset: row[5], greenA: row[6],
    approaches: row[7].map(function (a, ai) {
      var th = a[0] * Math.PI / 180;
      var ux = Math.sin(th), uz = Math.cos(th);   /* centre -> approach */
      var rx = uz, rz = -ux;                      /* driver right */
      var G = TRAFFIC_GEOMETRY;
      function pt(dist, side) {
        return { x: row[0] + ux * dist + rx * side,
                 z: row[1] + uz * dist + rz * side };
      }
      return {
        index: ai, bearingDeg: a[0], group: a[1],
        stopSign: !!a[2], ux: ux, uz: uz, rx: rx, rz: rz,
        /* every signalized approach has a painted left-turn
           lane (inner lane, laneMarkings.js) */
        turnLane: !!row[3],
        travelHeading: Math.atan2(-ux, -uz),
        entry: pt(30, G.laneWidth),               /* between entry lanes */
        stopLine: pt(G.stopLineDist, G.laneWidth),
        laneCentres: [pt(G.stopLineDist, G.laneWidth * 0.5),
                      pt(G.stopLineDist, G.laneWidth * 1.5)]
      };
    })
  };
  inter.timing = inter.control === 'signal' ? timingOf(inter) : null;
  return inter;
}

export var TRAFFIC_REGISTRY = TRAFFIC_INTERSECTIONS.map(decode);

function cycleTime(inter, t) {
  return ((t + inter.offset) % inter.cycle + inter.cycle) % inter.cycle;
}

/* Segment at time t; group -1 = all-red clearance. */
export function stageAt(inter, t) {
  var seg = buildTimeline(inter);
  var tt = cycleTime(inter, t);
  var acc = 0;
  for (var i = 0; i < seg.length; i++) {
    if (tt < acc + seg[i].dur)
      return { group: seg[i].group, movement: seg[i].movement,
               phase: seg[i].phase,
               throughPhase: null,   /* legacy field, always null */
               timeRemaining: acc + seg[i].dur - tt, cycleTime: tt };
    acc += seg[i].dur;
  }
  return { group: -1, movement: null, phase: 'red',
           timeRemaining: 0, cycleTime: tt };
}

/* Seconds from segment i until next segment matching pred. */
function untilNext(seg, i, remain, pred) {
  var wait = remain, j = (i + 1) % seg.length;
  while (!pred(seg[j])) { wait += seg[j].dur; j = (j + 1) % seg.length; }
  return wait;
}

/* Phase one movement sees in a segment: left follows turn
   segments only; through/right follow through segments
   only — never green/yellow together. Cross/all-red = red. */
export function segmentPhase(seg, group, movement) {
  if (!seg || seg.group !== group) return 'red';
  if (movement === 'left')
    return seg.movement === 'turn' ? seg.phase : 'red';
  return seg.movement === 'through' ? seg.phase : 'red';
}

/* Locate segment at t + seconds remaining in it. */
function locate(seg, tt) {
  var acc = 0;
  for (var i = 0; i < seg.length; i++) {
    if (tt < acc + seg[i].dur) return { i: i, remain: acc + seg[i].dur - tt };
    acc += seg[i].dur;
  }
  return { i: seg.length - 1, remain: 0 };
}

/* Seconds until phaseFn next differs; red = to next green. */
function phaseRemaining(seg, at, phaseFn) {
  var phase = phaseFn(seg[at.i]);
  if (phase === 'red')
    return untilNext(seg, at.i, at.remain,
      function (x) { return phaseFn(x) === 'green'; });
  var wait = at.remain;
  for (var n = 1; n < seg.length; n++) {
    var x = seg[(at.i + n) % seg.length];
    if (phaseFn(x) !== phase) break;
    wait += x.dur;
  }
  return wait;
}

/* Phase of one MOVEMENT at t: left = protected green ->
   yellow -> red (through red throughout); through/right =
   red during turn stage -> green -> yellow.
   timeRemaining = until phase exit (red: until next green). */
export function movementPhaseAt(inter, group, movement, t) {
  var seg = buildTimeline(inter);
  var at = locate(seg, cycleTime(inter, t));
  var fn = function (x) { return segmentPhase(x, group, movement); };
  return { phase: fn(seg[at.i]),
           timeRemaining: phaseRemaining(seg, at, fn) };
}

/* DISPLAY phase of a group = through/right phase (red
   during the protected-left stage). Rev 22 name/shape kept. */
export function groupPhaseAt(inter, group, t) {
  var seg = buildTimeline(inter);
  var at = locate(seg, cycleTime(inter, t));
  var fn = function (x) {
    return segmentPhase(x, group, 'through'); };
  return { phase: fn(seg[at.i]),
           timeRemaining: phaseRemaining(seg, at, fn) };
}

export function createTrafficSignals(opts) {
  opts = opts || {};
  var time = opts.startTime || 0;
  var byId = {};
  TRAFFIC_REGISTRY.forEach(function (r) { byId[r.id] = r; });

  function getState(id, approachIndex, movement) {
    var inter = byId[id];
    if (!inter) return null;
    var app = inter.approaches[approachIndex || 0];
    if (!app) return null;
    if (inter.control === 'stop') {
      var p = app.stopSign ? 'stop' : 'free';
      var mv = { phase: p, timeRemaining: Infinity };
      return { phase: p, timeRemaining: Infinity, group: app.group,
               control: 'stop', stopSign: app.stopSign,
               turnLane: false, turnPhase: false, stage: null,
               movements: { left: mv, through: mv, right: mv } };
    }
    var display = groupPhaseAt(inter, app.group, time);
    var movements = {
      left: movementPhaseAt(inter, app.group, 'left', time),
      through: movementPhaseAt(inter, app.group, 'through', time),
      right: movementPhaseAt(inter, app.group, 'right', time)
    };
    var stage = stageAt(inter, time);
    var chosen = movements[movement] || display;
    return { phase: chosen.phase, timeRemaining: chosen.timeRemaining,
             group: app.group, control: 'signal', stopSign: false,
             turnLane: app.turnLane,
             turnPhase: stage.group === app.group &&
                        stage.movement === 'turn',
             stage: { group: stage.group, movement: stage.movement,
                      phase: stage.phase,
                      throughPhase: stage.throughPhase,
                      timeRemaining: stage.timeRemaining },
             movements: movements };
  }

  /* Nearest controlled approach to a position/heading:
     {id, approach, distance, state} or null. */
  function getStateAt(x, z, headingRad) {
    var best = null;
    for (var i = 0; i < TRAFFIC_REGISTRY.length; i++) {
      var inter = TRAFFIC_REGISTRY[i];
      var dx = x - inter.x, dz = z - inter.z;
      if (dx * dx + dz * dz > 60 * 60) continue;
      for (var ai = 0; ai < inter.approaches.length; ai++) {
        var app = inter.approaches[ai];
        /* car must be on the approach side, heading into it */
        var along = dx * app.ux + dz * app.uz;
        var side = dx * app.rx + dz * app.rz;
        if (along < 4 || along > 55 || side < -2 || side > 11) continue;
        if (headingRad !== undefined) {
          var dh = Math.abs(((headingRad - app.travelHeading) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
          if (dh > 0.9) continue;
        }
        var d = Math.hypot(dx, dz);
        if (!best || d < best.distance)
          best = { id: inter.id, approach: ai, distance: d,
                   state: getState(inter.id, ai) };
      }
    }
    return best;
  }

  return {
    update: function (dt) { time += Math.max(0, dt || 0); return time; },
    getTime: function () { return time; },
    getState: getState,
    getStateAt: getStateAt,
    registry: function () { return TRAFFIC_REGISTRY; },
    counts: function () {
      var sig = TRAFFIC_REGISTRY.filter(function (r) { return r.control === 'signal'; });
      return { intersections: TRAFFIC_REGISTRY.length,
               signalized: sig.length,
               stopControlled: TRAFFIC_REGISTRY.length - sig.length,
               signalApproaches: sig.reduce(function (n, r) { return n + r.approaches.length; }, 0),
               stopSigns: TRAFFIC_REGISTRY.reduce(function (n, r) {
                 return n + r.approaches.filter(function (a) { return a.stopSign; }).length;
               }, 0) };
    }
  };
}
