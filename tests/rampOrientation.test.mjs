/* Task 20 regression: car orientation stuck at ramp angle.
   Synthetic geometry driven through the REAL groundRaycast +
   suspension modules: flat -> STEEP ramp -> crest -> flat top
   (fallback terrain far below, like the bridge), and the mirror
   descent, plus a steep valley. Asserts body pitch tracks the
   ground under the wheels through the crest, contacts never
   latch off, and tyres stay on the deck.
   Module source: FK_SRC env (default: shipped artifact js/). */
import { pathToFileURL } from 'node:url';
const SHIPPED = new URL('../js', import.meta.url).pathname;
const SRC = process.env.FK_SRC || SHIPPED;   /* suspension under test */
const { buildGroundIndex, createRaycastGround } =
  await import(pathToFileURL(SHIPPED + '/systems/groundRaycast.js'));
const { createSuspension } =
  await import(pathToFileURL(SRC + '/systems/suspension.js'));

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}
const DEG = 180 / Math.PI;

function quad(name, a, b, c, d) {
  const pos = new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]);
  return { name, geometry: { attributes: { position: { array: pos, count: 6 } }, index: null } };
}
/* Deck profile along +z: flat y=0 (z<0), ramp grade g (0..20),
   flat top y=20g (z>20). Width x -10..10. */
function deckGround(g) {
  const top = 20 * g;
  const idx = buildGroundIndex([
    quad('Asphalt', [-10, 0, -30], [10, 0, -30], [10, 0, 0], [-10, 0, 0]),
    quad('Asphalt', [-10, 0, 0], [10, 0, 0], [10, top, 20], [-10, top, 20]),
    quad('Asphalt', [-10, top, 20], [10, top, 20], [10, top, 60], [-10, top, 60]),
  ], { scale: 1, lift: 0 });
  const fallback = { sample(x, z, refY, out) { out = out || {};
    out.y = -2; out.terrainY = -2; out.deckY = null; out.distToRoad = 9;
    out.deckWeight = 0; out.gradX = 0; out.gradZ = 0; out.surface = 'grass';
    out.grip = 0.74; out.drag = 0.3; out.rough = 0.1; return out; } };
  return createRaycastGround({ index: idx, fallback });
}
const groundY = (g, z) => z < 0 ? 0 : (z > 20 ? 20 * g : g * z);

/* Drive the suspension kinematically at constant speed, 240 Hz,
   heading 0 (+z = nose). Returns per-step trace. */
function drive(g, z0, z1, speed, heading = 0) {
  const susp = createSuspension({ ground: deckGround(g) });
  const st = { x: 0, z: z0, y: groundY(g, z0), bodyY: groundY(g, z0),
    heading, pitch: 0, roll: 0, pitchVel: 0, rollVel: 0,
    bodyYVel: 0, grounded: true };
  susp.reset(st);
  const h = 1 / 240, dir = Math.sign(z1 - z0), trace = [];
  let z = z0;
  while ((z1 - z) * dir > 0) {
    z += dir * speed * h; st.z = z;
    const info = susp.update(st, h, false);
    st.y = info.supportY;
    trace.push({ z, pitch: st.pitch, bodyY: st.bodyY,
      contacts: info.contactCount, residual: info.maxResidual,
      wheelY: [...info.wheelY], targetPitch: info.pitch });
  }
  return trace;
}

/* --- 1. Steep climb 30 deg -> crest -> flat top, slow (photo) --- */
for (const [label, g, speed] of [['30deg climb @2m/s', Math.tan(30 / DEG), 2],
                                 ['30deg climb @12m/s', Math.tan(30 / DEG), 12],
                                 ['25deg climb @2m/s', Math.tan(25 / DEG), 2],
                                 ['20deg climb @2m/s', Math.tan(20 / DEG), 2]]) {
  const tr = drive(g, -8, 45, speed);
  const onTop = tr.filter(t => t.z > 26);           /* all wheels on flat top */
  const worstTopPitch = Math.max(...onTop.map(t => Math.abs(t.pitch)));
  const minContactsTop = Math.min(...onTop.map(t => t.contacts));
  const worstResid = Math.max(...tr.map(t => t.residual));
  const midRamp = tr.filter(t => t.z > 8 && t.z < 12);
  const rampPitchErr = Math.max(...midRamp.map(t =>
    Math.abs(t.pitch + Math.atan(g))));
  console.log(label + ': top pitch ' + (worstTopPitch * DEG).toFixed(2) +
    'deg, contacts on top ' + minContactsTop + '/4, ramp pitch err ' +
    (rampPitchErr * DEG).toFixed(2) + 'deg, worst tyre residual ' +
    (worstResid * 100).toFixed(1) + 'cm');
  ok(worstTopPitch < 1 / DEG, label + ': pitch level on flat top (<1deg)',
     (worstTopPitch * DEG).toFixed(2) + 'deg');
  ok(minContactsTop === 4, label + ': all 4 contacts alive on top');
  ok(rampPitchErr < 1.5 / DEG, label + ': pitch matches ramp mid-climb');
  ok(worstResid < 0.035, label + ': tyre residual <3.5cm throughout',
     (worstResid * 100).toFixed(1) + 'cm');
}

/* --- 2. Steep descent: flat top -> ramp down -> flat bottom --- */
{
  const g = Math.tan(30 / DEG);
  const tr = drive(g, 45, -8, 3);
  const atBottom = tr.filter(t => t.z < -4);
  const worstPitch = Math.max(...atBottom.map(t => Math.abs(t.pitch)));
  const minContacts = Math.min(...atBottom.map(t => t.contacts));
  console.log('30deg descent: bottom pitch ' + (worstPitch * DEG).toFixed(2) +
    'deg, contacts ' + minContacts + '/4');
  ok(worstPitch < 1 / DEG, 'descent: pitch level on flat bottom');
  ok(minContacts === 4, 'descent: all 4 contacts alive at bottom');
}

/* --- 3. Crest continuity: no pitch snap anywhere --- */
{
  const g = Math.tan(30 / DEG);
  const tr = drive(g, -8, 45, 8);
  let worstStep = 0;
  for (let i = 1; i < tr.length; i++)
    worstStep = Math.max(worstStep, Math.abs(tr[i].pitch - tr[i - 1].pitch));
  console.log('crest continuity: worst pitch step/substep ' +
    (worstStep * DEG).toFixed(3) + 'deg');
  /* Rev14 softer chassis: peak pitch rate through the crest is
     0.538 deg/substep (shipped stiff: 0.490) — a smooth catch-up
     ramp, not a snap; bound at 0.6 to catch true discontinuities
     (the 21.8 deg latch jumped far harder). */
  ok(worstStep < 0.6 / DEG, 'no orientation snap through crest');
}

/* --- 4. Parked straddling the crest, then creep over --- */
{
  const g = Math.tan(30 / DEG);
  const tr = drive(g, 18.5, 30, 0.5);
  const end = tr[tr.length - 1];
  ok(Math.abs(end.pitch) < 1 / DEG && end.contacts === 4,
     'creep over crest ends level with 4 contacts',
     (end.pitch * DEG).toFixed(2) + 'deg c=' + end.contacts);
}

/* --- 5. Facing downhill (nose-down steep descent) --- */
{
  const g = Math.tan(30 / DEG);
  const tr = drive(g, 45, -8, 3, Math.PI);
  const atBottom = tr.filter(t => t.z < -4);
  const worstPitch = Math.max(...atBottom.map(t => Math.abs(t.pitch)));
  const minContacts = Math.min(...atBottom.map(t => t.contacts));
  const midRamp = tr.filter(t => t.z > 8 && t.z < 12);
  const rampErr = Math.max(...midRamp.map(t => Math.abs(t.pitch - Math.atan(g))));
  console.log('30deg nose-down descent: bottom pitch ' +
    (worstPitch * DEG).toFixed(2) + 'deg, contacts ' + minContacts +
    '/4, ramp err ' + (rampErr * DEG).toFixed(2) + 'deg');
  ok(worstPitch < 1 / DEG && minContacts === 4,
     'nose-down descent ends level, 4 contacts');
  ok(rampErr < 1.5 / DEG, 'nose-down pitch matches ramp mid-descent');
}

/* --- 6. Under-bridge: overhead deck must stay rejected --- */
{
  const idx = buildGroundIndex([
    quad('Asphalt', [-20, 0, -20], [20, 0, -20], [20, 0, 20], [-20, 0, 20]),
    quad('Asphalt', [-5, 6, -20], [5, 6, -20], [5, 6, 20], [-5, 6, 20]),
  ], { scale: 1, lift: 0 });
  const fallback = { sample(x, z, r, out) { out = out || {}; out.y = -2;
    out.terrainY = -2; out.deckWeight = 0; out.distToRoad = 9; out.gradX = 0;
    out.gradZ = 0; out.surface = 'grass'; out.grip = .74; out.drag = .3;
    out.rough = .1; return out; } };
  const susp = createSuspension({ ground: createRaycastGround({ index: idx, fallback }) });
  const st = { x: 0, z: -15, y: 0, bodyY: 0, heading: 0, pitch: 0, roll: 0,
    pitchVel: 0, rollVel: 0, bodyYVel: 0, grounded: true };
  /* no reset(): snap uses refY=null (spawn = highest surface);
     driving under a deck starts from a known body height */
  let maxY = -1e9, info;
  for (let i = 0; i < 240 * 10; i++) { st.z += 3 / 240; info = susp.update(st, 1 / 240, false); maxY = Math.max(maxY, st.bodyY); }
  ok(maxY < 0.1 && info.contactCount === 4,
     'driving under bridge never snaps onto deck', 'maxY=' + maxY.toFixed(3));
}

/* --- 7. One side over a drop: no yank, recovers --- */
{
  const idx = buildGroundIndex([
    quad('Asphalt', [-10, 0, -30], [0.4, 0, -30], [0.4, 0, 30], [-10, 0, 30]),
  ], { scale: 1, lift: 0 });
  const fallback = { sample(x, z, r, out) { out = out || {}; out.y = -3;
    out.terrainY = -3; out.deckWeight = 0; out.distToRoad = 9; out.gradX = 0;
    out.gradZ = 0; out.surface = 'grass'; out.grip = .74; out.drag = .3;
    out.rough = .1; return out; } };
  const susp = createSuspension({ ground: createRaycastGround({ index: idx, fallback }) });
  const st = { x: 0, z: 0, y: 0, bodyY: 0, heading: 0, pitch: 0, roll: 0,
    pitchVel: 0, rollVel: 0, bodyYVel: 0, grounded: true };
  let info;
  for (let i = 0; i < 240; i++) info = susp.update(st, 1 / 240, false);
  ok(Math.abs(st.roll) < 2 / DEG && Math.abs(st.bodyY) < 0.05,
     'right wheels over drop: body stays level on left wheels',
     'roll=' + (st.roll * DEG).toFixed(2) + 'deg bodyY=' + st.bodyY.toFixed(3));
}

console.log('\n' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
