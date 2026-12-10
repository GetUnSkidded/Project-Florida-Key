/* Payload manifest (Rev 23, single denominator Rev 26):
   node tests/payloadManifest.test.mjs
   Walks the REAL index.html + assets/ tree (artifact root =
   parent of tests/) and fails if the manifest total drifts
   from disk — the guard that stops the loading screen going
   stale again (it sat at 151 MB while the game grew to 164).
   Rev 26: ONE denominator — bar/MB/% all divide by
   LOAD_TOTAL_MB; shipped total is a guard, never displayed.
   Parent must delete assets/blueprint.png (1.45 MB, dead
   reference) or the disk check fails by design.
   In staging (no assets/) the disk check skips with a note. */
import assert from 'node:assert';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAYLOAD_BUCKETS, PAYLOAD_TOTAL_MB, LOAD_TOTAL_MB, loadedMB }
  from '../js/data/payloadManifest.js';

assert.ok(PAYLOAD_TOTAL_MB > 183 && PAYLOAD_TOTAL_MB < 187,
  'shipped ~184.9 MB Rev34 (buildings re-bake +1.61, cars +0.21): ' +
  PAYLOAD_TOTAL_MB.toFixed(1));
assert.ok(LOAD_TOTAL_MB > 177 && LOAD_TOTAL_MB < 180,
  'one denominator ~178.2 MB fetched-by-Ready: ' +
  LOAD_TOTAL_MB.toFixed(1));
assert.ok(!PAYLOAD_BUCKETS.some(b => b.key === 'misc'),
  'no misc/blueprint bucket');
const lazyMB = PAYLOAD_BUCKETS.filter(b => !b.load)
  .reduce((a, b) => a + b.mb, 0);
assert.ok(Math.abs(LOAD_TOTAL_MB + lazyMB - PAYLOAD_TOTAL_MB) < 0.01,
  'load + lazy = shipped');
/* Label arithmetic (user screenshot): MB, total and % agree. */
assert.strictEqual(Math.round(121 / Math.round(LOAD_TOTAL_MB) * 100), 68,
  '121 MB reads 68% of the one denominator');
assert.ok(PAYLOAD_BUCKETS.some(b => b.key === 'traffic'),
  'traffic kit counted');
assert.ok(PAYLOAD_BUCKETS.some(b => b.key === 'audio' && !b.load),
  'lazy audio+revforge in shipped, not denominator');
/* loadedMB: code pre-counted, fractions clamp, lazy excluded. */
assert.ok(Math.abs(loadedMB({}) - 1.95) < 0.01, 'boot got = code');
const all = {}; for (const b of PAYLOAD_BUCKETS) all[b.key] = 1;
assert.ok(Math.abs(loadedMB(all) - LOAD_TOTAL_MB) < 0.01,
  'all load buckets done = denominator');
assert.ok(Math.abs(loadedMB({ model: 2 }) - (1.95 + 45.92)) < 0.01,
  'fractions clamp at 1');
assert.ok(PAYLOAD_BUCKETS.some(b => b.key === 'buildings' && b.load),
  'Rev33 building chunks counted in denominator');
assert.ok(PAYLOAD_BUCKETS.some(b => b.key === 'npc' && b.load),
  'Rev33 NPC cars counted in denominator');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(root, 'assets')) && existsSync(join(root, 'index.html'))){
  let bytes = statSync(join(root, 'index.html')).size;
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })){
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p); else bytes += statSync(p).size;
  } };
  walk(join(root, 'assets'));
  const diskMB = bytes / 1e6;
  assert.ok(Math.abs(diskMB - PAYLOAD_TOTAL_MB) <= 0.75,
    'manifest ' + PAYLOAD_TOTAL_MB.toFixed(2) + ' MB vs disk ' +
    diskMB.toFixed(2) + ' MB — re-measure payloadManifest.js');
  console.log('payloadManifest: disk ' + diskMB.toFixed(2) +
    ' MB, manifest ' + PAYLOAD_TOTAL_MB.toFixed(2) + ' MB');
} else {
  console.log('payloadManifest: staging (no assets/) — disk check skipped');
}
console.log('payloadManifest: all checks passing');
