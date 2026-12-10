import assert from 'node:assert';
import { sampleTimeCycle, audioScalesAt, formatClock, createTimeCycle, TIME_KEYFRAMES, TIME_CYCLE_DEFAULTS }
  from '../js/systems/timeCycle.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

/* keyframes reproduce exactly */
for (const kf of TIME_KEYFRAMES) {
  const s = sampleTimeCycle(kf.t % 24);
  if (kf.t === 24) continue;
  assert(near(s.az, kf.az, 1e-9) && near(s.lightI, kf.lightI, 1e-9), 'keyframe ' + kf.t);
  assert(s.light === kf.light && s.fog === kf.fog, 'colours ' + kf.t);
}
/* start = sunset showcase */
const start = sampleTimeCycle(18.55);
assert(start.label === 'Sunset' || start.label === 'Golden hour');
assert(start.az > 282 && start.az < 290 && start.el > 6 && start.el < 12);
/* continuity across midnight + no pops anywhere (max step per 0.01 h) */
let prev = sampleTimeCycle(0);
for (let h = 0.01; h <= 24.001; h += 0.01) {
  const s = sampleTimeCycle(h);
  /* Rev 11 adaptation: agent 5's sunset preset raises peak sun to
     5.2 (was placeholder 2.6), so the smoothstep fade to dusk peaks
     at ~0.118 per 0.01 h. Still value-continuous (no pop — a smooth
     26-real-second ramp); threshold recalibrated to the real preset. */
  assert(Math.abs(s.lightI - prev.lightI) < 0.13, 'lightI pop at ' + h); /* sunset fade is steepest */
  /* bg interpolates log-space (Rev 19): continuity is a RATIO
     bound — max ~14% brightness change per 0.01 h (0.4 real s)
     at the steepest dusk moment, a smooth ramp, not a pop. */
  assert(Math.abs(Math.log(s.bg / prev.bg)) < 0.16, 'bg pop at ' + h);
  assert(Math.abs(s.street - prev.street) < 0.05, 'street pop at ' + h);
  prev = s;
}
assert(near(sampleTimeCycle(23.999).lightI, sampleTimeCycle(0.001).lightI, 0.01));
/* sun path sanity */
assert(sampleTimeCycle(12).el > 60, 'noon high');
assert(sampleTimeCycle(19.4).el < 0, 'dusk below horizon');
assert(sampleTimeCycle(0).lightI < 0.5 && sampleTimeCycle(0).street === 1, 'night moon+lights');
assert(sampleTimeCycle(12).street === 0, 'lights off at noon');
const d = sampleTimeCycle(18.75).sunDir;
assert(near(Math.hypot(d.x, d.y, d.z), 1, 1e-9) && d.x < -0.9, 'sunset sun WNW');
/* audio curves: crickets night, gulls day */
assert(audioScalesAt(0).crickets === 1 && audioScalesAt(12).crickets === 0);
assert(audioScalesAt(12).gulls === 1 && audioScalesAt(0).gulls === 0);
assert(audioScalesAt(19.4).crickets > 0.5, 'crickets in by dusk');
assert(audioScalesAt(6.5).crickets < 0.1, 'crickets out after dawn');
assert(audioScalesAt(0).wind < audioScalesAt(12).wind, 'wind eases at night');
assert(audioScalesAt(3).ocean >= 0.85, 'waves always');
/* clock + controller */
assert(formatClock(18.55) === '18:33' && formatClock(0) === '00:00');
let applied = null;
const tc = createTimeCycle({ bindKeys: false, setAudioScales: s => { applied = s; } });
assert(applied && applied.crickets < 0.1, 'no crickets at sunset start');
tc.setHour(23); assert(applied.crickets === 1, 'crickets at 23:00');
/* Rev 20: cycle 1.5x faster — 16 min -> 10.67 min per 24 h,
   1 game-hour = 26.67 s. Start hour unchanged (18:33). */
assert(near(TIME_CYCLE_DEFAULTS.cycleMinutes, 16 / 1.5, 1e-9), 'cycle 10.67 min');
assert(near(TIME_CYCLE_DEFAULTS.startHour, 18.55, 1e-9), 'start 18:33 kept');
tc.setHour(18.55); tc.update(80 / 3); /* 26.67 s = 1 game-hour */
assert(near(tc.getState().hour, 19.55, 0.01), 'clock rate 1.5x');
tc.setHour(18.55); tc.update(40); /* old 1-hour span now = 1.5 game-hours */
assert(near(tc.getState().hour, 20.05, 0.01), '40 s = 1.5 game-hours');
tc.pause(); const h0 = tc.getState().hour; tc.update(10);
assert(tc.getState().hour === h0, 'pause holds');
tc.resume(); tc.advance(2); tc.update(1.5);
assert(near(tc.getState().hour, h0 + 2, 0.05), 'scrub lands +2h');
console.log('timeCycle: all checks passed');

/* Night darkness. Rev 18 quantified only the ZENITH (luminance
   ~0.94) and shipped bg 0.008 — but the horizon sun strip is far
   brighter (measured on shipped HDRI: horizon band luminance
   p90 ~10.8, p99 ~23, max ~29.6, red channel ~40), so at 01:16
   the horizon still rendered ~155/255 orange (user screenshot).
   Rev 19: deep-night bg 0.00035 + log-space bg/env interpolation.
   Display ~ ACES(lum*bg*exposure) sRGB + CSS contrast grade. */
const aces = x => Math.min(1, Math.max(0,
  x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14)));
const srgb = x => x <= 0.0031308 ? 12.92 * x
  : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
const skyDisplay = (h, lum = 0.94) => { const s = sampleTimeCycle(h);
  const v = srgb(aces(lum * s.bg * s.exposure));
  return 255 * Math.max(0, Math.min(1, (v - 0.5) * s.con + 0.5)); };
for (const h of [20.5, 23, 0, 2, 5])
  assert(skyDisplay(h) < 20, 'night sky dark at ' + h + ': ' + skyDisplay(h));
assert(sampleTimeCycle(23).bg < 0.001 && sampleTimeCycle(23).env < 0.03,
  'night bg/env near zero');
/* horizon strip (red ~40, p99 lum 23) must be essentially black
   through deep night — this is the assertion Rev 18 lacked */
for (const h of [20.5, 23, 0, 1.27, 2, 4]) {
  assert(skyDisplay(h, 40) < 15, 'night horizon red black at ' + h + ': ' + skyDisplay(h, 40));
  assert(skyDisplay(h, 23) < 15, 'night horizon p99 black at ' + h + ': ' + skyDisplay(h, 23));
  assert(skyDisplay(h) < 5, 'night zenith black at ' + h + ': ' + skyDisplay(h));
}
assert(skyDisplay(19.4) < 70, 'dusk zenith dim: ' + skyDisplay(19.4));
assert(skyDisplay(19.4, 40) < 90, 'dusk horizon glow band only: ' + skyDisplay(19.4, 40));
/* log-space bg interpolation: midpoint of sunset->dusk in time is
   near the geometric mean, NOT the linear midpoint (~0.58) */
{
  const mid = sampleTimeCycle(18.75 + 0.325).bg;
  assert(mid < 0.1, 'bg fades log-space through dusk, mid=' + mid);
}
/* sunset showcase + day untouched */
assert(sampleTimeCycle(18.75).bg === 1.15, 'sunset bg unchanged');
assert(skyDisplay(18.55) > 180, 'start frame still bright sunset');
assert(skyDisplay(12) > 200, 'noon still bright');
/* smooth dusk fall: monotonic bg 18.75 -> 20.5, no step */
let pb = Infinity;
for (let h = 18.75; h <= 20.5; h += 0.05) {
  const b = sampleTimeCycle(h).bg;
  assert(b <= pb + 1e-9, 'bg monotonic dusk at ' + h); pb = b;
}
console.log('night-sky darkness checks passed');
