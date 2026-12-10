/* Signal pole grounding audit (staging 75, relocations 92).
   Run: node tests/signalGrounding.test.mjs (artifact root).
   The table itself was generated against the real model
   (tools/generate-signal-grounding.mjs in staging 75); this
   suite guards completeness/geometry so a registry or formula
   change cannot silently un-ground a pole. */
import { createTrafficSignals } from '../js/systems/trafficSignals.js';
import { TRAFFIC_GEOMETRY as G } from '../js/data/trafficData.js';
import { SIGNAL_GROUNDING } from '../js/data/signalGrounding.js';

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra ? '  ' + extra : '')); }
}

const reg = createTrafficSignals().registry();
const expected = [];
for (const inter of reg) for (const app of inter.approaches) {
  if (inter.control === 'signal') {
    const stem = inter.approaches.length === 3 && app.group === 1;
    expected.push({ inter, app, kind: stem ? 'mastShort' : 'mastLong',
      far: -G.poleFarDist, side: G.poleSideDist });
    if (inter.approaches.length >= 4)
      expected.push({ inter, app, kind: 'poleMount',
        far: -G.poleFarDist, side: -G.poleSideDist });
  }
  if (app.stopSign)
    expected.push({ inter, app, kind: 'stop',
      far: G.stopSignDist, side: G.stopSignSide });
}

ok(expected.length === 133, '133 poles expected', String(expected.length));
ok(Object.keys(SIGNAL_GROUNDING).length === 133, '133 grounding rows');

let complete = true, movesOk = true, sideOk = true, tagsOk = true;
let elevatedOk = true, flatOk = true, moved = 0, maxMove = 0;
const tagCounts = [0, 0, 0, 0, 0];
for (const e of expected) {
  const key = e.inter.id + ':' + e.app.index + ':' + e.kind;
  const row = SIGNAL_GROUNDING[key];
  if (!row || (row.length !== 4 && row.length !== 5) ||
      !row.every(Number.isFinite)) {
    complete = false; continue;
  }
  const [dx, dz, baseY, tag] = row;
  const move = Math.hypot(dx, dz);
  if (move > 0.1) moved++;
  maxMove = Math.max(maxMove, move);
  if (move > 9.3) movesOk = false; /* 92: T15:2 verge move 9.2 m */
  /* relocated pole stays off the asphalt: lateral offset from
     the approach centreline keeps |side| >= 9.8 m, except
     T15:2 whose far-right quadrant is the south leg itself;
     it sits on the grass verge east of that leg (side 6.2,
     lane-path distance 7.4 m, see signalPolePlacement). */
  const side = e.side + dx * e.app.rx + dz * e.app.rz;
  if (Math.abs(side) < 9.7 && key !== 'T15:2:mastLong') sideOk = false;
  if (row.length === 5 && !(row[4] >= 1 && row[4] <= 1.6)) sideOk = false;
  if (!(tag >= 0 && tag <= 4)) tagsOk = false; else tagCounts[tag]++;
  /* elevated junctions: footing on structure near deck height,
     never the terrain plateau metres below (the 12 m float) */
  if (e.inter.y > 3 && (tag === 3 || tag === 4 ||
      Math.abs(baseY + 0.05 - e.inter.y) > 1.6)) elevatedOk = false;
  /* flat junctions: base at street level, not floating/sunk */
  if (e.inter.y <= 3 && (baseY < 1.2 || baseY > 3.2)) flatOk = false;
}
ok(complete, 'every pole has a finite grounding row');
ok(movesOk, 'relocations bounded (max ' + maxMove.toFixed(2) + ' m)');
ok(moved === 38, '38 poles relocated (18 grounding + 12 off lanes + 8 Rev34 lane-widening)', String(moved));
ok(sideOk, 'all poles off asphalt (|side| >= 9.7 m)');
ok(tagsOk, 'surface tags valid');
ok(tagCounts[0] === 22 && tagCounts[1] === 101 && tagCounts[3] === 10 &&
   tagCounts[4] === 0,
  'surfaces: 22 pavement / 101 pad-deck / 10 grass plinth / 0 sand',
  tagCounts.join('/'));
ok(elevatedOk, 'elevated-junction poles on structure near deck');
ok(flatOk, 'flat-junction bases at street level (embed -0.05)');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
