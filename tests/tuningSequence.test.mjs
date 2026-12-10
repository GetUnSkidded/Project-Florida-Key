// Tuning sequence (staging 53): static loops until the station connects,
// station held silent, dramatic minimum = half the tuning sound.
// Run: node tests/tuningSequence.test.mjs
import assert from 'node:assert';
import { createRadioStatic, createTuningSequence, tuningMinMs,
  TUNING_MIN_CAP_MS, TUNING_MIN_FALLBACK_MS } from '../js/systems/radioStatic.js';
import { createCarRadio } from '../js/systems/carRadio.js';

let passed = 0;
const ok = (name, cond) => { assert(cond, name); passed++; console.log('ok -', name); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// --- dramatic minimum maths ---
ok('min = half the tuning sound', tuningMinMs(0.48) === 240 && tuningMinMs(1.6) === 800);
ok('min capped for long loop assets', tuningMinMs(30) === TUNING_MIN_CAP_MS);
ok('min fallback when duration unknown', tuningMinMs(null) === TUNING_MIN_FALLBACK_MS &&
  tuningMinMs(0) === TUNING_MIN_FALLBACK_MS && tuningMinMs(NaN) === TUNING_MIN_FALLBACK_MS);

// --- sequence unit tests with a fake clock ---
function fakeClock() {
  let t = 0, seq = 0; const timers = new Map();
  return {
    now: () => t,
    setTimeoutImpl: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: t + ms }); return id; },
    clearTimeoutImpl: (id) => timers.delete(id),
    advance(ms) {
      const end = t + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, x]) => x.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]); t = due[1].at; due[1].fn();
      }
      t = end;
    },
  };
}
function rig(durationSec = 0.48) {
  const clock = fakeClock(); const calls = [];
  const radioStatic = { durationSec,
    start: () => calls.push('static.start'),
    stop: (ms) => calls.push(`static.stop(${ms})`) };
  const radio = { setTuneDuck: (f) => calls.push(`hold(${f})`),
    fadeTuneDuck: (f, ms, o) => calls.push(`fade(${f},${ms},${o?.delayMs},${o?.smooth})`) };
  const tuning = createTuningSequence({ radioStatic, radio, ...clock });
  return { clock, calls, tuning };
}
{ // instant connect: held for half the sound, then crossfade
  const { clock, calls, tuning } = rig();
  tuning.tune(3);
  ok('tune holds station at 0 + starts static', calls.join() === 'hold(0),static.start');
  tuning.connected(3); // connects instantly
  clock.advance(239);
  ok('instant connect still held before half the sound', tuning.tuning &&
    !calls.some((c) => c.startsWith('fade')));
  clock.advance(1);
  ok('crossfade at exactly half the sound (240ms, Rev23 shaped)', !tuning.tuning &&
    calls.includes('static.stop(900)') && calls.includes('fade(1,900,150,true)'));
}
{ // slow connect: loops past the minimum until actually playing
  const { clock, calls, tuning } = rig();
  tuning.tune(1);
  clock.advance(3000);
  ok('slow connect: still tuning/looping at 3s', tuning.tuning &&
    !calls.some((c) => c.startsWith('static.stop')));
  tuning.connected(1);
  ok('finish as soon as slow stream plays', !tuning.tuning &&
    calls.includes('fade(1,900,150,true)'));
}
{ // rapid scroll: retarget, minimum restarts, final station wins
  const { clock, calls, tuning } = rig();
  tuning.tune(1); clock.advance(100);
  tuning.tune(2);                       // scroll again mid-tune
  tuning.connected(1);                  // stale station connects: ignored
  clock.advance(140);                   // 240 from first, 140 from second
  tuning.connected(2);
  ok('rapid scroll: stale connect ignored, min restarted', tuning.tuning &&
    tuning.targetIndex === 2);
  clock.advance(100);                   // 240 from second tune
  ok('rapid scroll: final station fades in', !tuning.tuning);
  ok('hold never released mid-scroll', !calls.includes('hold(1)') &&
    !calls.some((c) => c.startsWith('fade')) === false);
}
{ // auto-skip retune: loop until connected, NO dramatic minimum
  const { clock, tuning } = rig();
  tuning.tune(4, { dramatic: false });
  tuning.connected(4);
  ok('auto-skip instant connect finishes immediately', !tuning.tuning);
  tuning.tune(5, { dramatic: false });
  clock.advance(2000);
  ok('auto-skip slow connect still loops', tuning.tuning);
  tuning.connected(5);
  ok('auto-skip finishes on connect', !tuning.tuning);
}
{ // cancel (Radio Off / mute / needs-gesture): immediate stop + release
  const { calls, tuning } = rig();
  tuning.tune(0); tuning.cancel();
  ok('cancel stops static now + releases hold', !tuning.tuning &&
    calls.includes('static.stop(0)') && calls.includes('hold(1)'));
  tuning.cancel(); // idempotent
  ok('cancel idempotent when idle', calls.filter((c) => c === 'hold(1)').length === 1);
}
{ // safety cap: never loops forever even if events are lost
  const { clock, calls, tuning } = rig();
  tuning.tune(0);
  clock.advance(7999);
  ok('still tuning just before cap', tuning.tuning);
  clock.advance(1);
  ok('cap cancels at 8s (watchdog normally acts first)', !tuning.tuning &&
    calls.includes('static.stop(0)') && calls.includes('hold(1)'));
}
{ // long asset: minimum capped at 1.2s
  const { clock, tuning } = rig(10);
  tuning.tune(0); tuning.connected(0);
  clock.advance(1199);
  ok('long asset held to cap', tuning.tuning);
  clock.advance(1);
  ok('long asset released at 1.2s cap', !tuning.tuning);
}

// --- integration: real carRadio + real static player, fake elements ---
class FakeStream {
  constructor() { this.volume = 1; this.src = ''; this.listeners = {}; this.mode = 'instant'; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev) { (this.listeners[ev] || []).forEach((fn) => fn()); }
  play() {
    if (this.mode === 'instant') { this.emit('playing'); return Promise.resolve(); }
    return new Promise((res) => { this.resolvePlay = () => { this.emit('playing'); res(); }; });
  }
  pause() {}
  removeAttribute() {}
}
class FakeStatic {
  constructor() { this.currentTime = 9; this.duration = 0.4; this.plays = 0; this.pauses = 0; }
  play() { this.plays++; return Promise.resolve(); }
  pause() { this.pauses++; }
  load() {}
}
// Mirrors radioWiring's callback routing exactly.
function wired({ bufferingTimeoutMs = 7000 } = {}) {
  const stream = new FakeStream();
  let tuning;
  const statics = [];
  const radioStatic = createRadioStatic({
    AudioCtor: class extends FakeStatic { constructor() { super(); statics.push(this); } },
    onMutedChange: (m) => { if (m) tuning?.cancel(); },
  });
  const radio = createCarRadio({ audioFactory: () => stream, countClicks: false,
    volume: 0.5, bufferingTimeoutMs,
    onStationChange: (s, index, state, meta) => {
      if (index < 0) tuning.cancel();
      else tuning.tune(index, { dramatic: !meta || meta.origin !== 'auto' });
    },
    onStateChange: (info) => {
      if (info.state === 'playing') tuning.connected(info.index);
      if (info.state === 'off' || info.state === 'needs-gesture') tuning.cancel();
    } });
  tuning = createTuningSequence({ radioStatic, radio });
  return { stream, radio, radioStatic, tuning, el: statics[0] };
}
{ // instant connect: station silent for half the sound (200ms), then fades
  const { stream, radio, radioStatic, el } = wired();
  radio.select(0);
  await wait(30);
  ok('instant: stream playing but held silent', radio.getState().state === 'playing' &&
    stream.volume === 0 && radioStatic.playing && el.loop === true);
  ok('instant: static at Rev29 quarter volume 0.1625', el.volume === 0.1625);
  await wait(150); // 180ms total < 200ms minimum
  ok('instant: still held + static looping before minimum', stream.volume === 0 &&
    radioStatic.playing);
  await wait(1500); // 900ms crossfade + delay // minimum + delayed shaped crossfade done
  ok('instant: station faded in, static stopped', Math.abs(stream.volume - 0.5) < 1e-9 &&
    !radioStatic.playing);
  radio.destroy();
}
{ // slow connect: static loops past minimum until playing
  const { stream, radio, radioStatic } = wired();
  stream.mode = 'slow';
  radio.select(1);
  await wait(350); // past 200ms minimum, still buffering
  ok('slow: static still looping, station held', radioStatic.playing &&
    stream.volume === 0 && radio.getState().state === 'buffering');
  stream.resolvePlay();
  await wait(1500); // 900ms crossfade + delay
  ok('slow: crossfade in after connect', Math.abs(stream.volume - 0.5) < 1e-9 &&
    !radioStatic.playing);
  radio.destroy();
}
{ // Radio Off mid-tune: static stops immediately
  const { stream, radio, radioStatic, el } = wired();
  stream.mode = 'slow';
  radio.select(2); await wait(30);
  const pauses = el.pauses;
  radio.toggle(); // off
  ok('off: static stopped immediately, hold released',
    !radioStatic.playing && el.pauses > pauses && radio.getState().tuneDuck === 1);
  radio.destroy();
}
{ // watchdog: dead stream auto-skips, static bed continuous, no minimum
  const { stream, radio, radioStatic, el } = wired({ bufferingTimeoutMs: 60 });
  stream.mode = 'slow'; // station 0 never connects
  radio.select(0);
  await wait(30);
  stream.mode = 'instant'; // auto-skip target connects instantly
  await wait(1600); // watchdog 60ms -> skip -> instant -> shaped crossfade
  ok('watchdog auto-skip lands next station + fades in',
    radio.getState().index === 1 && Math.abs(stream.volume - 0.5) < 1e-9);
  ok('static element started once (continuous bed, never stacked)',
    el.plays === 1 && !radioStatic.playing);
  radio.destroy();
}
{ // N mute mid-tune: static killed, hold released cleanly
  const { stream, radio, radioStatic } = wired();
  stream.mode = 'slow';
  radio.select(3); await wait(30);
  radio.setMuted(true); radioStatic.setMuted(true); // main.js toggleSound order
  ok('mute: static stopped, hold released', !radioStatic.playing &&
    radio.getState().tuneDuck === 1 && stream.volume === 0);
  radio.setMuted(false); radioStatic.setMuted(false);
  ok('unmute: no silent hold, static stays off', radio.getState().tuneDuck === 1 &&
    !radioStatic.playing);
  radio.destroy();
}
{ // rapid scroll real path: minimum restarts on final station
  const { stream, radio } = wired();
  stream.mode = 'slow';
  radio.select(0);
  await wait(120);
  stream.mode = 'instant';
  radio.select(1); // connects instantly, but minimum runs from THIS tune
  await wait(120); // 240ms from first tune, 120ms from second
  ok('rapid: final station still held (min restarted)', stream.volume === 0);
  await wait(1500); // 900ms crossfade + delay
  ok('rapid: final station faded in', radio.getState().index === 1 &&
    Math.abs(stream.volume - 0.5) < 1e-9);
  radio.destroy();
}

console.log(`\n${passed} checks passed`);
