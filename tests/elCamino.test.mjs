/* tests/elCamino.test.mjs — El Camino costume (task 22).
   Run from artifact root: node tests/elCamino.test.mjs
   Parses the shipped GLB with the shipped parser/planner and
   asserts part mapping, fit-to-chassis dims and wheel pivots. */
import { readFileSync } from 'node:fs';
import assert from 'node:assert';
import { parseElCaminoGLB, planElCamino, partsBounds,
         EL_CAMINO_WHEELS, EL_CAMINO_BLACK_PARTS,
         EL_CAMINO_PAINT_COLOR, isElCaminoPaintPart,
         srgbHexToLinear }
  from '../js/entities/elCamino.js';
import { CAR } from '../js/core/config.js';

let n = 0;
const ok = (cond, msg) => { assert(cond, msg); n++; console.log('ok -', msg); };
const near = (a, b, eps, msg) =>
  ok(Math.abs(a - b) <= eps, `${msg} (${a.toFixed(4)} vs ${b.toFixed(4)})`);

const buf = readFileSync(new URL('../assets/car/elcamino.glb', import.meta.url));
const parts = parseElCaminoGLB(buf.buffer.slice(buf.byteOffset,
                                               buf.byteOffset + buf.byteLength));
ok(parts.length === 20, '20 named parts parsed');
const names = parts.map(p => p.name);
for (const w of EL_CAMINO_WHEELS) {
  ok(names.includes(w.tyre), `tyre part ${w.tyre} present`);
  ok(names.includes(w.hub), `hub part ${w.hub} present`);
}
for (const b of EL_CAMINO_BLACK_PARTS)
  ok(names.includes(b), `black part ${b} present`);

const src = partsBounds(parts);
near(src.max[0] - src.min[0], 1.9046, 0.001, 'source width 1.905');
near(src.max[2] - src.min[2], 5.0719, 0.001, 'source length 5.072');

const plan = planElCamino(parts);
ok(plan.shell.length === 12, '12 shell parts (20 - 8 wheel parts)');
ok(plan.wheels.length === 4, '4 wheel assemblies');
ok(plan.wheels[0].front && plan.wheels[1].front &&
   !plan.wheels[2].front && !plan.wheels[3].front, 'front pair flagged');

/* Footprint after transform = red box car body footprint. */
const shellBounds = partsBounds(plan.shell);
near(shellBounds.max[0] - shellBounds.min[0], CAR.bodyW, 0.002,
     'shell width = CAR.bodyW');
near(shellBounds.max[2] - shellBounds.min[2], CAR.bodyL, 0.002,
     'shell length = CAR.bodyL');
near((shellBounds.max[2] + shellBounds.min[2]) / 2, 0, 0.002,
     'footprint centred on chassis origin');
ok(shellBounds.max[1] < CAR.overallH + 0.02,
   `height ${shellBounds.max[1].toFixed(3)} within box car ${CAR.overallH}`);

/* Wheels: round, chassis diameter, hub at pivot, ground touch. */
plan.wheels.forEach((w, i) => {
  const tb = partsBounds([w.tyre]);
  near(tb.max[1] - tb.min[1], 2 * CAR.wheelR, 0.002, `wheel ${i} diameter`);
  near(tb.max[2] - tb.min[2], 2 * CAR.wheelR, 0.002, `wheel ${i} round (z)`);
  near((tb.max[1] + tb.min[1]) / 2, 0, 0.002, `wheel ${i} pivot at hub (y)`);
  near((tb.max[2] + tb.min[2]) / 2, 0, 0.002, `wheel ${i} pivot at hub (z)`);
  near(w.hubPos[1] + tb.min[1], 0, 0.002, `wheel ${i} touches ground y=0`);
  ok(Math.abs(w.hubPos[0]) + (tb.max[0] - tb.min[0]) / 2 <= CAR.halfW,
     `wheel ${i} outer face inside collision halfW`);
});
near(plan.wheels[0].hubPos[2], CAR.axleZ, 0.02, 'front hub z ~ chassis axle');
ok(plan.wheels[2].hubPos[2] < -0.8 && plan.wheels[2].hubPos[2] > -0.95,
   'rear hub z at El Camino arch (-0.875), long rear overhang');

/* Missing-part guard -> caller falls back to box car. */
assert.throws(() => planElCamino(parts.filter(p => p.name !== 'Bedliner')),
              /missing part/);
n++; console.log('ok - missing part throws for fallback');

/* Body paint #7196a5 (Rev 15): exactly one paint part,
   bedliner (Paint2) excluded, sRGB->linear conversion exact. */
ok(EL_CAMINO_PAINT_COLOR === 0x7196a5, 'paint colour constant #7196a5');
const paintParts = parts.filter(isElCaminoPaintPart);
ok(paintParts.length === 1 && paintParts[0].name === 'body.002',
   'exactly one Paint part: body.002');
ok(!isElCaminoPaintPart(parts.find(p => p.name === 'Bedliner')),
   'Bedliner (Paint2) is not paint — stays black');
ok(!EL_CAMINO_BLACK_PARTS.includes('body.002'),
   'paint part not in black list');
const lin = srgbHexToLinear(EL_CAMINO_PAINT_COLOR);
near(lin[0], 0.16513, 0.0001, 'paint linear R');
near(lin[1], 0.30499, 0.0001, 'paint linear G');
near(lin[2], 0.37626, 0.0001, 'paint linear B');
/* Round-trip: linear -> sRGB bytes returns the hex. */
const back = lin.map(c => Math.round(255 *
  (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)));
ok(back[0] === 0x71 && back[1] === 0x96 && back[2] === 0xa5,
   `paint round-trips to #7196a5 (${back.join(',')})`);
/* Authored finish preserved on the paint part. */
near(paintParts[0].metallic, 0.2417, 0.001, 'paint metalness kept');
near(paintParts[0].roughness, 0.1583, 0.001, 'paint roughness kept');

console.log(`\nelCamino: ${n} checks passed`);
