// Node tests for carRadio.js with a fake Audio element + fake fetch.
// Run: node tests/carRadio.test.mjs   (from staging root)
import assert from 'node:assert';
import { createCarRadio, RADIO_STATION_VOLUME } from '../js/systems/carRadio.js';
import { FALLBACK_STATIONS } from '../js/data/radioStations.js';
import { fallbackIcon } from '../js/ui/radioHud.js';

class FakeAudio {
  constructor() { this.volume = 1; this.src = ''; this.listeners = {}; this.failNext = false; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev) { (this.listeners[ev] || []).forEach((fn) => fn()); }
  async play() {
    if (this.failNext) { this.failNext = false; const e = new Error('nope'); e.name = 'NotAllowedError'; throw e; }
    this.emit('playing');
  }
  pause() {}
  removeAttribute() {}
}
const tick = () => new Promise((r) => setTimeout(r, 10));
let passed = 0;
const ok = (name, cond) => { assert(cond, name); passed++; console.log('ok -', name); };

// Lineup sanity
ok('14 baked stations, all https', FALLBACK_STATIONS.length === 14 &&
  FALLBACK_STATIONS.every((s) => s.url.startsWith('https://')));
ok('fallback icon is svg data uri', fallbackIcon(FALLBACK_STATIONS[0]).startsWith('data:image/svg+xml,'));

// Toggle / next / prev / wrap
{
  const audio = new FakeAudio(); const seen = [];
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false,
    onStationChange: (s, i) => seen.push(i) });
  radio.toggle(); await tick();
  ok('R toggle starts station 0 playing', radio.getState().index === 0 && radio.getState().state === 'playing');
  ok('audio src is station url', audio.src === FALLBACK_STATIONS[0].url);
  radio.next(); await tick();
  ok('next -> 1', radio.getState().index === 1);
  radio.prev(); radio.prev(); await tick();
  ok('prev from 0 lands on blank/off slot', radio.getState().index === -1 && radio.getState().state === 'off');
  radio.prev(); await tick();
  ok('prev from off wraps to last', radio.getState().index === FALLBACK_STATIONS.length - 1);
  radio.next(); await tick();
  ok('next from last lands on off slot', radio.getState().index === -1);
  radio.next(); await tick();
  ok('next from off wraps to first', radio.getState().index === 0);
  radio.toggle(); await tick();
  ok('toggle off', radio.getState().index === -1 && radio.getState().state === 'off');
  radio.toggle(); await tick();
  ok('R returns to last station', radio.getState().index === 0 && radio.getState().state === 'playing');
  radio.toggle(); await tick();
  ok('onStationChange fired', seen.length >= 4);
}

// Wheel: turns on, debounce/cooldown, direction, ctrl ignored
{
  const audio = new FakeAudio();
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false });
  const ev = (deltaY, extra = {}) => ({ deltaY, deltaMode: 0, preventDefault() {}, ...extra });
  radio.handleWheel(ev(-120)); await tick();
  ok('wheel UP turns radio on at 0 (moves right)', radio.getState().index === 0);
  radio.handleWheel(ev(-120)); await tick();
  ok('wheel cooldown blocks immediate second notch', radio.getState().index === 0);
  radio.handleWheel(ev(120, { ctrlKey: true })); await tick();
  ok('ctrl+wheel ignored (pinch zoom)', radio.getState().index === 0);
}

// Gesture rejection -> needs-gesture, then R works
{
  const audio = new FakeAudio(); audio.failNext = true;
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false });
  radio.next(); await tick();
  ok('NotAllowedError -> needs-gesture', radio.getState().state === 'needs-gesture');
  radio.handleKey({ code: 'KeyR' }); await tick();
  ok('R after gesture plays', radio.getState().state === 'playing');
}

// Dead stream auto-skip (error event + buffering timeout)
{
  const audio = new FakeAudio(); const states = [];
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false,
    bufferingTimeoutMs: 30, onStateChange: ({ state }) => states.push(state) });
  radio.select(2); await tick();
  audio.emit('error'); await tick();
  ok('error auto-skips to next station', radio.getState().index === 3);
  ok('error state surfaced for toast', states.includes('error'));
}

// Mute + duck + volume
{
  const audio = new FakeAudio();
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false, volume: 0.5 });
  radio.select(0); await tick();
  radio.setDuck(0.5);
  ok('duck halves volume', Math.abs(audio.volume - 0.25) < 1e-9);
  radio.setMuted(true);
  ok('mute zeroes volume', audio.volume === 0);
  radio.setMuted(false);
  ok('unmute restores ducked volume', Math.abs(audio.volume - 0.25) < 1e-9);
}

// API refresh: success merges, failure keeps fallback
{
  const audio = new FakeAudio();
  const row = { stationuuid: FALLBACK_STATIONS[0].id,
    url_resolved: 'https://example.com/new-stream.mp3', favicon: 'https://example.com/f.png',
    bitrate: 192, codec: 'MP3' };
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false,
    fetchImpl: async () => ({ ok: true, json: async () => [row] }) });
  const r = await radio.refreshStations();
  ok('refresh merges by uuid', r.source !== 'fallback' &&
    radio.getStations()[0].url === 'https://example.com/new-stream.mp3');
  const radio2 = createCarRadio({ audioFactory: () => new FakeAudio(), countClicks: false,
    fetchImpl: async () => { throw new Error('down'); } });
  const r2 = await radio2.refreshStations();
  ok('API down -> baked fallback intact', r2.source === 'fallback' &&
    radio2.getStations()[0].url === FALLBACK_STATIONS[0].url);
}


// --- staging 26: off slot announce, R memory, sync hardening ---
{
  const audio = new FakeAudio(); const seen = [];
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false,
    onStationChange: (s, i) => seen.push(i) });
  radio.select(5); await tick();
  radio.toggle(); await tick();           // R off
  ok('R off announces off slot (-1)', seen.at(-1) === -1 && audio.src === '');
  radio.toggle(); await tick();           // R on -> back to 5, not 0
  ok('R on returns to station 5', radio.getState().index === 5);
  // wheel through the off slot both directions
  const ev = (deltaY) => ({ deltaY, deltaMode: 0, preventDefault() {} });
  radio.select(FALLBACK_STATIONS.length - 1); await tick();
  await new Promise((r) => setTimeout(r, 320));
  radio.handleWheel(ev(-120)); await tick();
  ok('wheel up past last = off slot shown', radio.getState().index === -1 && seen.at(-1) === -1);
  await new Promise((r) => setTimeout(r, 320));
  radio.handleWheel(ev(-120)); await tick();
  ok('wheel up again wraps to first', radio.getState().index === 0 && seen.at(-1) === 0);
}
{
  // rapid scroll: queued notch is not dropped; final index = scrolled-to
  const audio = new FakeAudio();
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false, wheelCooldownMs: 60 });
  const ev = (deltaY) => ({ deltaY, deltaMode: 0, preventDefault() {} });
  radio.handleWheel(ev(-120));            // wheel up -> 0, cooldown starts
  radio.handleWheel(ev(-120));            // queued (same rightward dir)
  radio.handleWheel(ev(-120));             // still one queued notch
  await new Promise((r) => setTimeout(r, 160));
  ok('rapid scroll queued notch applied once', radio.getState().index === 1);
}
{
  // stale play() rejection (superseded by rapid select) must not auto-skip
  const audio = new FakeAudio(); let rejectPlay;
  audio.play = () => new Promise((_, rej) => { rejectPlay = rej; });
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false });
  radio.select(2);
  const staleReject = rejectPlay;
  audio.play = async () => { audio.emit('playing'); };
  radio.select(3); await tick();
  const e = new Error('aborted'); e.name = 'AbortError'; staleReject(e); await tick();
  ok('stale play rejection does not skip current station', radio.getState().index === 3);
  // stale error event from old src ignored
  const curSrc = audio.src; audio.src = FALLBACK_STATIONS[2].url;
  audio.emit('error'); await tick();
  ok('stale error event ignored', radio.getState().index === 3);
  audio.src = curSrc;
  // current error auto-skips AND announces the station actually playing
  const seen = [];
  const radio2 = createCarRadio({ audioFactory: () => audio, countClicks: false,
    onStationChange: (s, i) => seen.push(i) });
  radio2.select(13); await tick(); audio.emit('error'); await tick();
  ok('auto-skip from last wraps to 0 (never off slot) + announced',
    radio2.getState().index === 0 && seen.at(-1) === 0);
}
{
  // refresh downgrade guard + baked-URL retry
  const rows = [
    { stationuuid: FALLBACK_STATIONS[9].id, url_resolved: 'https://listen.reyfm.de/lofi_64kbps.mp3', codec: 'AAC', bitrate: 64 },
    { stationuuid: FALLBACK_STATIONS[6].id, url_resolved: 'https://stream3.megarockradio.net:80/', codec: 'MP3', bitrate: 320 },
  ];
  const audio = new FakeAudio();
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false,
    fetchImpl: async () => ({ ok: true, json: async () => rows }) });
  await radio.refreshStations();
  ok('refresh cannot downgrade REYFM 320 MP3 -> 64 AAC',
    radio.getStations()[9].url === FALLBACK_STATIONS[9].url);
}

{
  // Wheel DIRECTION (2026-12-08): wheel UP (deltaY<0) = next = move RIGHT
  // through the strip; wheel DOWN (deltaY>0) = prev = move left. Incl.
  // off-slot wraps both ways and queued-notch direction.
  const audio = new FakeAudio();
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false, wheelCooldownMs: 1 });
  const ev = (deltaY) => ({ deltaY, deltaMode: 0, preventDefault() {} });
  const wait = () => new Promise((r) => setTimeout(r, 10));
  radio.select(5); await tick();
  radio.handleWheel(ev(-120)); await wait(); await tick();
  ok('wheel UP from 5 -> 6 (right/next)', radio.getState().index === 6);
  radio.handleWheel(ev(120)); await wait(); await tick();
  ok('wheel DOWN from 6 -> 5 (left/prev)', radio.getState().index === 5);
  radio.select(FALLBACK_STATIONS.length - 1); await tick();
  radio.handleWheel(ev(-120)); await wait(); await tick();
  ok('wheel UP past last -> off slot', radio.getState().index === -1);
  radio.handleWheel(ev(-120)); await wait(); await tick();
  ok('wheel UP from off -> first station', radio.getState().index === 0);
  radio.handleWheel(ev(120)); await wait(); await tick();
  ok('wheel DOWN from first -> off slot', radio.getState().index === -1);
  radio.handleWheel(ev(120)); await wait(); await tick();
  ok('wheel DOWN from off -> last station', radio.getState().index === FALLBACK_STATIONS.length - 1);
  // line-mode delta (deltaMode 1) keeps the same sign mapping
  radio.handleWheel({ deltaY: -3, deltaMode: 1, preventDefault() {} }); await wait(); await tick();
  ok('wheel UP line-mode from last -> off slot', radio.getState().index === -1);
}

{
  // REGRESSION (Rev 18 split): countClick() referenced API_MIRRORS,
  // which moved to radioRefresh.js as a module-private const — every
  // station select threw ReferenceError in-game. All older tests
  // passed countClicks:false, so the path never ran. Exercise the
  // DEFAULT (countClicks on) select + refresh paths with mock fetch.
  const audio = new FakeAudio(); const fetched = [];
  const radio = createCarRadio({ audioFactory: () => audio,
    fetchImpl: async (url) => { fetched.push(url);
      return { ok: true, json: async () => [] }; } });
  radio.select(0); await tick();
  ok('count-click fetch hits first API mirror (no ReferenceError)',
    fetched.some((u) => u === 'https://de1.api.radio-browser.info/json/url/' +
      FALLBACK_STATIONS[0].id));
  ok('select still plays after count-click', radio.getState().state === 'playing');
  radio.next(); await tick();
  ok('next() count-clicks the new station too',
    fetched.some((u) => u.endsWith('/json/url/' + FALLBACK_STATIONS[1].id)));
  const r = await radio.refreshStations();
  ok('refresh path runs against a mirror', r.source === 'de1' &&
    fetched.some((u) => u.includes('.api.radio-browser.info/json/stations/byuuid')));
}

// Tuning-static stream duck (Rev19): duckFor composes with engine duck,
// restores after the burst, retrigger extends.
{
  const audio = new FakeAudio();
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false, volume: 0.5 });
  radio.toggle(); await tick();
  ok('duckFor: base volume 0.5', Math.abs(audio.volume - 0.5) < 1e-9);
  radio.duckFor(60, 0.3);
  ok('duckFor: stream dips to 0.5*0.3', Math.abs(audio.volume - 0.15) < 1e-9);
  radio.setDuck(0.5); // engine duck rewritten per frame by main
  ok('duckFor composes with engine duck', Math.abs(audio.volume - 0.075) < 1e-9);
  radio.duckFor(60, 0.3); // retrigger extends, no stacking
  await new Promise((r) => setTimeout(r, 90));
  ok('duckFor: restores after burst', Math.abs(audio.volume - 0.25) < 1e-9);
  radio.destroy();
}


// Tuning hold + origin meta (staging 53): user vs auto announcements,
// setTuneDuck holds silent, fadeTuneDuck crossfades back, off releases.
{
  const audio = new FakeAudio(); const metas = []; const origins = [];
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false, volume: 0.5,
    onStationChange: (s, i, state, meta) => metas.push([i, meta?.origin]),
    onStateChange: (info) => origins.push([info.state, info.origin]) });
  radio.select(0); await tick();
  ok('user select announces origin=user', metas.at(-1).join() === '0,user');
  radio.setTuneDuck(0);
  ok('setTuneDuck(0) holds station silent', audio.volume === 0 &&
    radio.getState().tuneDuck === 0);
  radio.setDuck(0.5); // engine duck composes, hold still wins
  ok('hold composes with engine duck', audio.volume === 0);
  radio.fadeTuneDuck(1, 60);
  await new Promise((r) => setTimeout(r, 120));
  ok('fadeTuneDuck restores to engine-ducked level',
    Math.abs(audio.volume - 0.25) < 1e-9 && radio.getState().tuneDuck === 1);
  radio.setDuck(1);
  // dead stream: auto-skip announces origin=auto
  audio.emit('error'); await tick();
  ok('auto-skip announces origin=auto', metas.at(-1).join() === '1,auto' &&
    origins.some(([st, o]) => st === 'error' && o === 'auto'));
  // off releases any hold
  radio.setTuneDuck(0); radio.toggle(); await tick();
  ok('off releases tuning hold', radio.getState().tuneDuck === 1 &&
    metas.at(-1).join() === '-1,user');
  radio.destroy();
}

// Rev23 station/tune balance + shaped fade
{
  ok('station volume Rev27 foreground 0.9 (tune held at 0 + engine sidechain)',
    RADIO_STATION_VOLUME === 0.9);
  const audio = new FakeAudio();
  const radio = createCarRadio({ audioFactory: () => audio, countClicks: false,
    volume: RADIO_STATION_VOLUME });
  radio.setTuneDuck(0);
  radio.fadeTuneDuck(1, 200, { delayMs: 150, smooth: true });
  await new Promise((r) => setTimeout(r, 100));
  ok('shaped fade: station still silent during delay', audio.volume === 0);
  await new Promise((r) => setTimeout(r, 150)); // 100ms into 200ms smoothstep
  ok('shaped fade: slow smoothstep rise, below half at midpoint-ish',
    audio.volume > 0 && audio.volume < RADIO_STATION_VOLUME * 0.65);
  await new Promise((r) => setTimeout(r, 250));
  ok('shaped fade: lands at station volume',
    Math.abs(audio.volume - RADIO_STATION_VOLUME) < 1e-9);
  radio.destroy();
}

console.log(`\n${passed} checks passed`);
