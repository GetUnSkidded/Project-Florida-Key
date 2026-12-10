// Traffic lane-path graph checks (Rev 27, task 72).
import { createTrafficPaths, LANE_OFFSETS, LANE_WIDTH, LANE_FIT,
  TRAFFIC_CAR } from '../js/systems/trafficPaths.js';
import { TRAFFIC_GEOMETRY } from '../js/data/trafficData.js';
import { createTrafficSignals, TRAFFIC_REGISTRY }
  from '../js/systems/trafficSignals.js';
import { GRID, ROAD_H_B64 } from '../js/data/roadGrid.js';
// deckAt equivalent from the baked grid (terrain.js pulls THREE in)
const roadH = Int8Array.from(atob(ROAD_H_B64), ch => ch.charCodeAt(0) << 24 >> 24);
const deckAt = (x, z) => {
  const cx = Math.floor((x / 1.25 - GRID.x0) / GRID.cell);
  const cz = Math.floor((z / 1.25 - GRID.z0) / GRID.cell);
  if (cx < 0 || cz < 0 || cx >= GRID.nx || cz >= GRID.nz) return null;
  const q = roadH[cz * GRID.nx + cx];
  return q === -128 ? null : (q * 0.25 - 8) * 1.25 + 1.6;
};

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; } else { fail++; console.log('FAIL', name, extra); }
};
const P = createTrafficPaths({ deckAt });
const P2 = createTrafficPaths({ deckAt });
const c = P.counts();
console.log('counts', c);
ok('65 links', c.links === 65);
ok('260 lane edges (65x2dirx2lane)', c.laneEdges === 260);
ok('connectors >300', c.connectors > 300, c.connectors);
ok('conflict points computed', c.conflicts > 50, c.conflicts);
ok('deterministic', JSON.stringify(c) === JSON.stringify(P2.counts()) &&
  P.laneEdges[10].length === P2.laneEdges[10].length &&
  P.connectors[10].points[3].x === P2.connectors[10].points[3].x);
// every registry approach has entry+exit lane nodes, exactly one link each
let approaches = 0;
for (const R of TRAFFIC_REGISTRY) R.approaches.forEach((a, i) => {
  approaches++;
  ok(`${R.id}.${i} nodes`, [0, 1].every(l =>
    P.nodes.has(`${R.id}.${i}.entry${l}`) &&
    P.nodes.has(`${R.id}.${i}.exit${l}`)));
});
ok('129 approaches', approaches === 129);
// right-hand traffic: lane centre is right of link centreline travel
for (const e of P.laneEdges) {
  const link = P.links.find(l => l.id === e.link);
  const mid = e.points[Math.floor(e.points.length / 2)];
  // nearest point ON the centreline polyline (segment projection;
  // midpoint heuristic misjudges short curved links at 1.4 m offset)
  let best = null, bd = 1e9, proj = null;
  for (let i = 1; i < link.centreline.length; i++) {
    const a = link.centreline[i - 1], b = link.centreline[i];
    const vx = b[0] - a[0], vz = b[1] - a[1];
    const t = Math.max(0, Math.min(1,
      ((mid.x - a[0]) * vx + (mid.z - a[1]) * vz) / (vx * vx + vz * vz || 1)));
    const px = a[0] + vx * t, pz = a[1] + vz * t;
    const d = Math.hypot(mid.x - px, mid.z - pz);
    if (d < bd) { bd = d; best = [a, b]; proj = [px, pz]; }
  }
  let d = [best[1][0] - best[0][0], best[1][1] - best[0][1]];
  if (e.dir) d = [-d[0], -d[1]];
  const rel = [mid.x - proj[0], mid.z - proj[1]];
  const cross = d[0] * rel[1] - d[1] * rel[0]; // >0 = right of travel
  if (!(cross > 0)) { ok(`right-hand ${e.id}`, false, cross); break; }
}
ok('all lanes right-hand (no wrong-way)', true);
// lane discipline + movement rules
ok('left only inner entry', P.connectors.every(x =>
  x.movement !== 'left' || x.entryLane === 0));
ok('right only outer entry', P.connectors.every(x =>
  x.movement !== 'right' || x.entryLane === 1));
ok('no junction U-turns', P.connectors.every(x =>
  x.movement !== 'uturn' || x.inter === null));
ok('terminus U-turns exist', P.connectors.some(x => x.movement === 'uturn'));
for (const R of TRAFFIC_REGISTRY) {
  const moves = new Set(P.connectors.filter(x => x.inter === R.id)
    .map(x => x.movement));
  ok(`${R.id} movements`, moves.has('through') &&
    (R.approaches.length < 3 || moves.size >= 2));
}
// on-asphalt sampling (deck grid): lane + connector points
const sample = (edges) => {
  let on = 0, tot = 0;
  for (const e of edges) for (const p of e.points) {
    tot++; if (deckAt(p.x, p.z) !== null) on++;
  }
  return on / tot;
};
const laneOn = sample(P.laneEdges), connOn = sample(P.connectors);
console.log('on-asphalt lane', laneOn.toFixed(4), 'connector', connOn.toFixed(4));
ok('lane points >=97% on asphalt', laneOn >= 0.97, laneOn);
ok('connector points >=95% on asphalt', connOn >= 0.95, connOn);
// connectivity: BFS from one exit reaches every stop node
const seen = new Set(['T1.0.exit0']), queue = ['T1.0.exit0'];
while (queue.length) for (const e of P.nextEdges(queue.pop()))
  if (!seen.has(e.to)) { seen.add(e.to); queue.push(e.to); }
const stops = [...P.nodes.values()].filter(n => n.kind === 'stop');
ok('all stop nodes reachable', stops.every(n => seen.has(n.id)),
  stops.filter(n => !seen.has(n.id)).map(n => n.id).join(','));
// A* routes: spawn area -> far north, downtown -> beach/marina sides
const r1 = P.routePoints({ x: -262, z: 632 }, { x: 300, z: -600 });
ok('spawn->north route', !!r1 && r1.length > 800, r1?.length);
const r2 = P.route('T7.0.exit0', 'T38.0.entry0');
ok('cross-island route', !!r2 && r2.edges.length > 5, r2?.length);
const r3 = P.routePoints({ entryX: -100, entryZ: 100 },
                         { entryX: 150, entryZ: -300 });
ok('building-access anchor route', !!r3 && r3.snapFrom.distance < 200);
ok('route edges chain', r1.edges.every((e, i) =>
  i === 0 || r1.edges[i - 1].to === e.from));
// signal/stop movement mapping
const signals = createTrafficSignals();
let mapped = 0;
for (const conn of P.connectors) {
  const st = P.connectorState(conn, signals);
  if (['green', 'yellow', 'red', 'stop', 'free'].includes(st.phase) &&
      st.movement === conn.movement) mapped++;
}
ok('every connector maps to control state', mapped === P.connectors.length);
// speed limits by class
ok('speed classes', P.laneEdges.every(e =>
  [25, 35, 45].includes(e.speedMph) && e.speedLimit > 0));
ok('bridge links 45mph', P.links.some(l => l.roadClass === 'bridge' &&
  l.speedMph === 45));
// --- carriageway-centred lanes (task 102; was 2.8 m hugging
// the divider in task 76, cars rode the double-yellow) ---
ok('lane width 4.35 (was 2.8)', LANE_WIDTH === 4.35 &&
  TRAFFIC_GEOMETRY.laneWidth === 4.35);
ok('offsets 2.175/6.525 derived from laneWidth',
  Math.abs(LANE_OFFSETS[0] - 2.175) < 1e-9 &&
  Math.abs(LANE_OFFSETS[1] - 6.525) < 1e-9);
ok('reference car is the El Camino 1.39x3.45',
  TRAFFIC_CAR.width === 1.39 && TRAFFIC_CAR.length === 3.45);
ok('side-by-side body gap >=1.2m', LANE_FIT.bodyGap >= 1.2,
  LANE_FIT.bodyGap);
ok('mirror-to-mirror gap >=1.0m', LANE_FIT.mirrorGap >= 1.0,
  LANE_FIT.mirrorGap);
ok('opposing inner cars pass with >=1.2m',
  LANE_FIT.centrelineGap >= 1.2, LANE_FIT.centrelineGap);
ok('outer body edge inside asphalt + shoulder',
  LANE_FIT.outerEdge < TRAFFIC_GEOMETRY.roadHalfWidth &&
  LANE_FIT.shoulder >= 2, LANE_FIT.shoulder);
// registry laneCentres (signals/markings) agree with node offsets:
// lateral distance from approach centreline axis = LANE_OFFSETS
for (const R of TRAFFIC_REGISTRY) for (const ap of R.approaches) {
  ap.laneCentres.forEach((c, lane) => {
    const lat = Math.abs((c.x - R.x) * ap.rx + (c.z - R.z) * ap.rz);
    if (Math.abs(lat - LANE_OFFSETS[lane]) > 0.01)
      ok(`laneCentre ${R.id} lane${lane}`, false, lat);
  });
}
ok('registry laneCentres match node offsets', true);
// swept El Camino footprint (4 corners + side midpoints, oriented
// to path tangent) stays on asphalt: lanes + every connector kind
const swept = (edges) => {
  let poses = 0, allOn = 0;
  const hw = TRAFFIC_CAR.width / 2, hl = TRAFFIC_CAR.length / 2;
  for (const e of edges) for (let i = 0; i < e.points.length; i++) {
    const p = e.points[i];
    const a = e.points[Math.max(0, i - 1)];
    const b = e.points[Math.min(e.points.length - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    poses++;
    if ([[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw], [0, hw], [0, -hw]]
      .every(([u, v]) => deckAt(p.x + dx * u - dz * v,
                                 p.z + dz * u + dx * v) !== null)) allOn++;
  }
  return allOn / poses;
};
const laneSwept = swept(P.laneEdges);
console.log('swept-on-asphalt lane', laneSwept.toFixed(4));
ok('El Camino footprint 100% on asphalt (lanes)', laneSwept === 1);
for (const m of ['left', 'through', 'right', 'uturn']) {
  const f = swept(P.connectors.filter(c => c.movement === m));
  console.log('swept-on-asphalt', m, f.toFixed(4));
  ok(`El Camino footprint 100% on asphalt (${m})`, f === 1, f);
}
console.log(`trafficPaths: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
