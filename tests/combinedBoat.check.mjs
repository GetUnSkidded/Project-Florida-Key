/* Composition check: task 20 alignment (patched suspension) +
   task 21 boat layer (bodyDynamics) over flat -> 30deg ramp ->
   crest -> flat top. Alignment must track ground exactly;
   shell offset may lag/wallow but must decay to ~0 on the flat
   top (no stale ramp angle from either layer). */
import { pathToFileURL } from 'node:url';
const SHIPPED = new URL('../js', import.meta.url).pathname;
const STAGED = new URL('../js', import.meta.url).pathname;
const T20 = STAGED;
const T21 = STAGED;
const { buildGroundIndex, createRaycastGround } =
  await import(pathToFileURL(SHIPPED + '/systems/groundRaycast.js'));
const { createSuspension } =
  await import(pathToFileURL(T20 + '/systems/suspension.js'));
const { createBodyDynamics } =
  await import(pathToFileURL(T21 + '/systems/bodyDynamics.js'));

function quad(name, a, b, c, d) {
  const pos = new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]);
  return { name, geometry: { attributes: { position: { array: pos, count: 6 } }, index: null } };
}
const g = Math.tan(30 * Math.PI / 180), top = 20 * g;
const idx = buildGroundIndex([
  quad('Asphalt', [-10, 0, -30], [10, 0, -30], [10, 0, 0], [-10, 0, 0]),
  quad('Asphalt', [-10, 0, 0], [10, 0, 0], [10, top, 20], [-10, top, 20]),
  quad('Asphalt', [-10, top, 20], [10, top, 20], [10, top, 80], [-10, top, 80]),
], { scale: 1, lift: 0 });
const fallback = { sample(x, z, r, out) { out = out || {}; out.y = -2;
  out.terrainY = -2; out.deckWeight = 0; out.distToRoad = 9; out.gradX = 0;
  out.gradZ = 0; out.surface = 'grass'; out.grip = .74; out.drag = .3;
  out.rough = .01; return out; } };
const ground = createRaycastGround({ index: idx, fallback });
const susp = createSuspension({ ground });
const dyn = createBodyDynamics({ dimensions: susp.dimensions });
const st = { x: 0, z: -8, y: 0, bodyY: 0, heading: 0, pitch: 0, roll: 0,
  pitchVel: 0, rollVel: 0, bodyYVel: 0, grounded: true };
susp.reset(st);
const DEG = 180 / Math.PI, h = 1 / 240, speed = 6;
let maxAlignTop = 0, minContacts = 4, maxShellOffset = 0, end = null;
for (let z = -8; z < 70; z += speed * h) {
  st.z = z;
  const info = susp.update(st, h, false);
  const d = dyn.update(h, { alignmentY: st.bodyY, alignmentPitch: st.pitch,
    alignmentRoll: st.roll, speed, yawRate: 0, rough: info.rough,
    grounded: true });
  minContacts = Math.min(minContacts, info.contactCount);
  maxShellOffset = Math.max(maxShellOffset, Math.abs(d.pitch));
  if (z > 26) maxAlignTop = Math.max(maxAlignTop, Math.abs(st.pitch));
  end = { z, alignPitch: st.pitch, shellOffset: d.pitch, heave: d.heave,
          shellPitchTotal: st.pitch + d.pitch };
}
console.log('min contacts', minContacts + '/4',
  '| max |alignment pitch| on flat top', (maxAlignTop * DEG).toFixed(3) + 'deg',
  '| max |shell pitch offset| (boat lag)', (maxShellOffset * DEG).toFixed(2) + 'deg',
  '| end shell offset', (end.shellOffset * DEG).toFixed(3) + 'deg',
  '| end heave', (end.heave * 100).toFixed(2) + 'cm');
const ok = minContacts === 4 && maxAlignTop < 1 / DEG &&
  Math.abs(end.shellOffset) < 0.2 / DEG && Math.abs(end.heave) < 0.01 &&
  maxShellOffset > 0.5 / DEG; /* boat lag actually present */
console.log(ok ? 'PASS combined alignment+boat' : 'FAIL combined');
process.exit(ok ? 0 : 1);
