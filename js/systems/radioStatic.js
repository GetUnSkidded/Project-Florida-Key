// radioStatic.js — looping radio-tuning static + tuning sequence.
//
// Asset: assets/audio/radio-static.mp3 — user's RadioTune, seamless
// 3.07 s loop, decoded RMS -11.2 dBFS peak -1.4 (staging 62).
//
// Rev27 DECISIVE PATH CHANGE (4th inaudible report): the tune was the
// ONLY sample played via a pre-gesture HTMLAudioElement; every SFX
// the user CAN hear (ambient/creaks/crash/brake) is WebAudio
// fetch+decodeAudioData+BufferSource, unlocked on first gesture.
// Simulation (staging 74) proved sequence/levels/element calls all
// correct, so the element path itself is the suspect in the served
// iframe (pre-gesture element, preload competing with the 156 MB
// load, wheel-not-activation). The tune now plays the same way as
// the working SFX: own AudioContext created/resumed on first
// key/pointer/touch, buffer decoded once, looped BufferSource at
// gain through a compressor. Rev28: gain 1.6 -> 0.65 with a smooth
// 900 ms fade-out overlapping the station fade-in. Rev29: still
// "way too loud" — quartered to 0.1625 (-12.0 dB, RMS ~-27.0),
// element fallback matched; level only, sequence unchanged. The
// element remains only as fallback until the buffer is ready or if
// WebAudio/fetch/decode fails; a pending tune switches to WebAudio
// the moment the buffer lands. One console line per tune start
// names the path, so any recurrence is decisive in one screenshot.
//
// Behaviour (Rev21, user-directed): static LOOPS while the stream
// connects, station held at zero even on instant connect, minimum
// half the static (capped 1.2 s) before the station fades in.
// Ownership: radioWiring creates player+sequence, feeds carRadio
// announcements; main forwards the single N-mute via setMuted().

export const RADIO_STATIC_URL = 'assets/audio/radio-static.mp3';
export const RADIO_STATIC_VOLUME = 0.1625; // element fallback, matched to WebAudio
export const RADIO_TUNE_GAIN = 0.1625;  // 0.65/4; -11.2 asset -> ~-27.0 dBFS RMS
export const RADIO_STATIC_DUCK_MS = 480;   // legacy, compat only
export const RADIO_STATIC_DUCK_FACTOR = 0.3;
export const TUNING_MIN_CAP_MS = 1200;
export const TUNING_MIN_FALLBACK_MS = 1200;
export const TUNING_CROSSFADE_MS = 900; // tune fades out as station fades in
export const TUNING_STATION_DELAY_MS = 150; // overlap, not tune-then-station
export const TUNING_MAX_MS = 8000; // safety: static never loops forever

export function tuningMinMs(durationSec) {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return TUNING_MIN_FALLBACK_MS;
  return Math.min((durationSec * 1000) / 2, TUNING_MIN_CAP_MS);
}

export function createRadioStatic({
  url = RADIO_STATIC_URL,
  volume = RADIO_STATIC_VOLUME,
  gain = RADIO_TUNE_GAIN,
  AudioCtor = typeof Audio !== 'undefined' ? Audio : null,
  AudioContextCtor = typeof window !== 'undefined'
    ? (window.AudioContext || window.webkitAudioContext || null) : null,
  fetchImpl = typeof fetch !== 'undefined' ? (...a) => fetch(...a) : null,
  onMutedChange = () => {},
} = {}) {
  let audio = null, muted = false, elPlaying = false, fadeTimer = null, playPending = false;
  let ctx = null, buffer = null, bufferPromise = null, source = null, gainNode = null, fadingSource = null;
  let wantPlaying = false; // a tune is in progress (pending switch target)
  const debug = { starts: 0, plays: 0, rejections: 0, lastError: null,
    path: 'none', unlocks: 0, bufferReady: false, ctxState: 'none' };
  const log = (msg) => { try { console.info(`[tune] ${msg}`); } catch { /* noop */ } };

  function ensureElement() {
    if (!audio && AudioCtor) {
      audio = new AudioCtor(url);
      audio.preload = 'auto';
      audio.loop = true;
      audio.volume = volume;
      audio.addEventListener?.('playing', () => { elPlaying = true; playPending = false; });
      audio.addEventListener?.('pause', () => { elPlaying = false; playPending = false; });
      audio.addEventListener?.('error', () => { elPlaying = false; playPending = false; debug.lastError = 'media-error'; });
      try { audio.load?.(); } catch { /* best-effort */ }
    }
    return audio;
  }
  ensureElement();

  // WebAudio unlock: create/resume ctx + decode buffer once. Called
  // from radioWiring on first key/pointer/touch and from start().
  function unlock() {
    if (!AudioContextCtor || !fetchImpl) return Promise.resolve(false);
    if (!ctx) {
      try {
        ctx = new AudioContextCtor();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -3; comp.ratio.value = 12;
        comp.attack.value = 0.002; comp.release.value = 0.15; comp.knee.value = 0;
        gainNode = ctx.createGain(); gainNode.gain.value = gain;
        gainNode.connect(comp); comp.connect(ctx.destination);
      } catch (err) { debug.lastError = err?.name || 'ctx-failed'; ctx = null; return Promise.resolve(false); }
    }
    debug.unlocks += 1;
    if (ctx.state === 'suspended') ctx.resume?.()?.catch?.(() => {});
    debug.ctxState = ctx.state;
    if (buffer) return Promise.resolve(true);
    if (!bufferPromise) {
      bufferPromise = fetchImpl(url)
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
        .then((buf) => ctx.decodeAudioData(buf))
        .then((decoded) => {
          buffer = decoded; debug.bufferReady = true;
          log(`buffer decoded ${decoded.duration.toFixed(2)}s ctx=${ctx.state}`);
          if (wantPlaying && !muted && !source) startWebAudio(); // pending tune switches over
          return true;
        })
        .catch((err) => {
          bufferPromise = null; debug.lastError = err?.name || 'decode-failed';
          log(`buffer failed (${debug.lastError}); element fallback stays`);
          return false;
        });
    }
    return bufferPromise;
  }

  function startWebAudio() {
    if (!ctx || !buffer || source) return !!source;
    if (ctx.state === 'suspended') ctx.resume?.()?.catch?.(() => {});
    debug.ctxState = ctx.state;
    haltElement(); // never double with the fallback
    if (fadingSource) { // retarget during fade-out cancels the fade
      try { fadingSource.stop(); } catch { /* noop */ }
      try { fadingSource.disconnect(); } catch { /* noop */ }
      fadingSource = null;
    }
    gainNode.gain.cancelScheduledValues?.(ctx.currentTime);
    gainNode.gain.value = gain;
    source = ctx.createBufferSource();
    source.buffer = buffer; source.loop = true;
    source.connect(gainNode);
    source.start();
    debug.path = 'webaudio'; debug.plays += 1;
    log(`start path=webaudio ctx=${ctx.state} gain=${gain} stationHeld=0`);
    return true;
  }
  function haltElement() {
    if (audio) { try { audio.pause(); } catch { /* noop */ } audio.volume = volume; }
    elPlaying = false; playPending = false;
  }
  function clearFade() { if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; } }
  function halt() {
    clearFade(); wantPlaying = false;
    if (fadingSource) { try { fadingSource.stop(); } catch { /* noop */ } try { fadingSource.disconnect(); } catch { /* noop */ } fadingSource = null; }
    if (source) { try { source.stop(); } catch { /* noop */ } try { source.disconnect(); } catch { /* noop */ } source = null; }
    haltElement();
  }

  const api = {
    unlock,
    /** Start (or keep) looping. Already looping = continuous bed. */
    start() {
      if (muted) { log('start ignored: muted (N)'); return false; }
      debug.starts += 1; wantPlaying = true;
      clearFade();
      if (source) { log('start: webaudio bed continuous'); return true; }
      if (buffer && ctx) return startWebAudio();
      unlock(); // decode in background; pending tune switches over
      const a = ensureElement();
      if (!a) { log('start: no element, waiting for webaudio buffer'); return false; }
      a.volume = volume;
      if (a.paused === false || playPending) { debug.path = 'element'; return true; }
      try {
        a.currentTime = 0; playPending = true;
        const p = a.play(); debug.plays += 1; debug.path = 'element';
        log(`start path=element (buffer ${buffer ? 'ready' : 'pending'}) volume=${volume}`);
        if (p?.catch) p.catch((err) => {
          elPlaying = false; playPending = false; debug.rejections += 1;
          debug.lastError = err?.name || 'play-rejected';
          log(`element play() rejected: ${debug.lastError}; webaudio unlock pending`);
        });
        elPlaying = true;
        return true;
      } catch (err) {
        elPlaying = false; playPending = false; debug.rejections += 1;
        debug.lastError = err?.name || 'play-threw';
        return false;
      }
    },
    play() { return api.start(); },
    /** Stop, optionally fading out over fadeMs (crossfade into station). */
    stop(fadeMs = 0) {
      wantPlaying = false;
      if (!(fadeMs > 0) || (!source && !elPlaying)) { halt(); return; }
      clearFade();
      if (source && ctx) {
        const src = source; source = null; fadingSource = src;
        const t = ctx.currentTime, from = gainNode.gain.value;
        gainNode.gain.cancelScheduledValues?.(t);
        if (gainNode.gain.setValueCurveAtTime) {
          // Smoothstep envelope: gentle start/end, no hard cut.
          const curve = new Float32Array(33);
          for (let i = 0; i < 33; i++) { const k = i / 32; curve[i] = from * (1 - k * k * (3 - 2 * k)); }
          gainNode.gain.setValueCurveAtTime(curve, t, fadeMs / 1000);
        } else {
          gainNode.gain.setValueAtTime?.(from, t);
          gainNode.gain.linearRampToValueAtTime?.(0, t + fadeMs / 1000);
        }
        try { src.stop(t + fadeMs / 1000 + 0.05); } catch { /* noop */ }
        fadeTimer = setTimeout(() => {
          /* Rev30: faded source leaves the graph (was left wired
             into the shared gain node after every station change) */
          try { src.disconnect(); } catch { /* noop */ }
          if (fadingSource === src) fadingSource = null;
          if (!source) gainNode.gain.value = gain;
        }, fadeMs + 80);
        haltElement();
        return;
      }
      const a = audio, from = a.volume, t0 = Date.now();
      fadeTimer = setInterval(() => {
        const k = Math.min(1, (Date.now() - t0) / fadeMs);
        a.volume = from * (1 - k * k * (3 - 2 * k));
        if (k >= 1) halt();
      }, 16);
    },
    setMuted(next) {
      const was = muted;
      muted = !!next;
      if (muted) halt();
      if (muted !== was) onMutedChange(muted);
    },
    get muted() { return muted; },
    get debug() { return { ...debug, ctxState: ctx ? ctx.state : 'none' }; },
    get playing() { return !!source || elPlaying; },
    get durationSec() {
      const d = buffer?.duration ?? audio?.duration;
      return Number.isFinite(d) && d > 0 ? d : null;
    },
  };
  return api;
}

// Tuning sequence state machine (unchanged Rev21/23/26 behaviour).
export function createTuningSequence({
  radioStatic, radio,
  onActiveChange = () => {},
  crossfadeMs = TUNING_CROSSFADE_MS,
  stationDelayMs = TUNING_STATION_DELAY_MS,
  maxMs = TUNING_MAX_MS,
  now = () => Date.now(),
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
} = {}) {
  let target = null, startedAt = 0, minMs = 0, connected = false, active = false;
  let minTimer = null, maxTimer = null;
  function setActive(next) {
    if (active === next) return;
    active = next;
    try { onActiveChange(active); } catch { /* sidechain must not break tuning */ }
  }
  function clearTimers() {
    if (minTimer) { clearTimeoutImpl(minTimer); minTimer = null; }
    if (maxTimer) { clearTimeoutImpl(maxTimer); maxTimer = null; }
  }
  function finish() {
    setActive(false); clearTimers();
    target = null; connected = false;
    radioStatic.stop(crossfadeMs);
    radio.fadeTuneDuck(1, crossfadeMs, { delayMs: stationDelayMs, smooth: true });
  }
  function maybeFinish() {
    if (target === null || !connected) return;
    const wait = startedAt + minMs - now();
    if (wait <= 0) { finish(); return; }
    if (!minTimer) minTimer = setTimeoutImpl(() => { minTimer = null; maybeFinish(); }, wait);
  }
  const api = {
    tune(index, { dramatic = true } = {}) {
      clearTimers();
      target = index; connected = false; startedAt = now();
      minMs = dramatic ? tuningMinMs(radioStatic.durationSec) : 0;
      radio.setTuneDuck(0);
      setActive(true);
      radioStatic.start();
      maxTimer = setTimeoutImpl(() => { maxTimer = null; api.cancel(); }, maxMs);
    },
    connected(index) {
      if (target === null || index !== target) return;
      connected = true; maybeFinish();
    },
    cancel() {
      if (target === null) return;
      setActive(false); clearTimers();
      target = null; connected = false;
      radioStatic.stop(0);
      radio.setTuneDuck(1);
    },
    get tuning() { return target !== null; },
    get targetIndex() { return target; },
  };
  return api;
}
