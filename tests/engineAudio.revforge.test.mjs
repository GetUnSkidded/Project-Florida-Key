/* Tests for the revforge-fix loader chain. Run: node tests/engineAudio.test.mjs
   Fakes AudioContext/fetch/RevForge; no wasm needed. */
import assert from 'node:assert';

/* ---- browser stubs (must exist before init, not before import) ---- */
const listeners = {};
globalThis.window = {
  AudioWorkletNode: class {},
  addEventListener: (t, f) => { (listeners[t] ||= []).push(f); },
  removeEventListener: (t, f) => { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
};
globalThis.document = {
  baseURI: 'https://muse.ai/spaces/florida-key-game/',
  hidden: false,
  addEventListener: () => {},
};
function gesture(){ [...(listeners.pointerdown || [])].forEach(f => f()); }
const flush = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };

class FakeGain { constructor(){ this.gain = { value: 0, setTargetAtTime(v){ this.value = v; } }; } connect(){} }
class FakeCtx {
  constructor(){ this.sampleRate = 48000; this.currentTime = 0; this.state = 'running';
    this.destination = {}; this.audioWorklet = { addModule: async () => {} }; }
  createGain(){ return new FakeGain(); }
  createDynamicsCompressor(){ return { threshold: {}, ratio: {}, attack: {}, release: {}, knee: {}, connect(){} }; }
  createWaveShaper(){ return { curve: null, oversample: 'none', connect(){} }; }
  createScriptProcessor(frames){ this.script = { frames, connect(){}, disconnect(){} }; return this.script; }
  resume(){} suspend(){}
}
const wasmBytes = () => new Uint8Array([0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0]).buffer;
const okFetch = async (url) => String(url).endsWith('.wasm')
  ? { ok: true, status: 200, arrayBuffer: async () => wasmBytes() }
  : { ok: true, status: 200, text: async () => 'registerProcessor("revforge", class extends AudioWorkletProcessor {});' };

const ea = await import('../js/systems/engineAudio.js');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

/* 1. drive model unchanged: crank -> idle, gears rise with speed */
{
  const m = ea.createEngineDriveModel();
  let s; for (let i = 0; i < 120; i++) s = m.update(1/60, { speedMs: 0, throttle: 0 });
  check('idle after crank', () => assert.ok(Math.abs(s.rpm - 750) < 60 && s.gear === 1));
  for (let i = 0; i < 240; i++) s = m.update(1/60, { speedMs: 30, throttle: 1 });
  check('high speed = high gear/rpm', () => assert.ok(s.gear >= 4 && s.rpm > 3500));
}

/* 2. worklet via blob URL succeeds (the shipped path) */
{
  ea._resetEngineAudioForTests();
  const seen = {};
  ea.initEngineAudio({ impl: {
    AudioContext: FakeCtx, fetch: okFetch,
    createRevforgeNode: async (ctx, opts) => {
      Object.assign(seen, opts);
      return { connect(){}, disconnect(){}, setListener(){}, setVolume(){},
               setInput(i){ seen.input = i; } };
    },
    loadRevforge: async () => { throw new Error('must not be called'); },
  }});
  gesture(); await flush();
  check('status worklet via blob', () => {
    assert.equal(ea.getEngineStatus().state, 'worklet');
    assert.match(ea.getEngineStatus().detail, /blob/);
    assert.ok(ea.isEngineReady());
  });
  check('createRevforgeNode got blob worklet + wasm bytes + sound mode', () => {
    assert.match(String(seen.worklet), /^blob:/);
    assert.equal(seen.mode, 'sound');
    assert.equal(seen.preset, 'v8_cross_plane');
    assert.equal(seen.json.exhaust, 'straight');
    assert.equal(seen.json.pops, 'strong');
    assert.deepEqual([...new Uint8Array(seen.wasm, 0, 4)], [0, 0x61, 0x73, 0x6d]);
  });
  ea.updateEngineAudio(1/60, { speedMs: 10, throttle: 0.8 });
  check('setInput flows to worklet node', () => assert.ok(seen.input && seen.input.rpm > 0));
  check('mute toggles', () => { assert.equal(ea.setEngineMuted(true), true); assert.ok(ea.isEngineMuted()); });
}

/* 3. addModule refused (blob + url) -> main-thread RevForge render */
{
  ea._resetEngineAudioForTests();
  const attempts = [];
  let soundInput = null;
  ea.initEngineAudio({ impl: {
    AudioContext: FakeCtx, fetch: okFetch,
    createRevforgeNode: async (ctx, opts) => {
      attempts.push(String(opts.worklet).startsWith('blob:') ? 'blob' : 'url');
      throw new Error('addModule refused');
    },
    loadRevforge: async (bytes) => {
      assert.deepEqual([...new Uint8Array(bytes, 0, 4)], [0, 0x61, 0x73, 0x6d]);
      return { createSound: (o) => {
        assert.equal(o.json.exhaust, 'straight');
        assert.equal(o.json.cylinders, 8);
        return { setListener(){}, setVolume(){},
                 setInput(i){ soundInput = i; },
                 render(n){ return [new Float32Array(n).fill(0.25), new Float32Array(n).fill(-0.25)]; } };
      }};
    },
  }});
  gesture(); await flush();
  check('blob then url attempted, fell back to mainthread', () => {
    assert.deepEqual(attempts, ['blob', 'url']);
    assert.equal(ea.getEngineStatus().state, 'mainthread');
    assert.ok(ea.isEngineReady());
  });
  ea.updateEngineAudio(1/60, { speedMs: 5, throttle: 0.5 });
  check('setInput flows to main-thread sound', () => assert.ok(soundInput && soundInput.rpm > 0));
}

/* 4. worklet timeout -> fallback; late node disconnected */
{
  ea._resetEngineAudioForTests();
  let lateResolve, disconnected = false;
  ea.initEngineAudio({
    config: { workletTimeoutMs: 10, workletAttempts: ['blob'] },
    impl: {
      AudioContext: FakeCtx, fetch: okFetch,
      createRevforgeNode: () => new Promise(r => { lateResolve = r; }),
      loadRevforge: async () => ({ createSound: () => ({
        setListener(){}, setVolume(){}, setInput(){},
        render(n){ return [new Float32Array(n), new Float32Array(n)]; } }) }),
    }});
  gesture();
  await new Promise(r => setTimeout(r, 60)); await flush();
  check('timeout falls back to mainthread', () =>
    assert.equal(ea.getEngineStatus().state, 'mainthread'));
  lateResolve({ connect(){}, disconnect(){ disconnected = true; }, setInput(){} });
  await flush();
  check('late worklet node disconnected (no double audio)', () => assert.ok(disconnected));
}

/* 5. wasm fetch fails -> failed status, no throw, retry re-armed */
{
  ea._resetEngineAudioForTests();
  ea.initEngineAudio({
    config: { workletTimeoutMs: 4000, workletAttempts: ['blob', 'url'] },
    impl: { AudioContext: FakeCtx,
            fetch: async () => ({ ok: false, status: 404, text: async () => '' }),
            createRevforgeNode: async () => { throw new Error('unreachable'); },
            loadRevforge: async () => { throw new Error('unreachable'); } }});
  gesture(); await flush();
  check('fetch failure = failed status, silent, not ready', () => {
    assert.equal(ea.getEngineStatus().state, 'failed');
    assert.ok(!ea.isEngineReady());
    assert.ok((listeners.pointerdown || []).length > 0, 'gesture re-armed for retry');
  });
  ea.updateEngineAudio(1/60, { speedMs: 3, throttle: 1 });  /* must not throw */
  check('update after failure is safe', () => assert.ok(ea.getEngineState().rpm > 0));
}

/* 6. bad wasm magic -> failed (host served an error page) */
{
  ea._resetEngineAudioForTests();
  ea.initEngineAudio({ impl: {
    AudioContext: FakeCtx,
    fetch: async (url) => String(url).endsWith('.wasm')
      ? { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('<html>nope</html>').buffer }
      : { ok: true, status: 200, text: async () => '' },
    createRevforgeNode: async () => { throw new Error('unreachable'); },
    loadRevforge: async () => { throw new Error('unreachable'); },
  }});
  gesture(); await flush();
  check('bad magic rejected', () => {
    assert.equal(ea.getEngineStatus().state, 'failed');
    assert.match(ea.getEngineStatus().detail, /magic/);
  });
}

console.log(`\n${passed} checks passed`);
