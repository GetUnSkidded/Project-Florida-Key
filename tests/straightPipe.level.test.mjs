/* Offline level assertions for the straight-pipe tune: renders the
   real RevForge wasm in Node (main-thread sound brick) and checks
   the shipped config is loud, unclipped, and crackles on lift-off.
   Run: node tests/straightPipe.level.test.mjs */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { loadRevforge } from '../js/vendor/revforge.js';
import { ENGINE_AUDIO_CONFIG } from '../js/systems/engineAudio.js';

const SR = 48000;
const inst = await loadRevforge(
  readFileSync(new URL('../assets/revforge/revforge.wasm', import.meta.url)));
const db = x => 20 * Math.log10(x || 1e-12);
function render(opts, fn, secs) {
  const s = inst.createSound({ ...opts, sampleRate: SR });
  s.setListener(ENGINE_AUDIO_CONFIG.listener); s.setVolume(1);
  const N = 128, tot = Math.floor(secs * SR / N); const L = [], R = []; let t = 0;
  for (let i = 0; i < tot; i++) {
    t += N / SR; s.setInput({ time: t, ...fn(t) });
    const [l, r] = s.render(N, true); L.push(...l); R.push(...r);
  }
  const out = { L, R, pops: s.pops, levelDbA: s.levelDbA }; s.destroy(); return out;
}
function postChain(L, R) {
  const g = ENGINE_AUDIO_CONFIG.masterGain, c = ENGINE_AUDIO_CONFIG.softClipCeiling;
  const o = ENGINE_AUDIO_CONFIG.outputGain ?? 1;
  const f = x => o * c * Math.tanh(x * g / c);
  return [L.map(f), R.map(f)];
}
function stats(L, R) {
  const a = L.slice(SR), b = R.slice(SR);
  const rms = x => Math.sqrt(x.reduce((s, y) => s + y * y, 0) / x.length);
  const pk = x => x.reduce((m, y) => Math.max(m, Math.abs(y)), 0);
  return { rms: db((rms(a) + rms(b)) / 2), peak: db(Math.max(pk(a), pk(b))) };
}
let passed = 0; const check = (n, fn) => { fn(); passed++; console.log('ok -', n); };

const cruise = () => ({ rpm: 2500, throttle: 0.35, load: 0.35, gear: 4, clutch: 1, speedMs: 20 });
const wot = () => ({ rpm: 5500, throttle: 1, load: 1, gear: 3, clutch: 1, speedMs: 25 });
const idle = () => ({ rpm: 750, throttle: 0, load: 0.05, gear: 1, clutch: 1, speedMs: 0 });

const after = render({ json: ENGINE_AUDIO_CONFIG.presetJson }, cruise, 3);
const before = render({ preset: 'v8_cross_plane' }, cruise, 3);
check('straight pipe >> sport at listener (dB(A))',
  () => assert.ok(after.levelDbA > before.levelDbA + 8,
    `${after.levelDbA} vs ${before.levelDbA}`));
check('cruise post-chain RMS Rev30 band (-19..-14 dBFS, 2x Rev29)',
  () => { const r = stats(...postChain(after.L, after.R)).rms; assert.ok(r > -19 && r < -14, r); });
check('cruise peak capped (< -7 dBFS at Rev30 gain, ceiling -8.2)',
  () => assert.ok(stats(...postChain(after.L, after.R)).peak < -7));
const w = render({ json: ENGINE_AUDIO_CONFIG.presetJson }, wot, 3);
check('WOT RMS Rev30 band and peak capped', () => {
  const s = stats(...postChain(w.L, w.R));
  assert.ok(s.rms > -20 && s.rms < -15 && s.peak < -7, JSON.stringify(s));
});
const i = render({ json: ENGINE_AUDIO_CONFIG.presetJson }, idle, 3);
check('idle present at Rev30 gain (RMS > -31 dBFS)',
  () => assert.ok(stats(...postChain(i.L, i.R)).rms > -31));
const lift = render({ json: ENGINE_AUDIO_CONFIG.presetJson }, t => t < 2
  ? { rpm: 4200, throttle: 1, load: 1, gear: 3, clutch: 1, speedMs: 24 }
  : { rpm: Math.max(900, 4200 - (t - 2) * 1400), throttle: 0, load: 0.04, gear: 3, clutch: 1, speedMs: 22 }, 5);
check('lift-off crackle pops fire', () => assert.ok(lift.pops.count >= 3, lift.pops.count));
console.log(`\n${passed} checks passed`);
