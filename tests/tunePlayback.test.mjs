// tunePlayback.test.mjs — Rev24 regression: tune inaudible "at all".
// Root-cause class: playing-flag/element desync made start() no-op
// while the element was paused; plus wheel-not-activation rejections
// and a 240ms fallback minimum. These tests would have caught it.
import { createRadioStatic, createTuningSequence, tuningMinMs, TUNING_MIN_FALLBACK_MS }
  from '../js/systems/radioStatic.js';

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('FAIL', m)); };

function mockAudio({ reject = null } = {}) {
  const el = {
    volume: 1, paused: true, duration: 3.07, currentTime: 0, loop: false,
    playCalls: 0, listeners: {},
    load() {},
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
    emit(ev) { (this.listeners[ev] || []).forEach((f) => f()); },
    play() {
      this.playCalls++;
      if (reject) return Promise.reject(Object.assign(new Error(reject), { name: reject }));
      this.paused = false; this.emit('playing');
      return Promise.resolve();
    },
    pause() { this.paused = true; this.emit('pause'); },
  };
  return { el, Ctor: class { constructor() { return el; } } };
}

// 1. Desync: element paused outside our calls, flag stale true ->
//    start() must actually play again (the silent-tune bug).
{
  const { el, Ctor } = mockAudio();
  const rs = createRadioStatic({ AudioCtor: Ctor });
  rs.start(); ok(el.playCalls === 1 && !el.paused, 'first start plays');
  el.paused = true; // external pause, no event (stall/OS)
  rs.start();
  ok(el.playCalls === 2 && !el.paused, 'desync: start replays paused element');
  ok(el.volume > 0, 'volume > 0 on tune');
}

// 2. Pause/error events sync the flag down.
{
  const { el, Ctor } = mockAudio();
  const rs = createRadioStatic({ AudioCtor: Ctor });
  rs.start(); el.pause();
  ok(rs.playing === false, 'pause event clears flag');
  rs.start(); el.emit('error');
  ok(rs.playing === false && rs.debug.lastError === 'media-error', 'error event clears flag');
}

// 3. Rejection (wheel, no activation): flag reset, counted, retry works.
{
  const bad = mockAudio({ reject: 'NotAllowedError' });
  const rs = createRadioStatic({ AudioCtor: bad.Ctor });
  rs.start();
  await new Promise((r) => setTimeout(r, 10));
  ok(rs.playing === false && rs.debug.rejections === 1, 'rejection resets + counted');
  ok(rs.debug.lastError === 'NotAllowedError', 'rejection named in debug');
}

// 4. Sequence: play called, station held 0, static not paused before min.
{
  const { el, Ctor } = mockAudio();
  const rs = createRadioStatic({ AudioCtor: Ctor });
  const ducks = [];
  const radio = { setTuneDuck: (f) => ducks.push(f), fadeTuneDuck: () => ducks.push('fade') };
  let t = 0; const timers = [];
  const seq = createTuningSequence({
    radioStatic: rs, radio, now: () => t,
    setTimeoutImpl: (fn, ms) => { timers.push({ fn, at: t + ms }); return timers.length; },
    clearTimeoutImpl: () => {},
  });
  seq.tune(2, { dramatic: true });
  ok(el.playCalls === 1 && !el.paused && el.volume === 0.1625, 'tune: static playing vol 0.1625 (Rev29 quarter)');
  ok(ducks[0] === 0, 'tune: station held silent');
  seq.connected(2); // instant connect
  t = 600; timers.filter((x) => x.at <= t).forEach((x) => x.fn());
  ok(!el.paused, 'static still playing at 600ms (< 1.2s min)');
  t = 1300; timers.filter((x) => x.at <= t).forEach((x) => x.fn());
  ok(ducks.includes('fade'), 'crossfade after minimum');
}

// 5. Unknown duration no longer shrinks minimum to a blip.
ok(TUNING_MIN_FALLBACK_MS === 1200 && tuningMinMs(NaN) === 1200, 'fallback min 1200ms');
ok(tuningMinMs(3.07) === 1200, 'known duration min capped 1200ms');


// 6. Rev27 WebAudio path: unlock decodes, start loops buffer at gain,
//    element fallback never doubles, pending tune switches over.
function mockCtx() {
  const ctx = { state: 'suspended', currentTime: 0, destination: {},
    sources: [], gains: [],
    resume() { this.state = 'running'; return Promise.resolve(); },
    createDynamicsCompressor() { return { threshold: {}, ratio: {}, attack: {}, release: {}, knee: {}, connect() {} }; },
    createGain() { const g = { gain: { value: 0, curve: null, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, setValueCurveAtTime(c) { this.curve = c; } }, connect() {} }; this.gains.push(g); return g; },
    createBufferSource() { const src = { buffer: null, loop: false, started: 0, stopped: 0,
      connect() {}, start() { this.started++; }, stop() { this.stopped++; }, disconnect() {} };
      this.sources.push(src); return src; },
    decodeAudioData() { return Promise.resolve({ duration: 3.07 }); },
  };
  return ctx;
}
const okFetch = () => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
{
  const ctx = mockCtx(); const { el, Ctor } = mockAudio();
  const rs = createRadioStatic({ AudioCtor: Ctor, AudioContextCtor: class { constructor() { return ctx; } }, fetchImpl: okFetch });
  await rs.unlock();
  ok(rs.debug.bufferReady && ctx.state === 'running', 'unlock: ctx running + buffer decoded');
  rs.start();
  ok(ctx.sources.length === 1 && ctx.sources[0].started === 1 && ctx.sources[0].loop, 'webaudio source looping');
  ok(ctx.gains[0].gain.value === 0.1625, 'tune gain 0.1625 (Rev29: quarter of Rev28 0.65)');
  ok(el.playCalls === 0 && rs.debug.path === 'webaudio' && rs.playing, 'element not used once buffer ready');
  rs.start(); ok(ctx.sources.length === 1, 'retarget: continuous bed, no stack');
  rs.stop(0); ok(ctx.sources[0].stopped === 1 && !rs.playing, 'stop halts source');
  rs.setMuted(true); ok(rs.start() === false && ctx.sources.length === 1, 'muted start refused');
}
{
  // Pending tune: element fallback first, switches to WebAudio on decode.
  const ctx = mockCtx(); const { el, Ctor } = mockAudio();
  let resolveFetch; const slowFetch = () => new Promise((r) => { resolveFetch = () => r({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }); });
  const rs = createRadioStatic({ AudioCtor: Ctor, AudioContextCtor: class { constructor() { return ctx; } }, fetchImpl: slowFetch });
  rs.start();
  ok(el.playCalls === 1 && rs.debug.path === 'element' && el.volume === 0.1625, 'pending: element fallback first at quarter volume');
  resolveFetch();
  await new Promise((r) => setTimeout(r, 10));
  ok(ctx.sources.length === 1 && el.paused && rs.debug.path === 'webaudio', 'pending tune switches to webaudio, element halted');
}
{
  // Decode failure: element fallback stays, error named in debug.
  const ctx = mockCtx(); const { el, Ctor } = mockAudio();
  const rs = createRadioStatic({ AudioCtor: Ctor, AudioContextCtor: class { constructor() { return ctx; } },
    fetchImpl: () => Promise.resolve({ ok: false, status: 404 }) });
  rs.start();
  await new Promise((r) => setTimeout(r, 10));
  ok(el.playCalls === 1 && !el.paused && el.volume === 0.1625 && rs.debug.lastError, 'decode fail: element fallback keeps playing at quarter volume');
}

{
  // Rev28 fade-out: smoothstep curve to 0; retarget cancels fade,
  // fading source stopped (no double bed), new source at full gain.
  const ctx = mockCtx(); const { Ctor } = mockAudio();
  const rs = createRadioStatic({ AudioCtor: Ctor, AudioContextCtor: class { constructor() { return ctx; } }, fetchImpl: okFetch });
  await rs.unlock(); rs.start();
  rs.stop(900);
  const curve = ctx.gains[0].gain.curve;
  ok(curve && Math.abs(curve[0] - 0.1625) < 1e-6 && curve[32] === 0 &&
     Math.abs(curve[16] - 0.08125) < 1e-6, 'fade-out smoothstep 0.1625 -> 0 over crossfade');
  rs.start(); // retarget mid-fade
  ok(ctx.sources[0].stopped >= 1 && ctx.sources.length === 2 &&
     ctx.gains[0].gain.value === 0.1625 && rs.playing,
     'retarget cancels fade: old source stopped, new bed full gain');
  rs.stop(0);
}

console.log(`tunePlayback ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
