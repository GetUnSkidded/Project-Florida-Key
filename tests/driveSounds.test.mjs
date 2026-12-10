/* User Drive-folder sounds: pools, randomisation, asset presence.
   Run: node tests/driveSounds.test.mjs (from artifact/staging root) */
import { existsSync } from 'node:fs';
import { CREAK_SAMPLES, createCreakTrigger } from '../js/systems/suspensionAudio.js';
import { CRASH_SAMPLES, pickCrashSample } from '../js/systems/crashAudio.js';

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; } else { fail++; console.log('FAIL:', name); }
}
function seqRng(vals) { let i = 0; return () => vals[i++ % vals.length]; }

/* pools: 9 user suspension variants, 7 user collision variants */
ok(CREAK_SAMPLES.length === 9, '9 creak variants (' + CREAK_SAMPLES.length + ')');
ok(CRASH_SAMPLES.crash.length === 7, '7 crash variants');
ok(CRASH_SAMPLES.scrape.length >= 2 && CRASH_SAMPLES.clang.length >= 2,
   'scrape + clang pools randomised (>=2 each)');
ok(CRASH_SAMPLES.loop.length === 1, 'scrape loop present');

/* every referenced asset exists on disk (served path = file path) */
const all = [...CREAK_SAMPLES, ...Object.values(CRASH_SAMPLES).flat(),
             'assets/audio/radio-static.mp3'];
for (const url of new Set(all))
  ok(existsSync(url), 'asset exists: ' + url);

/* no stale CC0-era asset names referenced */
ok(!all.some(u => /scrape-[12]\.mp3|clang-1\.mp3/.test(u)),
   'old scrape-1/2 + clang-1 assets unreferenced (parent deletes)');

/* crash pools: random, never same variant twice in a row, all reachable */
for (const kind of ['crash', 'scrape', 'clang']) {
  const rng = seqRng([0.0, 0.0, 0.13, 0.29, 0.44, 0.58, 0.72, 0.86, 0.99, 0.99]);
  const picks = Array.from({ length: 60 }, () => pickCrashSample(kind, rng));
  ok(picks.every(p => CRASH_SAMPLES[kind].includes(p)), kind + ' picks in pool');
  ok(picks.every((p, i) => i === 0 || p !== picks[i - 1]),
     kind + ' never repeats back-to-back');
  ok(new Set(picks).size === CRASH_SAMPLES[kind].length,
     kind + ' all variants reachable (' + new Set(picks).size + ')');
}

/* creaks: variant random across all 9, never repeats, rate randomised */
{
  const tr = createCreakTrigger({ rng: seqRng([0.5, 0.01, 0.5, 0.12, 0.5, 0.23,
    0.5, 0.34, 0.5, 0.45, 0.5, 0.56, 0.5, 0.67, 0.5, 0.78, 0.5, 0.89, 0.5, 0.99]) /* rate rng, then variant rng */ });
  const variants = [], rates = [];
  for (let i = 0; i < 40 && variants.length < 10; i++) {
    // landing events: immediate fire, variant+rate from trigger
    const ev = tr.update(0.4, { speed: 0, grounded: true,
      landingSeq: i, landingFall: 4 });
    if (ev) { variants.push(ev.variant); rates.push(ev.rate); }
  }
  ok(variants.length >= 9, 'creak events fired (' + variants.length + ')');
  ok(variants.every(v => v >= 0 && v < 9), 'creak variants in 0..8');
  ok(variants.every((v, i) => i === 0 || v !== variants[i - 1]),
     'creak variant never repeats back-to-back');
  ok(new Set(variants).size >= 8,
     'creak variants spread across pool (' + new Set(variants).size + ' distinct)');
}

console.log(`driveSounds: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
