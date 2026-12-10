// Invisible traffic lane-path graph (Rev 27, task 72): directed lane
// polylines along every road + curved Bezier connectors through each
// junction, AAA-style traffic line nodes. Pure logic, no THREE.
// Built at runtime from TRAFFIC_PATH_LINKS centrelines (trafficPathData)
// + the signal registry (trafficSignals): right-hand traffic, 2 lanes
// per direction (inner = left/through, outer = through/right) at
// carriageway-centred lane offsets 2.175 / 6.525 m (4.35 m lanes
// filling centreline..edge-line 0..8.7 m, task 102; derived
// from TRAFFIC_GEOMETRY.laneWidth so node lines, painted arrows/
// dashes and registry laneCentres can never drift apart),
// stop-line entry nodes 17.5 m out.
// AI cars follow laneEdge.points -> connector.points -> laneEdge...,
// obeying signals via connector.movement + getState (TRAFFIC.md).
import { TRAFFIC_PATH_LINKS } from '../data/trafficPathData.js';
import { TRAFFIC_REGISTRY } from './trafficSignals.js';
import { TRAFFIC_GEOMETRY } from '../data/trafficData.js';

// Reference traffic vehicle: the in-game El Camino.
export const TRAFFIC_CAR = { width: 1.39, length: 3.45,
  mirrorWidth: 1.59 }; // mirrors ~0.10 m/side beyond the body
export const LANE_WIDTH = TRAFFIC_GEOMETRY.laneWidth; // 4.35 m
export const LANE_OFFSETS = [LANE_WIDTH * 0.5, LANE_WIDTH * 1.5];
// Clearances at the reference car (asserted in tests): body gap
// between adjacent/opposing cars, mirror gap, outer body edge and
// shoulder left to the asphalt edge (roadHalfWidth 9.5 m).
export const LANE_FIT = {
  bodyGap: LANE_WIDTH - TRAFFIC_CAR.width,          // 2.96 m
  mirrorGap: LANE_WIDTH - TRAFFIC_CAR.mirrorWidth,  // 2.76 m
  centrelineGap: LANE_OFFSETS[0] * 2 - TRAFFIC_CAR.width, // opposing
  outerEdge: LANE_OFFSETS[1] + TRAFFIC_CAR.width / 2,     // 7.22 m
  shoulder: TRAFFIC_GEOMETRY.roadHalfWidth -
    (LANE_OFFSETS[1] + TRAFFIC_CAR.width / 2),            // 4.60 m
};
export const STOP_DIST = 17.5;          // entry/exit node distance out
const MPH = 0.44704;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const rightOf = (d) => [-d[1], d[0]]; // facing d (x,z, z=south): right hand
export const headingOf = (d) => Math.atan2(d[0], d[1]);
const polyLen = (pts) => pts.reduce((s, p, i) =>
  i ? s + len(sub(p, pts[i - 1])) : s, 0);

// Densify + offset a centreline to one lane centre (offset>0 = right of
// travel A->B). Points carry deck height via yAt(x,z) when supplied.
function lanePolyline(centre, offset, yAt, yFallback) {
  const dense = [];
  for (let i = 0; i < centre.length - 1; i++) {
    const a = centre[i], b = centre[i + 1], L = len(sub(b, a));
    const n = Math.max(1, Math.round(L / 6));
    for (let k = 0; k < n; k++)
      dense.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  dense.push(centre[centre.length - 1]);
  return dense.map((p, i) => {
    const a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)];
    const r = rightOf(norm(sub(b, a)));
    const x = p[0] + r[0] * offset, z = p[1] + r[1] * offset;
    const y = yAt ? yAt(x, z) : null;
    return { x, z, y: (y === null || y === undefined || y < -50) ? yFallback(x, z) : y };
  });
}
// Trim `head`/`tail` metres of arc length off a point polyline.
function trim(pts, head, tail) {
  const cut = (list, dist) => {
    let d = dist;
    for (let i = 1; i < list.length; i++) {
      const seg = Math.hypot(list[i].x - list[i - 1].x, list[i].z - list[i - 1].z);
      if (seg >= d) {
        const t = seg ? d / seg : 0, a = list[i - 1], b = list[i];
        return [{ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
                  y: a.y + (b.y - a.y) * t }, ...list.slice(i)];
      }
      d -= seg;
    }
    return [list[list.length - 1]];
  };
  return cut(cut(pts, head).reverse(), tail).reverse();
}
// Cubic Bezier entry->exit with tangents along travel at both ends;
// handle length scales with chord (tight right, sweeping left).
function connectorCurve(p0, dir0, p3, dir3, yAt) {
  const chord = Math.hypot(p3.x - p0.x, p3.z - p0.z);
  const h = Math.max(4, Math.min(16, chord * 0.45));
  const p1 = { x: p0.x + dir0[0] * h, z: p0.z + dir0[1] * h };
  const p2 = { x: p3.x - dir3[0] * h, z: p3.z - dir3[1] * h };
  const pts = [], n = Math.max(6, Math.round(chord / 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const x = u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x;
    const z = u*u*u*p0.z + 3*u*u*t*p1.z + 3*u*t*t*p2.z + t*t*t*p3.z;
    const y = yAt ? yAt(x, z) : null;
    pts.push({ x, z, y: (y === null || y === undefined || y < -50)
      ? p0.y + (p3.y - p0.y) * t : y });
  }
  return pts;
}
function segCross(a, b, c, d) { // proper crossing point or null
  const r = sub(b, a), s = sub(d, c), den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return (t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98)
    ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
}

export function createTrafficPaths(opts = {}) {
  const yAt = opts.deckAt || null;
  const nodes = new Map(), laneEdges = [], connectors = [], links = [];
  const node = (id, kind, x, y, z, extra) => {
    if (!nodes.has(id)) nodes.set(id, { id, kind, x, y, z, ...extra });
    return nodes.get(id);
  };
  // --- lane edges along each link, both directions, 2 lanes each ---
  TRAFFIC_PATH_LINKS.forEach(([ai, aa, bi, ba, centre], li) => {
    const A = TRAFFIC_REGISTRY[ai], B = bi >= 0 ? TRAFFIC_REGISTRY[bi] : null;
    const endY = B ? B.y : A.y;
    const yFb = (x, z) => { // fallback: lerp endpoint deck heights
      const dA = Math.hypot(x - centre[0][0], z - centre[0][1]);
      const dB = Math.hypot(x - centre[centre.length-1][0],
                            z - centre[centre.length-1][1]);
      return A.y + (endY - A.y) * (dA / Math.max(1, dA + dB));
    };
    const centreLen = polyLen(centre);
    const bridge = A.y > 3 || (B && B.y > 3);
    const arterial = bridge || centreLen > 220 ||
      (A.control === 'signal' && B && B.control === 'signal');
    const speedMph = bridge ? 45 : arterial ? 35 : 25;
    const link = { id: `L${li}`, a: { inter: A.id, approach: aa },
      b: B ? { inter: B.id, approach: ba } : { terminus: true },
      centreline: centre, length: centreLen, speedMph,
      roadClass: bridge ? 'bridge' : arterial ? 'arterial' : 'local',
      lanesPerDirection: 2 };
    links.push(link);
    // dir 0: A->B (travel into B approach ba / terminus), dir 1: B->A
    for (let dir = 0; dir < 2; dir++) {
      const from = dir ? B : A, to = dir ? A : B;
      const fromApp = dir ? ba : aa, toApp = dir ? aa : ba;
      const line = dir ? [...centre].reverse() : centre;
      LANE_OFFSETS.forEach((off, lane) => {
        const full = lanePolyline(line, off, yAt, yFb);
        const pts = trim(full, STOP_DIST, STOP_DIST);
        const headDir = norm(sub([pts[1].x, pts[1].z], [pts[0].x, pts[0].z]));
        const tailDir = norm(sub([pts[pts.length-1].x, pts[pts.length-1].z],
                                 [pts[pts.length-2].x, pts[pts.length-2].z]));
        const fromId = from ? `${from.id}.${fromApp}.exit${lane}`
                            : `TERM.exit${lane}`;
        const toId = to ? `${to.id}.${toApp}.entry${lane}` : `TERM.entry${lane}`;
        node(fromId, 'exit', pts[0].x, pts[0].y, pts[0].z,
          { inter: from?.id ?? null, approach: fromApp, lane, link: link.id });
        node(toId, 'stop', pts[pts.length-1].x, pts[pts.length-1].y,
          pts[pts.length-1].z,
          { inter: to?.id ?? null, approach: toApp, lane, link: link.id });
        laneEdges.push({ id: `${link.id}.${dir}.${lane}`, kind: 'lane',
          link: link.id, dir, lane, from: fromId, to: toId, points: pts,
          length: polyLen(pts.map(p => [p.x, p.z])), speedMph,
          speedLimit: speedMph * MPH, roadClass: link.roadClass,
          headDir, tailDir,
          fromInter: from?.id ?? null, toInter: to?.id ?? null });
      });
    }
  });
  // --- curved connectors inside each junction (+ terminus U-turn) ---
  const edgeTo = new Map(laneEdges.map(e => [e.to, e]));
  const edgeFrom = new Map(laneEdges.map(e => [e.from, e]));
  const byInter = new Map();
  const addConnector = (entryEdge, exitEdge, inter, approach, movement) => {
    const p0 = entryEdge.points[entryEdge.points.length - 1];
    const p3 = exitEdge.points[0];
    const pts = connectorCurve(p0, entryEdge.tailDir, p3, exitEdge.headDir, yAt);
    const c = { id: `C${connectors.length}`, kind: 'connector', inter,
      approach, movement, from: entryEdge.to, to: exitEdge.from,
      entryLane: entryEdge.lane, exitLane: exitEdge.lane, points: pts,
      length: polyLen(pts.map(p => [p.x, p.z])),
      speedMph: movement === 'left' ? 12 : movement === 'right' ? 10 : 20,
      control: inter ? TRAFFIC_REGISTRY.find(r => r.id === inter).control
                     : 'terminus', conflicts: [] };
    c.speedLimit = c.speedMph * MPH;
    connectors.push(c);
    if (inter) { if (!byInter.has(inter)) byInter.set(inter, []);
      byInter.get(inter).push(c); }
    return c;
  };
  for (const R of TRAFFIC_REGISTRY) {
    R.approaches.forEach((ap, ai) => {
      // travel heading into junction; exit arms classified by turn angle
      const inDir = [Math.sin(ap.travelHeading), Math.cos(ap.travelHeading)];
      R.approaches.forEach((xp, xi) => {
        if (xi === ai) return; // no U-turns at junctions (policy)
        const outDir = [-Math.sin(xp.travelHeading), -Math.cos(xp.travelHeading)];
        const cross = inDir[0] * outDir[1] - inDir[1] * outDir[0];
        const dot = inDir[0] * outDir[0] + inDir[1] * outDir[1];
        const movement = dot > 0.5 ? 'through' : cross < 0 ? 'left' : 'right';
        // inner entry: left+through; outer entry: through+right.
        // Receiving lane keeps lane index (left->inner, right->outer).
        for (let lane = 0; lane < 2; lane++) {
          if (movement === 'left' && lane !== 0) continue;
          if (movement === 'right' && lane !== 1) continue;
          const eIn = edgeTo.get(`${R.id}.${ai}.entry${lane}`);
          const eOut = edgeFrom.get(`${R.id}.${xi}.exit${lane}`);
          if (eIn && eOut) addConnector(eIn, eOut, R.id, ai, movement);
        }
      });
    });
  }
  // terminus: U-turn connectors (only place U-turns exist) + despawn
  for (let lane = 0; lane < 2; lane++) {
    const eIn = edgeTo.get(`TERM.entry${lane}`);
    const eOut = edgeFrom.get(`TERM.exit${1 - lane}`);
    if (eIn && eOut) addConnector(eIn, eOut, null, -1, 'uturn');
  }
  // conflict points: connector paths crossing inside the same junction
  for (const list of byInter.values())
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const A = list[i], B = list[j];
      if (A.from === B.from || A.to === B.to) continue;
      let hit = null;
      outer: for (let a = 1; a < A.points.length; a++)
        for (let b = 1; b < B.points.length; b++) {
          hit = segCross([A.points[a-1].x, A.points[a-1].z],
            [A.points[a].x, A.points[a].z], [B.points[b-1].x, B.points[b-1].z],
            [B.points[b].x, B.points[b].z]);
          if (hit) break outer;
        }
      if (hit) { const rec = { x: hit[0], z: hit[1] };
        A.conflicts.push({ with: B.id, ...rec });
        B.conflicts.push({ with: A.id, ...rec }); }
    }
  // --- adjacency + A* over lane edges & connectors ---
  const out = new Map();
  for (const e of [...laneEdges, ...connectors]) {
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from).push(e);
  }
  const edgeById = new Map([...laneEdges, ...connectors].map(e => [e.id, e]));
  function route(fromNode, toNode) {
    if (!nodes.has(fromNode) || !nodes.has(toNode)) return null;
    const goal = nodes.get(toNode);
    const g = new Map([[fromNode, 0]]), came = new Map();
    const open = [[0, fromNode]];
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [, cur] = open.splice(bi, 1)[0];
      if (cur === toNode) break;
      for (const e of out.get(cur) || []) {
        const cost = e.length / e.speedLimit + (e.kind === 'connector' ? 2 : 0);
        const ng = g.get(cur) + cost;
        if (ng < (g.get(e.to) ?? Infinity)) {
          g.set(e.to, ng); came.set(e.to, e);
          const n = nodes.get(e.to);
          open.push([ng + Math.hypot(n.x - goal.x, n.z - goal.z) / 16, e.to]);
        }
      }
    }
    if (!came.has(toNode) && fromNode !== toNode) return null;
    const edges = []; let cur = toNode;
    while (cur !== fromNode) { const e = came.get(cur); edges.unshift(e); cur = e.from; }
    return { edges, length: edges.reduce((s, e) => s + e.length, 0),
      time: g.get(toNode) ?? 0, from: fromNode, to: toNode };
  }
  // Nearest graph node to a world point (building access anchors etc).
  // kind: 'stop'|'exit'|null. Returns {node, distance}.
  function nearestNode(x, z, kind = null) {
    let best = null, bd = Infinity;
    for (const n of nodes.values()) {
      if (kind && n.kind !== kind) continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) { bd = d; best = n; }
    }
    return { node: best, distance: bd };
  }
  // Route between world points / access anchors {x,z} or {entryX,entryZ}:
  // snap start to nearest exit node (leaving), goal to nearest stop node.
  function routePoints(a, b) {
    const ax = a.entryX ?? a.x, az = a.entryZ ?? a.z;
    const bx = b.entryX ?? b.x, bz = b.entryZ ?? b.z;
    const s = nearestNode(ax, az, 'exit'), t = nearestNode(bx, bz, 'stop');
    const r = route(s.node.id, t.node.id);
    return r && { ...r, snapFrom: s, snapTo: t };
  }
  return {
    nodes, laneEdges, connectors, links, edgeById,
    counts: () => ({ links: links.length, nodes: nodes.size,
      laneEdges: laneEdges.length, connectors: connectors.length,
      conflicts: connectors.reduce((s, c) => s + c.conflicts.length, 0) / 2 }),
    nextEdges: (nodeId) => out.get(nodeId) || [],
    connectorsFrom: (nodeId) =>
      (out.get(nodeId) || []).filter(e => e.kind === 'connector'),
    route, routePoints, nearestNode,
    // Signal/stop state governing a connector (movement-level API).
    connectorState: (connector, signals) => !connector.inter
      ? { phase: 'free', movement: connector.movement }
      : { ...signals.getState(connector.inter, connector.approach,
          connector.movement), movement: connector.movement },
  };
}
