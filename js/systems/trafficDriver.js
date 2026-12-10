/* js/systems/trafficDriver.js — NPC driver perception
   (Rev 34, task 104 split from trafficSim for the 300-line
   rule; logic verbatim from Rev 33 task 99): leader in
   corridor, movement-level signal/stop control, stop-sign
   gap acceptance, exit-blocked queue check. Pure, no THREE. */
export function createTrafficDriver(opts) {
var paths = opts.paths, signals = opts.signals;
var agents = opts.agents;
/* Leader in my corridor: NPC or player ahead within 34 m. */
function leader(a, player) {
  var fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  var best = null;
  function consider(x, z, v, halfL, isPlayer, other) {
    var dx = x - a.x, dz = z - a.z;
    var ahead = dx * fx + dz * fz;
    var lat = dx * fz - dz * fx;
    if (ahead < 0.5 || ahead > 34 || Math.abs(lat) > 1.45) return;
    var gap = ahead - a.halfL - halfL;
    if (!best || gap < best.gap)
      best = { gap: gap, v: v, isPlayer: isPlayer, other: other };
  }
  agents.forEach(function (o) {
    if (o !== a) consider(o.x, o.z, o.v, o.halfL, false, o);
  });
  if (player) consider(player.x, player.z,
    player.vx * fx + player.vz * fz, 1.725, true, null);
  return best;
}
/* Must I stop at the end of this lane edge, and may I go?
   Returns {stopDist} braking target or null. */
function controlStop(a, player) {
  if (a.edge.kind !== 'lane' || !a.next) return null;
  var conn = a.next;
  var dist = a.edge.length - a.s - a.halfL - 0.35;
  if (conn.control === 'signal') {
    var st = signals.getState(conn.inter, conn.approach, conn.movement);
    if (st.phase === 'red') return { dist: dist, why: 'red' };
    if (st.phase === 'yellow') {
      var stopD = a.v * a.v / (2 * a.brake) + 1.5;
      if (dist > stopD) return { dist: dist, why: 'yellow' };
    }
    return null;
  }
  if (conn.control === 'stop') {
    if (!a.stopServed) return { dist: dist, why: 'stop-sign' };
    if (!gapClear(a, conn, player)) return { dist: dist, why: 'gap' };
  }
  return null;
}
/* Stop-sign gap acceptance: nobody on a conflicting connector,
   nobody close on the through road, player not in the box. */
function gapClear(a, conn, player) {
  var cx = 0, cz = 0, n = 0;
  conn.points.forEach(function (p) { cx += p.x; cz += p.z; n++; });
  cx /= n; cz /= n;
  for (var i = 0; i < agents.length; i++) {
    var o = agents[i];
    if (o === a) continue;
    var d = Math.hypot(o.x - cx, o.z - cz);
    if (o.edge.kind === 'connector' && d < 26) return false;
    if (d < 17 && Math.abs(o.v) > 1.2) return false;
  }
  if (player && Math.hypot(player.x - cx, player.z - cz) < 15 &&
      Math.hypot(player.vx, player.vz) > 1.2) return false;
  return true;
}
/* Exit blocked? Queue spilling back into the junction. */
function exitBlocked(a) {
  if (!a.next) return false;
  var exitEdge = paths.nextEdges(a.next.to)[0];
  if (!exitEdge) return false;
  return agents.some(function (o) {
    return o !== a && o.edge === exitEdge && o.s < 9 && o.v < 0.6;
  });
}
return { leader: leader, controlStop: controlStop,
  exitBlocked: exitBlocked };
}
