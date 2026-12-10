// Debug visualisation of the traffic lane-path graph (Rev 27, task 72):
// coloured directed lane lines + curved junction connectors, like the
// AAA node-editor references. OFF by default (invisible in normal
// play); toggle with F2. Lane edges cyan (inner) / blue (outer),
// connectors green=left, yellow=through, red=right, magenta=U-turn,
// stop-line nodes as green ticks, conflict points as white dots.
// Lines float 0.35 m over the deck, depth-tested, no colliders.
const COLOURS = { lane0: 0x22d3ee, lane1: 0x2563eb, left: 0x22c55e,
  through: 0xfacc15, right: 0xef4444, uturn: 0xe879f9, stop: 0x4ade80,
  conflict: 0xffffff };

function lineSegments(THREE, polylines, colour, lift = 0.35) {
  const pos = [];
  for (const pts of polylines)
    for (let i = 1; i < pts.length; i++)
      pos.push(pts[i - 1].x, pts[i - 1].y + lift, pts[i - 1].z,
               pts[i].x, pts[i].y + lift, pts[i].z);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',
    new THREE.Float32BufferAttribute(pos, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial(
    { color: colour, transparent: true, opacity: 0.9 }));
}
function dots(THREE, points, colour, size = 0.9) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(
    points.flatMap(p => [p.x, p.y + 0.45, p.z]), 3));
  return new THREE.Points(geo, new THREE.PointsMaterial(
    { color: colour, size, sizeAttenuation: true }));
}

export function createTrafficDebug(scene, paths, opts = {}) {
  const THREE = globalThis.THREE;
  const group = new THREE.Group();
  group.name = 'traffic-paths-debug';
  group.visible = false; // invisible in normal play
  for (const lane of [0, 1])
    group.add(lineSegments(THREE,
      paths.laneEdges.filter(e => e.lane === lane).map(e => e.points),
      COLOURS[`lane${lane}`]));
  for (const movement of ['left', 'through', 'right', 'uturn'])
    group.add(lineSegments(THREE,
      paths.connectors.filter(c => c.movement === movement)
        .map(c => c.points), COLOURS[movement], 0.5));
  const stops = [...paths.nodes.values()].filter(n => n.kind === 'stop');
  group.add(dots(THREE, stops, COLOURS.stop, 1.1));
  const conflicts = [];
  for (const c of paths.connectors)
    for (const k of c.conflicts) conflicts.push({ x: k.x, z: k.z, y: 1.6 });
  group.add(dots(THREE, conflicts, COLOURS.conflict, 0.7));
  scene.add(group);
  const api = {
    group,
    get visible() { return group.visible; },
    setVisible(v) { group.visible = !!v; return group.visible; },
    toggle() { return api.setVisible(!group.visible); },
  };
  if (opts.key !== false && typeof window !== 'undefined')
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F2') { e.preventDefault(); api.toggle(); }
    });
  return api;
}
