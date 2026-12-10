// Lane centering checks (task 102): lanes run down the middle of
// each direction's carriageway (centreline..painted edge line
// 0..8.7 m), not hugging the double-yellow divider. Rev 28's
// 2.8 m lanes left a wide NPC 0.20 m from body edge to yellow
// paint -- less than pure-pursuit wander -- so cars rode the
// divider. Guards: balanced clearances, swept widest-NPC
// footprint on asphalt everywhere, pursuit deviation in soak.
import { createTrafficPaths, LANE_OFFSETS, LANE_WIDTH }
  from '../js/systems/trafficPaths.js';
import { TRAFFIC_GEOMETRY } from '../js/data/trafficData.js';
import { createTrafficSignals, TRAFFIC_REGISTRY }
  from '../js/systems/trafficSignals.js';
import { createTrafficSim } from '../js/systems/trafficSim.js';
import { projectOnEdge } from '../js/systems/trafficSpawn.js';
import { TRAFFIC_CAR_MODELS } from '../js/data/trafficCarData.js';
import { GRID, ROAD_H_B64 } from '../js/data/roadGrid.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else { fail++; console.log('FAIL', name, extra); }
};
const roadH = Int8Array.from(atob(ROAD_H_B64),
  ch => ch.charCodeAt(0) << 24 >> 24);
const deckAt = (x, z) => {
  const cx = Math.floor((x / 1.25 - GRID.x0) / GRID.cell);
  const cz = Math.floor((z / 1.25 - GRID.z0) / GRID.cell);
  if (cx < 0 || cz < 0 || cx >= GRID.nx || cz >= GRID.nz) return null;
  const q = roadH[cz * GRID.nx + cx];
  return q === -128 ? null : (q * 0.25 - 8) * 1.25 + 1.6;
};
const P = createTrafficPaths({ deckAt });
const widest = Math.max(...Object.values(TRAFFIC_CAR_MODELS)
  .map(m => m.width));                       // 1.745 pickup/SUV
const EDGE_LINE = 8.7, YELLOW = 0.33;        // laneMarkings paint

ok('laneWidth 4.35 single source', LANE_WIDTH === 4.35 &&
  TRAFFIC_GEOMETRY.laneWidth === 4.35);
ok('lanes fill carriageway 0..8.7 exactly',
  Math.abs(2 * LANE_WIDTH - EDGE_LINE) < 1e-9);
const innerClear = LANE_OFFSETS[0] - widest / 2;       // to centreline
const outerClear = EDGE_LINE - LANE_OFFSETS[1] - widest / 2;
ok('widest NPC clearance balanced divider vs edge line',
  Math.abs(innerClear - outerClear) < 0.01,
  `${innerClear} vs ${outerClear}`);
ok('widest NPC >=0.9 m body to double-yellow',
  innerClear - YELLOW >= 0.9, innerClear - YELLOW);
ok('widest NPC >=1.2 m body to edge line', outerClear >= 1.2, outerClear);
ok('opposing wide NPCs pass with >=2.4 m',
  2 * LANE_OFFSETS[0] - widest >= 2.4);
ok('side-by-side wide NPCs >=2.4 m', LANE_WIDTH - widest >= 2.4);
// stop bar (laneMarkings: width laneWidth*2 at side laneWidth)
// spans exactly centreline..edge line, arrows on lane centres
ok('stop bar spans entry carriageway',
  Math.abs(TRAFFIC_GEOMETRY.laneWidth * 2 - EDGE_LINE) < 1e-9);
// registry laneCentres sit on the new lane centres
let centresOk = true;
for (const R of TRAFFIC_REGISTRY) for (const ap of R.approaches)
  ap.laneCentres.forEach((c, lane) => {
    const lat = Math.abs((c.x - R.x) * ap.rx + (c.z - R.z) * ap.rz);
    if (Math.abs(lat - LANE_OFFSETS[lane]) > 0.01) centresOk = false;
  });
ok('registry laneCentres on centred lanes', centresOk);
// every lane-edge point is at its lane offset from the link
// centreline (sampled; offset sign = right of travel)
let latMin = 1e9, latMax = 0;
for (const e of P.laneEdges) {
  const link = P.links.find(l => l.id === e.link);
  for (let i = 2; i < e.points.length - 2; i += 3) {
    const p = e.points[i];
    let bd = 1e9;
    for (let j = 1; j < link.centreline.length; j++) {
      const a = link.centreline[j - 1], b = link.centreline[j];
      const vx = b[0] - a[0], vz = b[1] - a[1];
      const t = Math.max(0, Math.min(1,
        ((p.x - a[0]) * vx + (p.z - a[1]) * vz) / (vx * vx + vz * vz || 1)));
      bd = Math.min(bd, Math.hypot(p.x - a[0] - vx * t, p.z - a[1] - vz * t));
    }
    const dev = Math.abs(bd - LANE_OFFSETS[e.lane]);
    latMin = Math.min(latMin, dev); latMax = Math.max(latMax, dev);
  }
}
console.log('lane offset deviation from nominal, max', latMax.toFixed(3));
ok('lane points at nominal offset (curve geometry <0.6 m)',
  latMax < 0.6, latMax);
// swept widest-NPC footprint stays on asphalt: lanes + connectors
const swept = (edges) => {
  let poses = 0, on = 0; const hw = widest / 2, hl = 4.372 / 2;
  for (const e of edges) for (let i = 0; i < e.points.length; i++) {
    const p = e.points[i], a = e.points[Math.max(0, i - 1)],
      b = e.points[Math.min(e.points.length - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z;
    const m = Math.hypot(dx, dz) || 1; dx /= m; dz /= m; poses++;
    if ([[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw], [0, hw], [0, -hw]]
      .every(([u, v]) => deckAt(p.x + dx * u - dz * v,
        p.z + dz * u + dx * v) !== null)) on++;
  }
  return on / poses;
};
ok('widest NPC footprint 100% on asphalt (lanes)',
  swept(P.laneEdges) === 1);
for (const mv of ['left', 'through', 'right', 'uturn'])
  ok(`widest NPC footprint 100% on asphalt (${mv})`,
    swept(P.connectors.filter(c => c.movement === mv)) === 1);
// pursuit soak: lateral deviation must stay inside the divider
// clearance, so bodies never cross the double-yellow
let seed = 999;
const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648; };
const sim = createTrafficSim({ paths: P,
  signals: createTrafficSignals(), rng, cap: 18 });
const player = { x: 40, z: 330, heading: 0, vx: 0, vz: 0 };
const lat = [];
for (let t = 0; t < 300; t += 1 / 30) {
  sim.update(1 / 30, player);
  if (Math.round(t * 30) % 3) continue;
  for (const a of sim.agents)
    if (a.v >= 2 && a.recoverTime <= 0 && a.edge.kind === 'lane')
      lat.push(Math.abs(projectOnEdge(a).lateral));
}
lat.sort((a, b) => a - b);
const p99 = lat[Math.floor(0.99 * (lat.length - 1))];
console.log(`pursuit |lateral| lane n=${lat.length} p99=${p99.toFixed(3)} ` +
  `max=${lat[lat.length - 1].toFixed(3)} divider clearance=` +
  `${(innerClear - YELLOW).toFixed(3)}`);
ok('pursuit p99 inside divider clearance', p99 < innerClear - YELLOW, p99);
ok('pursuit max inside divider clearance',
  lat[lat.length - 1] < innerClear - YELLOW, lat[lat.length - 1]);
console.log(`laneCentering: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
