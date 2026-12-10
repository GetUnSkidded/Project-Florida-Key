/* tests/streetLookup.test.mjs — street names + lookup (Rev 29,
   task 82). Run: node tests/streetLookup.test.mjs */
import { streetAt, createStreetTracker, STREET_INDEX }
  from '../js/systems/streetLookup.js';
import { STREETS, STREET_BY_LINK } from '../js/data/streetNames.js';
import { TRAFFIC_PATH_LINKS } from '../js/data/trafficPathData.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; } else { fail++; console.log('FAIL', name, extra); }
};

/* ---- data integrity: every link named exactly once ---- */
ok('24 streets', STREETS.length === 24, STREETS.length);
ok('65 links in network', TRAFFIC_PATH_LINKS.length === 65);
const seen = new Set();
let dup = 0;
for (const s of STREETS) for (const l of s.links) {
  if (seen.has(l)) dup++;
  seen.add(l);
}
ok('every link assigned exactly once',
   seen.size === 65 && dup === 0, `seen=${seen.size} dup=${dup}`);
ok('link indices in range',
   [...seen].every(l => l >= 0 && l < TRAFFIC_PATH_LINKS.length));
ok('street ids unique',
   new Set(STREETS.map(s => s.id)).size === STREETS.length);
ok('names non-empty', STREETS.every(s => s.name && s.id));
ok('STREET_BY_LINK complete',
   STREET_BY_LINK.filter(Boolean).length === 65);
console.log('index', STREET_INDEX);

/* ---- known positions (zoning-mockup label spots + spawn) ---- */
const spots = [
  ['spawn', -262.5, 632.5, 'Mangrove Shore Drive'],
  ['overseas north edge', 150, -712, 'Overseas Highway'],
  ['overseas east entry', 380, -713, 'Overseas Highway'],
  ['overseas diagonal', -42, -350, 'Overseas Highway'],
  ['atlantic north', 338, -430, 'Atlantic Avenue'],
  ['atlantic south', 342, 175, 'Atlantic Avenue'],
  ['coral causeway bridge', 0, 95, 'Coral Causeway'],
  ['conch downtown', 48, 200, 'Conch Street'],
  ['flagler downtown', 190, 358, 'Flagler Avenue'],
  ['harbor 1st', 105, 292, 'Harbor Street'],
  ['marina 2nd', 135, 420, 'Marina Way'],
  ['seagrape 3rd', 250, 552, 'Seagrape Street'],
  ['south beach 4th', -45, 652, 'South Beach Road'],
  ['palm west spine', -228, -500, 'Palm Avenue'],
  ['mangrove coast', -318, -60, 'Mangrove Shore Drive'],
  ['sunset diagonal', -124, -211, 'Sunset Boulevard'],
  ['turtleback', 145, -522, 'Turtleback Lane'],
  ['egret', 258, -330, 'Egret Street'],
  ['hibiscus', 232, -435, 'Hibiscus Lane'],
  ['north shore', -138, -612, 'North Shore Drive'],
  ['coconut palm', -58, 155, 'Coconut Palm Drive'],
  ['key lime', -275, -365, 'Key Lime Court'],
];
for (const [label, x, z, name] of spots) {
  const s = streetAt(x, z);
  ok(`streetAt ${label}`, s && s.name === name, JSON.stringify(s));
}
const shape = streetAt(48, 200);
ok('streetAt shape is exactly {name,id}',
   Object.keys(shape).sort().join() === 'id,name' &&
   shape.id === 'conch-street');
ok('off-road ocean is null', streetAt(600, 0) === null);
ok('off-road interior is null', streetAt(0, -50) === null);
ok('far off-map is null', streetAt(-600, -600) === null);

/* ---- coverage: lane-offset samples along every centreline ---- */
let tot = 0, named = 0, exact = 0;
TRAFFIC_PATH_LINKS.forEach((link, i) => {
  const pts = link[4], segs = [];
  let L = 0;
  for (let j = 0; j < pts.length - 1; j++) {
    const l = Math.hypot(pts[j + 1][0] - pts[j][0],
                         pts[j + 1][1] - pts[j][1]);
    segs.push(l); L += l;
  }
  for (let d = 24; d < L - 22; d += 4) {   /* mid-link only */
    let rem = d, j = 0;
    while (rem > segs[j]) { rem -= segs[j]; j++; }
    const a = pts[j], b = pts[j + 1], t = segs[j] ? rem / segs[j] : 0;
    const dx = (b[0] - a[0]) / (segs[j] || 1);
    const dz = (b[1] - a[1]) / (segs[j] || 1);
    for (const off of [-4.2, 4.2]) {        /* outer lane centres */
      const s = streetAt(a[0] + (b[0] - a[0]) * t - dz * off,
                         a[1] + (b[1] - a[1]) * t + dx * off);
      tot++;
      if (s) { named++; if (s.id === STREET_BY_LINK[i].id) exact++; }
    }
  }
});
console.log(`centreline coverage: ${named}/${tot} named, ` +
            `${exact}/${tot} exact street`);
ok('mid-link samples 100% named', named === tot);
ok('mid-link samples >=99% exact street', exact / tot >= 0.99);

/* ---- tracker: drive a polyline at 1 m steps, collect changes ---- */
function drive(tracker, path) {
  const changes = [];
  let last = null;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az)));
    for (let k = i ? 1 : 0; k <= n; k++) {
      last = tracker.update(ax + (bx - ax) * k / n,
                            az + (bz - az) * k / n);
      if (last.changed) changes.push(last.name);
    }
  }
  return { changes, last };
}

/* first street adopted silently (no toast at spawn) */
{
  const t = createStreetTracker();
  const r = t.update(-262.5, 632.5);
  ok('initial street changed=false',
     r.changed === false && r.name === 'Mangrove Shore Drive');
  const r2 = t.update(-260, 633);
  ok('same street stays quiet', r2.changed === false);
}
/* off-network first, then on: still silent; off-road holds last */
{
  const t = createStreetTracker();
  const r0 = t.update(600, 0);
  ok('off-road before any street',
     r0.name === null && r0.id === null && r0.changed === false);
  const r1 = t.update(48, 200);
  ok('first street after off-road is silent',
     r1.changed === false && r1.name === 'Conch Street');
  const r2 = t.update(0, -50);
  ok('off-road holds last street',
     r2.changed === false && r2.name === 'Conch Street');
  const r3 = t.update(48, 180);
  ok('returning to same street is quiet', r3.changed === false);
}
/* straight across an intersection: no flicker, no change.
   Harbor St east through Conch St (T31 at 41,294). */
{
  const t = createStreetTracker();
  const { changes, last } = drive(t, [[-20, 290], [140, 290]]);
  ok('crossing intersection fires nothing',
     changes.length === 0, changes.join());
  ok('still Harbor after crossing', last.name === 'Harbor Street');
}
/* genuine turn: Conch St north, right onto Harbor St east,
   then right onto Flagler Ave south — exactly two changes. */
{
  const t = createStreetTracker();
  const { changes, last } = drive(t,
    [[45, 370], [45, 304], [55, 290], [182, 290], [190, 302],
     [190, 380]]);
  ok('two genuine turns fire exactly twice',
     changes.join('|') === 'Harbor Street|Flagler Avenue',
     changes.join('|'));
  ok('ends on Flagler', last.name === 'Flagler Avenue');
}
/* corner clip: nose 8 m into Harbor and back onto Conch —
   candidate never settles, nothing fires. */
{
  const t = createStreetTracker();
  const { changes, last } = drive(t,
    [[45, 370], [45, 292], [53, 290], [45, 292], [45, 200]]);
  ok('corner clip fires nothing', changes.length === 0,
     changes.join());
  ok('still Conch after clip', last.name === 'Conch Street');
}
/* U-turn on the same street: nothing fires */
{
  const t = createStreetTracker();
  const { changes } = drive(t, [[48, 200], [48, 260], [44, 200]]);
  ok('U-turn fires nothing', changes.length === 0, changes.join());
}

/* ---- per-frame cost smoke (grid lookup, not a full scan) ---- */
{
  const t0 = performance.now();
  let hits = 0;
  for (let i = 0; i < 20000; i++)
    if (streetAt(-400 + (i % 800), -700 + (i % 1400))) hits++;
  const ms = performance.now() - t0;
  console.log(`20k streetAt: ${ms.toFixed(1)} ms, ${hits} hits`);
  ok('20k lookups fast (<500 ms)', ms < 500, ms.toFixed(1));
}

console.log(`streetLookup: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
