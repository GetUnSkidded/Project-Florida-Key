/* js/systems/trafficSpawn.js — NPC traffic spawning (Rev 33,
   task 99). Pure logic, no THREE: zone classification (from
   ZONING.md), zone-weighted model/colour/personality rolls, and
   spawn-point selection on the Rev 27 lane graph in a ring
   around the player (far enough to avoid pop-in, near enough
   to meet traffic). trafficSim owns the agents; this module
   only decides who appears where. */
import { TRAFFIC_CAR_MODELS, TRAFFIC_CAR_COLOURS,
  ZONE_MODEL_WEIGHTS, ZONE_DENSITY } from '../data/trafficCarData.js';

export var TRAFFIC_CAP = 18;          /* active NPCs, perf cap */
export var SPAWN_RING = [95, 230];    /* m from player */
export var DESPAWN_DIST = 330;
export var INITIAL_RING = [55, 200];  /* first fill, closer */

/* Zone at a world point, coarse boxes from the zoning mockup:
   Atlantic Ave beachfront east, downtown grid south of the
   causeway, marina south shore, industrial south-west,
   conservation west/north-west, residential west+north. */
export function zoneAt(x, z) {
  if (z > 560 && x > -300) return 'marina';
  if (x > 235) return 'beachfront';
  if (x < -175 && z > 240) return 'industrial';
  if (x < -235 || (z < -330 && x < -60)) return 'conservation';
  if (z > 30 && z < 500 && x > -165 && x < 265) return 'downtown';
  if (x < -60 || z < -250) return 'residential';
  return 'corridor';
}
export function densityAt(x, z) { return ZONE_DENSITY[zoneAt(x, z)]; }

function pickWeighted(weights, rng) {
  var total = 0, k;
  for (k in weights) total += weights[k];
  var r = rng() * total;
  for (k in weights) { r -= weights[k]; if (r <= 0) return k; }
  return k;
}
/* One randomised driver: model by zone, colour, and a speed
   personality (some dawdle at 0.78x the limit, some push
   1.18x), following gap, reaction/patience for horns. */
export function rollDriver(x, z, rng) {
  rng = rng || Math.random;
  var zone = zoneAt(x, z);
  var model = pickWeighted(ZONE_MODEL_WEIGHTS[zone], rng);
  var cls = TRAFFIC_CAR_MODELS[model].cls;
  var speedMul = 0.78 + rng() * 0.40;               /* 0.78..1.18 */
  if (cls === 'sport') speedMul += 0.07;
  if (cls === 'work') speedMul -= 0.04;
  return {
    model: model, zone: zone,
    colour: TRAFFIC_CAR_COLOURS[
      Math.floor(rng() * TRAFFIC_CAR_COLOURS.length)],
    speedMul: Math.max(0.7, Math.min(1.28, speedMul)),
    accel: 1.5 + rng() * 1.4,          /* m/s^2, gentle..brisk */
    brake: 3.4 + rng() * 1.8,
    followGap: 1.6 + rng() * 2.2,      /* stopped gap, m */
    reaction: 0.25 + rng() * 0.55,     /* s, queue pull-away */
    patience: 1.1 + rng() * 2.4,       /* s blocked before horn */
    hornVariant: Math.floor(rng() * 3),
    turnBias: rng()                    /* route choice seed */
  };
}
/* Candidate spawn poses: points along lane edges inside the
   ring, clear of other agents and the player. Returns
   [{edge, s, x, z, heading}] shuffled by rng; caller takes
   the first that also passes its own checks. */
export function spawnCandidates(paths, px, pz, agents, rng, ring) {
  rng = rng || Math.random;
  ring = ring || SPAWN_RING;
  var out = [];
  for (var i = 0; i < paths.laneEdges.length; i++) {
    var e = paths.laneEdges[i];
    if (e.length < 30) continue;
    for (var t = 0; t < 3; t++) {
      var s = 12 + rng() * (e.length - 24);
      var p = pointAt(e, s);
      var d = Math.hypot(p.x - px, p.z - pz);
      if (d < ring[0] || d > ring[1]) continue;
      var clear = true;
      for (var j = 0; j < agents.length; j++) {
        var a = agents[j];
        if (Math.hypot(a.x - p.x, a.z - p.z) < 16) { clear = false; break; }
      }
      if (clear) out.push({ edge: e, s: s, x: p.x, z: p.z, y: p.y,
        heading: p.heading, dist: d });
    }
  }
  /* prefer the middle of the ring, some randomness */
  out.sort(function (a, b) {
    return (Math.abs(a.dist - 150) + rng() * 90) -
           (Math.abs(b.dist - 150) + rng() * 90);
  });
  return out;
}
/* Arc-length point + heading on an edge polyline (cached
   cumulative lengths on the edge object). Shared with sim. */
export function edgeLengths(e) {
  if (e._cum) return e._cum;
  var cum = [0];
  for (var i = 1; i < e.points.length; i++) {
    var a = e.points[i - 1], b = e.points[i];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  e._cum = cum;
  return cum;
}
export function pointAt(e, s) {
  var cum = edgeLengths(e), pts = e.points;
  s = Math.max(0, Math.min(e.length, s));
  var i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  var a = pts[i - 1], b = pts[i];
  var seg = Math.max(0.001, cum[i] - cum[i - 1]);
  var t = (s - cum[i - 1]) / seg;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
    y: a.y + (b.y - a.y) * t,
    heading: Math.atan2(b.x - a.x, b.z - a.z) };
}

/* Nearest arc position near the agent's last s (search window
   so a bumped car re-acquires its own lane, not the opposing
   one). Returns {s, lateral, point}. */
export function projectOnEdge(a) {
  var e = a.edge, best = null;
  for (var s = Math.max(0, a.s - 14); s <= Math.min(e.length, a.s + 22);
       s += 2) {
    var p = pointAt(e, s);
    var d2 = (p.x - a.x) * (p.x - a.x) + (p.z - a.z) * (p.z - a.z);
    if (!best || d2 < best.d2) best = { s: s, d2: d2, p: p };
  }
  /* refine */
  for (var s2 = Math.max(0, best.s - 2); s2 <= Math.min(e.length, best.s + 2);
       s2 += 0.25) {
    var p2 = pointAt(e, s2);
    var dd = (p2.x - a.x) * (p2.x - a.x) + (p2.z - a.z) * (p2.z - a.z);
    if (dd < best.d2) best = { s: s2, d2: dd, p: p2 };
  }
  var fx = Math.sin(best.p.heading), fz = Math.cos(best.p.heading);
  best.lateral = (a.x - best.p.x) * fz - (a.z - best.p.z) * fx;
  return best;
}
