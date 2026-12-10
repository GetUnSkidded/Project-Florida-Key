/* Rev30 soak: audio graph must not grow over time.
   User: "game gets laggy overtime especially when i brake or
   reverse, might be the car system that stacks onto eachother
   or the car engine sound system that stacks on top."
   Fake AudioContext counts nodes REACHABLE from destination
   (the live render graph). Simulates 60 brake-to-stop episodes,
   60 suspension creaks, 60 crash one-shots, 60 scrape-loop
   on/off cycles, then ends every source: reachable count must
   return to the idle baseline for every context.
   Run: node tests/audioNodeLeak.test.mjs */
import assert from 'node:assert';

let passed = 0;
const ok = (c, m) => { assert(c, m); passed++; console.log('ok -', m); };

/* ---- fake WebAudio ---- */
const contexts = [];
let paramCalls = 0;
class FakeParam {
  constructor(v = 0) { this.value = v; }
  setTargetAtTime(v) { this.value = v; paramCalls++; }
  setValueAtTime(v) { this.value = v; }
  cancelScheduledValues() {}
}
class FakeNode {
  constructor(kind) {
    this.kind = kind; this.inputs = new Set(); this.outputs = new Set();
    this.gain = new FakeParam(1); this.pan = new FakeParam(0);
    this.threshold = new FakeParam(0); this.ratio = new FakeParam(1);
    this.playbackRate = new FakeParam(1);
    this.buffer = null; this.loop = false; this.onended = null;
    this.started = false; this.ended = false;
  }
  connect(d) { this.outputs.add(d); d.inputs.add(this); return d; }
  disconnect() {
    for (const d of this.outputs) d.inputs.delete(this);
    this.outputs.clear();
  }
  start() { this.started = true; }
  stop() { this.end(); }
  end() {
    if (this.ended) return; this.ended = true;
    if (this.onended) this.onended();
  }
}
class FakeAudioContext {
  constructor() {
    this.state = 'running'; this.currentTime = 0;
    this.destination = new FakeNode('destination');
    this.sources = [];
    contexts.push(this);
  }
  createGain() { return new FakeNode('gain'); }
  createDynamicsCompressor() { return new FakeNode('comp'); }
  createStereoPanner() { return new FakeNode('pan'); }
  createBufferSource() {
    const s = new FakeNode('source'); this.sources.push(s); return s;
  }
  decodeAudioData() { return Promise.resolve({ duration: 2 }); }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}
function reachable(ctx) {
  const seen = new Set(); const stack = [ctx.destination];
  while (stack.length) {
    const n = stack.pop();
    if (seen.has(n)) continue; seen.add(n);
    for (const i of n.inputs) stack.push(i);
  }
  return seen.size;
}

/* ---- fake browser globals + captured timers ---- */
const listeners = new Map();
const timers = [];
globalThis.window = {
  AudioContext: FakeAudioContext,
  addEventListener(t, fn) {
    if (!listeners.has(t)) listeners.set(t, new Set());
    listeners.get(t).add(fn);
  },
  removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
};
globalThis.document = { hidden: false, addEventListener() {} };
globalThis.fetch = () => Promise.resolve({
  ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
});
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn) => { timers.push(fn); return timers.length; };
function flushTimers() { while (timers.length) timers.shift()(); }
async function flushPromises() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}
function endAllSources() {
  for (const ctx of contexts)
    for (const s of ctx.sources) if (s.started) s.end();
}

const brake = await import('../js/systems/brakeAudio.js');
const susp = await import('../js/systems/suspensionAudio.js');
const crash = await import('../js/systems/crashAudio.js');
const ambient = await import('../js/systems/ambientAudio.js');

brake.initBrakeAudio();
susp.initSuspensionAudio();
crash.initCrashAudio();
ambient.initAmbientAudio();
for (const fn of [...(listeners.get('pointerdown') || [])]) fn();
await flushPromises(); flushTimers(); await flushPromises();

ok(contexts.length === 4, 'four audio contexts built (' + contexts.length + ')');
const baseline = contexts.map(reachable);
console.log('baseline reachable per ctx:', baseline.join(','));

/* ---- 60 brake-to-stop episodes (brake, stop, release, cooldown) ---- */
for (let ep = 0; ep < 60; ep++) {
  for (let f = 0; f < 90; f++) {
    const speed = Math.max(0, 4.5 - f / 20);
    brake.updateBrakeAudio(1 / 60,
      { brake: 1, speed, throttle: 0, grounded: true });
  }
  for (let f = 0; f < 70; f++)
    brake.updateBrakeAudio(1 / 60,
      { brake: 0, speed: 0, throttle: 0, grounded: true });
  flushTimers(); endAllSources();
}

/* ---- automation churn: steady squeal must not schedule per frame ---- */
{
  // settle into an active constant-gain episode first
  for (let f = 0; f < 120; f++)
    brake.updateBrakeAudio(1 / 60,
      { brake: 1, speed: 2.9, throttle: 0, grounded: true });
  paramCalls = 0;
  for (let f = 0; f < 600; f++)
    brake.updateBrakeAudio(1 / 60,
      { brake: 1, speed: 2.9, throttle: 0, grounded: true });
  ok(paramCalls <= 8,
    'steady brake squeal schedules ~no automation (' + paramCalls +
    ' setTargetAtTime in 600 frames)');
  for (let f = 0; f < 70; f++)
    brake.updateBrakeAudio(1 / 60,
      { brake: 0, speed: 0, throttle: 0, grounded: true });
  flushTimers(); endAllSources();
  paramCalls = 0;
  for (let f = 0; f < 600; f++) ambient.updateAmbientAudio(1 / 60, null);
  ok(paramCalls <= 8,
    'ambient ocean schedules ~no automation at constant level (' +
    paramCalls + ' in 600 frames)');
}

/* ---- 60 suspension creaks (landing events) ---- */
susp.updateSuspensionAudio(0.1, { speed: 10, landingSeq: 0, landingFall: 0 });
for (let i = 1; i <= 60; i++) {
  for (let f = 0; f < 4; f++)
    susp.updateSuspensionAudio(0.1, { speed: 10, landingSeq: i - 1, landingFall: 0 });
  susp.updateSuspensionAudio(0.1, { speed: 10, landingSeq: i, landingFall: 3 });
  endAllSources();
}

/* ---- 60 crash one-shots + 60 scrape loop cycles ---- */
for (let i = 0; i < 60; i++) {
  crash.playCrashEvent({ kind: 'thump', gain: 0.5 });
  crash.setScrapeLoop(0.5);
  crash.setScrapeLoop(0);
  flushTimers(); endAllSources();
}

const after = contexts.map(reachable);
console.log('after soak reachable per ctx:  ', after.join(','));
contexts.forEach((ctx, i) => {
  ok(after[i] === baseline[i],
    'ctx ' + i + ' graph back to baseline (' + baseline[i] +
    ' -> ' + after[i] + ', sources created ' + ctx.sources.length + ')');
});

globalThis.setTimeout = realSetTimeout;
console.log('\n' + passed + ' checks passed');
