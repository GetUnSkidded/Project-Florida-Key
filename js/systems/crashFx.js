/* js/systems/crashFx.js — crash FX logic (pure, no THREE/DOM):
   impact classification, rate-limited event trigger, grinding
   scrape state, and the camera-shake impulse model.

   Feed (from collisionResolver via physics state, polled per
   frame in main.js — see INTEGRATION.md):
     impactSeq, impactSpeed (normal velocity killed, m/s),
     impactVT (tangential speed at contact, m/s), impactTag,
     impactStep (>0 = kerb/step), impactX/Z (contact point),
     impactNX/NZ (contact normal, collider -> car), impactY
     scrapeVT, scrapeTag, scrapeX/Z, scrapeNX/NZ, scrapeTime
     (refreshed while sliding along a solid), time (sim clock)
   Landing impacts arrive as impactTag 'landing' (fall speed);
   they thump + shake but never spark (ground, not metal).

   Classes by normal impact speed:
     scrape  glancing: low normal speed, high tangential, or
             sustained grinding contact (loop, not one-shots)
     thump   medium hit (2.5..6 m/s normal, ~6..13 mph)
     big     hard hit (>= 6 m/s normal into pole/railing/wall)
   Kerb mounts (step > 0) and soft tags never spark/scrape.
   Depends on: nothing. */

export var CRASH_DEFAULTS = {
  minImpact: 1.1,        /* m/s normal below this: silent tap */
  thumpImpact: 2.5,      /* scrape -> thump */
  bigImpact: 6.0,        /* thump -> big */
  glancingRatio: 0.62,   /* vt/(vn+vt) above: scrape even if firm */
  scrapeMinVT: 3.2,      /* m/s tangential to count as grinding */
  scrapeFresh: 0.14,     /* s; scrape contact this recent = active */
  minInterval: 0.22,     /* s between one-shot crash sounds */
  overrideFactor: 1.45,  /* a much bigger hit may interrupt sooner */
  /* mix gains (samples peak-normalised -3 dBFS) */
  scrapeGain: [0.10, 0.34], thumpGain: [0.34, 0.72],
  bigGain: [0.72, 1.0], landingGain: [0.25, 0.7],
  scrapeLoopGain: 0.30,  /* at full grind speed */
  /* camera shake: peak positional amplitude (m) + decay.
     Big hit ~0.16 m jolt decaying over ~0.4 s; scrape rumble
     is an order smaller. Composed with wind shake in
     chaseCamera (applied before the ground clamp). */
  shakeAmp: { scrape: 0.012, thump: 0.055, big: 0.16, landing: 0.07 },
  shakeTau: 0.13,        /* s exponential decay constant */
  shakeFreq: 11.3,       /* Hz base, detuned harmonics */
  /* sparks per burst by class (metal tags only) */
  sparkCount: { scrape: 10, thump: 34, big: 90 },
  sparkGrindRate: 26,    /* sparks/s while grinding */
  duckFactor: 0.4,       /* radio/engine duck on big hits */
  duckTime: 0.55         /* s */
};

/* Collider tags that throw sparks / scrape metal-on-metal.
   pole/railing/detail/furniture = street furniture metal;
   concrete/support = thud, no sparks; kerb (step>0) = none. */
export var METAL_TAGS = { pole: 1, railing: 1, detail: 1, furniture: 1 };

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function clamp01(v) { return clamp(v, 0, 1); }
function finite(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
function lerp(a, b, f) { return a + (b - a) * f; }

/* Classify one impact. Pure, tested.
   ev: {speed, vt, tag, step} -> null | {kind, intensity 0..1,
   gain, sparks (count), shake (peak m), metal} */
export function classifyImpact(ev, opts) {
  var o = opts || CRASH_DEFAULTS;
  if (!ev) return null;
  var vn = Math.abs(finite(ev.speed, 0));
  var vt = Math.abs(finite(ev.vt, 0));
  var tag = ev.tag || '';
  if (ev.step > 0) return null;              /* kerb mount: no FX */
  if (tag === 'landing') {
    if (vn < 2.0) return null;
    var lf = clamp01((vn - 2) / 7);
    return { kind: 'landing', intensity: lf, metal: false, sparks: 0,
      gain: lerp(o.landingGain[0], o.landingGain[1], lf),
      shake: o.shakeAmp.landing * (0.4 + 0.6 * lf) };
  }
  if (vn < o.minImpact && vt < o.scrapeMinVT) return null;
  var metal = !!METAL_TAGS[tag];
  var glancing = vt / Math.max(0.001, vn + vt) > o.glancingRatio;
  var kind, f;
  if (vn >= o.bigImpact && !glancing) {
    kind = 'big'; f = clamp01((vn - o.bigImpact) / 9);
  } else if (vn >= o.thumpImpact && !glancing) {
    kind = 'thump'; f = clamp01((vn - o.thumpImpact) /
      (o.bigImpact - o.thumpImpact));
  } else {
    if (!metal && vn < o.thumpImpact) return null; /* soft brush */
    kind = 'scrape';
    f = clamp01(Math.max(vn / o.thumpImpact, vt / 14));
  }
  var gainRange = kind === 'big' ? o.bigGain :
    kind === 'thump' ? o.thumpGain : o.scrapeGain;
  return { kind: kind, intensity: f, metal: metal,
    gain: lerp(gainRange[0], gainRange[1], f),
    sparks: metal ? Math.round(o.sparkCount[kind] * (0.45 + 0.55 * f)) : 0,
    shake: o.shakeAmp[kind] * (0.45 + 0.55 * f) };
}

/* Rate-limited trigger + scrape-loop state. Pure logic.
   update(dt, feed) -> {event|null, scrapeGain 0..1,
   scrapePoint|null, duck 0..1} where event is a classified
   impact enriched with contact point/normal for sparks.
   feed fields as in the header; impactSeq seeds silently. */
export function createCrashTrigger(opts) {
  opts = opts || {};
  var cfg = {}, k;
  for (k in CRASH_DEFAULTS) cfg[k] = CRASH_DEFAULTS[k];
  if (opts.config) for (k in opts.config) cfg[k] = opts.config[k];
  var time = 0, lastFire = -1e9, lastIntensity = 0;
  var lastSeq = null, duckUntil = -1e9, sparkAcc = 0;

  function update(dt, feed) {
    feed = feed || {};
    dt = clamp(finite(dt, 0), 0, 0.1);
    time += dt;
    var out = { event: null, scrapeGain: 0, scrapePoint: null,
      grindSparks: 0, duck: time < duckUntil ? cfg.duckFactor : 1 };

    /* --- grinding scrape (sustained contact) --- */
    var simTime = finite(feed.time, time);
    var scrapeAge = simTime - finite(feed.scrapeTime, -1e9);
    var svt = Math.abs(finite(feed.scrapeVT, 0));
    if (scrapeAge >= 0 && scrapeAge < cfg.scrapeFresh &&
        svt >= cfg.scrapeMinVT && METAL_TAGS[feed.scrapeTag]) {
      var sf = clamp01((svt - cfg.scrapeMinVT) / 10);
      out.scrapeGain = cfg.scrapeLoopGain * (0.35 + 0.65 * sf);
      out.scrapePoint = { x: finite(feed.scrapeX, 0),
        y: finite(feed.scrapeY, 0), z: finite(feed.scrapeZ, 0),
        nx: finite(feed.scrapeNX, 0), nz: finite(feed.scrapeNZ, 0),
        vt: svt };
      sparkAcc += cfg.sparkGrindRate * (0.3 + 0.7 * sf) * dt;
      out.grindSparks = Math.floor(sparkAcc);
      sparkAcc -= out.grindSparks;
    } else sparkAcc = 0;

    /* --- one-shot impact --- */
    if (feed.impactSeq !== undefined && feed.impactSeq !== null) {
      if (lastSeq === null) lastSeq = feed.impactSeq; /* seed */
      else if (feed.impactSeq !== lastSeq) {
        lastSeq = feed.impactSeq;
        var cls = classifyImpact({ speed: feed.impactSpeed,
          vt: feed.impactVT, tag: feed.impactTag,
          step: feed.impactStep }, cfg);
        if (cls) {
          var since = time - lastFire;
          var override = cls.intensity + (cls.kind === 'big' ? 1 : 0) >
            (lastIntensity + 0.01) * cfg.overrideFactor;
          if (since >= cfg.minInterval || override) {
            lastFire = time; lastIntensity = cls.intensity;
            cls.x = finite(feed.impactX, 0);
            cls.y = finite(feed.impactY, 0);
            cls.z = finite(feed.impactZ, 0);
            cls.nx = finite(feed.impactNX, 0);
            cls.nz = finite(feed.impactNZ, 0);
            cls.vt = Math.abs(finite(feed.impactVT, 0));
            cls.tag = feed.impactTag || '';
            out.event = cls;
            if (cls.kind === 'big') {
              duckUntil = time + cfg.duckTime;
              out.duck = cfg.duckFactor;
            }
          }
        }
      }
    }
    return out;
  }
  return { update: update, config: cfg,
    reset: function () { time = 0; lastFire = -1e9; lastSeq = null;
      duckUntil = -1e9; sparkAcc = 0; } };
}

/* Camera-shake impulse model (pure). add(peakAmp) on impact;
   offset(dt) -> {x, y, amount} lateral/vertical metres,
   decaying exp(-t/tau) with detuned sines — a jolt, not a
   buzz. A bigger hit while shaking re-arms at its amplitude. */
export function createCrashShake(opts) {
  var cfg = {}, k;
  for (k in CRASH_DEFAULTS) cfg[k] = CRASH_DEFAULTS[k];
  if (opts) for (k in opts) cfg[k] = opts[k];
  var amp = 0, t = 0, phase = 0;
  return {
    add: function (peak) {
      peak = Math.abs(finite(peak, 0));
      if (peak > amp * Math.exp(-t / cfg.shakeTau)) {
        amp = peak; t = 0; phase = Math.random() * 6.28;
      }
    },
    offset: function (dt) {
      dt = clamp(finite(dt, 0), 0, 0.1);
      t += dt;
      var a = amp * Math.exp(-t / cfg.shakeTau);
      if (a < 0.0004) { amp = 0; return { x: 0, y: 0, amount: 0 }; }
      var w = Math.PI * 2 * cfg.shakeFreq;
      return {
        x: a * (0.72 * Math.sin(w * t + phase) +
                0.28 * Math.sin(w * 1.71 * t + 1.3)),
        y: a * (0.72 * Math.sin(w * 1.23 * t + phase + 0.8) +
                0.28 * Math.sin(w * 2.03 * t)),
        amount: a
      };
    },
    get amplitude() { return amp * Math.exp(-t / cfg.shakeTau); },
    reset: function () { amp = 0; t = 0; }
  };
}
