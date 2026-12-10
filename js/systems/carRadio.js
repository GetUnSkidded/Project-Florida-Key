// carRadio.js — GTA-style live streaming car radio (radio-browser.info).
//
// Plain HTMLAudioElement on purpose: stream playback needs no CORS, whereas
// routing a stream through WebAudio (createMediaElementSource) would silence
// every station that lacks CORS headers. Consequence: no analyser/ICY
// now-playing metadata — the UI shows station metadata only.
//
// Controls: R toggles, wheel changes station (this module owns wheel).
// Cycle: stations 0..n-1 plus blank/off slot (index -1); `index` is the
// source of truth, transitions announce via onStationChange so HUD strip
// matches playback. N mute owned by main.js; gesture-start only.

import { FALLBACK_STATIONS } from '../data/radioStations.js';
import { refreshStationsFromApi, mergeRefreshRows, API_MIRRORS } from './radioRefresh.js';

/* Rev27 mix: station foreground 0.9 (Rev26 0.62 still not loud
   enough for user; typical -16 stream lands -16.9, hot -11.9,
   peaks <= source so no added clipping). Tune protected by
   hold-at-0 + engine sidechain. Throttle duck depth 0.15. */
export const RADIO_STATION_VOLUME = 0.9;
export const RADIO_THROTTLE_DUCK_DEPTH = 0.15;

export function createCarRadio(opts = {}) {
  const {
    onStationChange = () => {},   // (station|null, index, state) — HUD popup hook
    onStateChange = () => {},     // (state) — toasts: buffering/error/off/needs-gesture
    volume = 0.5,                 // base level; sits under engine/ambient
    bufferingTimeoutMs = 7000,   // was 12000: dead/slow stations skip sooner
    wheelCooldownMs = 300,
    countClicks = true,           // radio-browser etiquette: register station clicks
    audioFactory = () => new Audio(),
    fetchImpl = (...a) => fetch(...a),
  } = opts;

  let stations = FALLBACK_STATIONS.map((s) => ({ ...s, bakedUrl: s.url }));
  let index = -1;                 // -1 = blank/off slot in the wheel cycle
  let lastIndex = 0;              // station R returns to from the off slot
  let playSeq = 0;                // generation token: stale play()/events ignored
  let triedBaked = false;         // per-selection: baked-URL retry already used
  let state = 'off';              // off|buffering|playing|error|needs-gesture
  let muted = false;
  let duck = 1;                   // 0..1, integrator ducks under engine load
  let tuneDuck = 1;               // tuning hold/duck multiplier (0 = held silent)
  let tuneDuckTimer = null;
  let tuneFadeTimer = null;
  let baseVolume = volume;
  let failures = 0;               // consecutive dead streams (auto-skip guard)
  let bufferTimer = null;
  let wheelAccum = 0;
  let wheelCooldownUntil = 0;
  let wheelPendingDir = 0;        // one queued notch during cooldown (rapid scroll)
  let wheelPendingTimer = null;
  const counted = new Set();
  const cleanups = [];

  const audio = audioFactory();
  audio.preload = 'none';
  // Deliberately NO audio.crossOrigin — see header.

  const targetVolume = () => (muted ? 0 : Math.max(0, Math.min(1, baseVolume * duck * tuneDuck)));
  function applyVolume() { audio.volume = targetVolume(); }
  applyVolume();

  // origin: 'user'|'auto'|'stream' — tuning sequence: user tunes
  // get dramatic minimum, auto-skips loop only until connected.
  function setState(next, detail, origin = 'user') {
    state = next;
    onStateChange({ state, index, station: stations[index] || null, detail, origin });
  }

  function clearBufferTimer() {
    if (bufferTimer) { clearTimeout(bufferTimer); bufferTimer = null; }
  }

  function armBufferTimer() {
    clearBufferTimer();
    bufferTimer = setTimeout(() => handleStreamFailure('timeout'), bufferingTimeoutMs);
  }

  function countClick(station) {
    if (!countClicks || !station?.id || counted.has(station.id)) return;
    counted.add(station.id);
    fetchImpl(`https://${API_MIRRORS[0]}.api.radio-browser.info/json/url/${station.id}`)
      .catch(() => {});
  }

  async function playCurrent(origin = 'user') {
    const station = stations[index];
    if (!station) return;
    const seq = ++playSeq;
    const myIndex = index;
    setState('buffering', undefined, origin);
    armBufferTimer();
    audio.src = station.url;
    try {
      await audio.play();
      // Superseded while play() was pending (rapid scroll): its
      // resolution must not touch the new station's state/timer.
      if (seq !== playSeq || index !== myIndex) return;
      if (state === 'buffering') { clearBufferTimer(); failures = 0; setState('playing', undefined, origin); }
    } catch (err) {
      if (seq !== playSeq || index !== myIndex) return; // superseded: not a failure
      clearBufferTimer();
      if (err && err.name === 'NotAllowedError') {
        setState('needs-gesture', 'Press R to start the radio', origin);
      } else if (err && err.name === 'AbortError') {
        // play() interrupted by a src change/pause — same station is still
        // selected, so this is not a dead stream. Never auto-skip on it.
        if (state === 'buffering') armBufferTimer();
      } else {
        handleStreamFailure(err?.name || 'play-error');
      }
    }
  }

  function handleStreamFailure(reason) {
    if (index < 0) return;
    clearBufferTimer();
    const dead = stations[index];
    // If runtime refresh swapped in a different URL than the verified baked
    // one, retry the baked URL once before giving up on the station.
    if (!triedBaked && dead?.bakedUrl && dead.url !== dead.bakedUrl) {
      triedBaked = true;
      dead.url = dead.bakedUrl;
      playCurrent('auto'); // same station retried: tuning sequence keeps looping
      return;
    }
    failures += 1;
    if (failures >= stations.length) {
      goOff({ announce: false, origin: 'auto' });
      setState('error', 'No stations reachable', 'auto');
      onStationChange(null, -1, state, { origin: 'auto' }); // strip shows off slot
      return;
    }
    setState('error', `${dead?.name || 'Station'} unavailable — skipping`, 'auto');
    // Auto-skip lands on the next STATION (never the off slot) and announces
    // it, so the strip always shows the station actually being played.
    index = (index + 1) % stations.length;
    lastIndex = index;
    triedBaked = false;
    countClick(stations[index]);
    onStationChange(stations[index], index, state, { origin: 'auto' });
    playCurrent('auto');
  }

  function select(i, { announce = true, origin = 'user' } = {}) {
    if (!stations.length) return;
    index = ((i % stations.length) + stations.length) % stations.length;
    lastIndex = index;
    failures = 0;
    triedBaked = false;
    countClick(stations[index]);
    if (announce) onStationChange(stations[index], index, state, { origin });
    playCurrent(origin);
  }

  // Land on the blank/off slot (index -1): audio stops, strip shows
  // "Radio Off". Used by wheel wrap, R toggle, stop() and all-dead.
  function goOff({ announce = true, origin = 'user' } = {}) {
    playSeq += 1; // invalidate any pending play()
    index = -1;
    failures = 0;
    triedBaked = false;
    clearBufferTimer();
    clearTuneTimers(); tuneDuck = 1; // release any tuning hold
    try { audio.pause(); } catch { /* noop */ }
    audio.removeAttribute?.('src');
    audio.src = '';
    setState('off', undefined, origin);
    if (announce) onStationChange(null, -1, state, { origin });
  }

  function stop() { goOff(); }

  function toggle() {
    if (index >= 0 && state !== 'needs-gesture') goOff();
    else select(index >= 0 ? index : lastIndex); // R returns to last station
  }

  // Wheel cycle includes the off slot: last -> off -> first, first -> off -> last.
  function next() {
    if (index < 0) select(0);
    else if (index >= stations.length - 1) goOff();
    else select(index + 1);
  }
  function prev() {
    if (index < 0) select(stations.length - 1);
    else if (index === 0) goOff();
    else select(index - 1);
  }

  // Wheel: accumulate deltaY, one station per notch-ish burst, cooldown
  // so a fast scroll doesn't skip five stations. Scroll UP (deltaY < 0)
  // = next / move RIGHT through the strip; scroll down = prev / left
  // (user-directed 2026-12-08; queued notches inherit the mapping).
  function handleWheel(event) {
    if (event.ctrlKey || event.metaKey) return;      // pinch-zoom gesture
    if (event.target?.closest?.('input,textarea,select')) return;
    event.preventDefault?.();
    wheelAccum += event.deltaY * (event.deltaMode === 1 ? 33 : 1);
    if (Math.abs(wheelAccum) < 40) return;
    const dir = wheelAccum < 0 ? 1 : -1;
    wheelAccum = 0;
    const now = Date.now();
    if (now < wheelCooldownUntil) {
      // Rapid scrolling: queue ONE notch instead of dropping it, so the
      // station the player scrolled to is the station that ends up playing.
      wheelPendingDir = dir;
      if (!wheelPendingTimer) {
        wheelPendingTimer = setTimeout(() => {
          wheelPendingTimer = null;
          const d = wheelPendingDir; wheelPendingDir = 0;
          if (d) stepWheel(d);
        }, wheelCooldownUntil - now);
      }
      return;
    }
    stepWheel(dir);
  }

  function stepWheel(dir) {
    wheelCooldownUntil = Date.now() + wheelCooldownMs;
    if (dir > 0) next(); else prev(); // off slot is part of the cycle
  }

  function handleKey(event) {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target?.closest?.('input,textarea,select')) return;
    if (event.code === 'KeyR') toggle();
  }

  function attachWheel(el = globalThis) {
    el.addEventListener('wheel', handleWheel, { passive: false });
    cleanups.push(() => el.removeEventListener('wheel', handleWheel));
  }
  function attachKeys(el = globalThis) {
    el.addEventListener('keydown', handleKey);
    cleanups.push(() => el.removeEventListener('keydown', handleKey));
  }

  // Events from a superseded src must not skip/mark its replacement:
  // only react when the element's src is the selected station's URL.
  const eventIsCurrent = () => index >= 0 && audio.src === stations[index]?.url;
  audio.addEventListener?.('playing', () => {
    if (eventIsCurrent()) { clearBufferTimer(); failures = 0; setState('playing', undefined, 'stream'); }
  });
  audio.addEventListener?.('error', () => { if (eventIsCurrent()) handleStreamFailure('media-error'); });
  audio.addEventListener?.('stalled', () => { if (eventIsCurrent() && state === 'playing') armBufferTimer(); });
  audio.addEventListener?.('waiting', () => { if (eventIsCurrent() && state === 'playing') armBufferTimer(); });

  function clearTuneTimers() {
    clearTimeout(tuneDuckTimer); tuneDuckTimer = null;
    if (tuneFadeTimer) { clearInterval(tuneFadeTimer); tuneFadeTimer = null; }
  }
  function mergeRefresh(rows) { stations = mergeRefreshRows(stations, rows); }
  function refreshStations() {
    return refreshStationsFromApi(stations, fetchImpl, mergeRefresh);
  }

  return {
    toggle, next, prev, select, stop, handleWheel, handleKey,
    attachWheel, attachKeys, refreshStations,
    setMuted(m) { muted = !!m; applyVolume(); },
    setVolume(v) { baseVolume = Math.max(0, Math.min(1, v)); applyVolume(); },
    setDuck(d) { duck = Math.max(0, Math.min(1, d)); applyVolume(); },
    // Tuning hold/duck: composes with engine duck; sequence holds 0.
    setTuneDuck(factor) {
      clearTuneTimers();
      tuneDuck = Math.max(0, Math.min(1, factor));
      applyVolume();
    },
    /* Rev23 shaped fade: delay + smoothstep rise under tune tail. */
    fadeTuneDuck(to, ms = 220, { delayMs = 0, smooth = false } = {}) {
      clearTuneTimers();
      const target = Math.max(0, Math.min(1, to));
      if (!(ms > 0)) { tuneDuck = target; applyVolume(); return; }
      const from = tuneDuck, t0 = Date.now() + Math.max(0, delayMs);
      tuneFadeTimer = setInterval(() => {
        const raw = Math.min(1, Math.max(0, (Date.now() - t0) / ms));
        tuneDuck = from + (target - from) * (smooth ? raw * raw * (3 - 2 * raw) : raw);
        applyVolume();
        if (raw >= 1) { clearInterval(tuneFadeTimer); tuneFadeTimer = null; }
      }, 16);
    },
    // Legacy timed duck (Rev 19 burst); superseded by the tuning sequence.
    duckFor(ms = 480, factor = 0.3) {
      clearTuneTimers();
      tuneDuck = Math.max(0, Math.min(1, factor));
      applyVolume();
      tuneDuckTimer = setTimeout(() => { tuneDuck = 1; tuneDuckTimer = null; applyVolume(); }, ms);
    },
    getState: () => ({
      state, index, muted, volume: targetVolume(), tuneDuck,
      station: stations[index] || null, stationCount: stations.length,
    }),
    getStations: () => stations.map((s) => ({ ...s })),
    destroy() { cleanups.forEach((fn) => fn()); clearTimeout(wheelPendingTimer); clearTuneTimers(); goOff({ announce: false }); },
  };
}
