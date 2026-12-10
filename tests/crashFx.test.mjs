/* Crash FX tests: classification, trigger rate-limit/scrape,
   shake decay, spark pool, physics impact feed.
   Run: node tests/crashFx.test.mjs */
import { classifyImpact, createCrashTrigger, createCrashShake,
  CRASH_DEFAULTS } from '../js/systems/crashFx.js';
import { createCrashSparks, sparkSpeed } from '../js/systems/crashSparks.js';
import { createVehiclePhysics } from '../js/systems/vehiclePhysics.js';
import { createCollisionWorld } from '../js/systems/collision.js';

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) pass++; else { fail++; console.log('FAIL:', name); }
}
const DT = 1 / 60;

/* --- classification --- */
ok(classifyImpact({ speed: 0.5, vt: 0, tag: 'pole' }) === null, 'parking tap silent');
ok(classifyImpact({ speed: 4, vt: 0, tag: 'kerb', step: 0.19 }) === null, 'kerb mount no FX');
ok(classifyImpact({ speed: 1.5, vt: 9, tag: 'railing' })?.kind === 'scrape', 'glancing = scrape');
ok(classifyImpact({ speed: 1.5, vt: 9, tag: 'concrete' }) === null, 'soft concrete brush silent');
ok(classifyImpact({ speed: 4, vt: 1, tag: 'pole' })?.kind === 'thump', 'medium pole = thump');
ok(classifyImpact({ speed: 10, vt: 0, tag: 'pole' })?.kind === 'big', 'hard pole = big');
ok(classifyImpact({ speed: 10, vt: 18, tag: 'railing' })?.kind === 'scrape', 'fast glancing stays scrape');
ok(classifyImpact({ speed: 8, vt: 0, tag: 'concrete' })?.sparks === 0, 'concrete big: no sparks');
ok(classifyImpact({ speed: 8, vt: 0, tag: 'pole' })?.sparks > 40, 'pole big: many sparks');
ok(classifyImpact({ speed: 5, vt: 0, tag: 'landing' })?.kind === 'landing', 'landing thump');
ok(classifyImpact({ speed: 5, vt: 0, tag: 'landing' })?.sparks === 0, 'landing no sparks');
{
  const a = classifyImpact({ speed: 3, vt: 0, tag: 'pole' });
  const b = classifyImpact({ speed: 12, vt: 0, tag: 'pole' });
  ok(b.gain > a.gain && b.shake > a.shake, 'gain/shake scale with impact');
  ok(b.gain <= 1 && b.shake <= CRASH_DEFAULTS.shakeAmp.big + 1e-9, 'gain/shake capped');
}

/* --- trigger: seed, fire, rate-limit, override, duck --- */
{
  const tr = createCrashTrigger();
  const feed = { impactSeq: 0, time: 0 };
  ok(tr.update(DT, feed).event === null, 'seed seq silent');
  feed.impactSeq = 1; Object.assign(feed,
    { impactSpeed: 4, impactVT: 0, impactTag: 'pole', impactX: 1, impactZ: 2, impactNX: -1, impactNZ: 0 });
  const ev = tr.update(DT, feed).event;
  ok(ev && ev.kind === 'thump' && ev.x === 1 && ev.nx === -1, 'thump fires with contact point');
  feed.impactSeq = 2; /* same-size hit 1 frame later: rate-limited */
  ok(tr.update(DT, feed).event === null, 'rapid second hit rate-limited');
  feed.impactSeq = 3; feed.impactSpeed = 14; /* much bigger: override */
  const big = tr.update(DT, feed);
  ok(big.event && big.event.kind === 'big', 'bigger hit overrides rate limit');
  ok(big.duck === CRASH_DEFAULTS.duckFactor, 'big hit ducks radio');
  let duckBack = 1;
  for (let t = 0; t < 1; t += DT) duckBack = tr.update(DT, feed).duck;
  ok(duckBack === 1, 'duck releases');
}

/* --- scrape loop state --- */
{
  const tr = createCrashTrigger();
  let out;
  for (let i = 0; i < 60; i++)
    out = tr.update(DT, { impactSeq: 0, time: i * DT,
      scrapeVT: 8, scrapeTag: 'railing', scrapeX: 5, scrapeZ: 6,
      scrapeNX: 0, scrapeNZ: -1, scrapeY: 1.6, scrapeTime: i * DT });
  ok(out.scrapeGain > 0.1, 'grinding scrape loop audible (' + out.scrapeGain.toFixed(2) + ')');
  ok(out.scrapePoint && out.scrapePoint.x === 5, 'scrape point tracked');
  /* contact ends: gain dies within scrapeFresh */
  for (let i = 60; i < 90; i++)
    out = tr.update(DT, { impactSeq: 0, time: i * DT,
      scrapeVT: 8, scrapeTag: 'railing', scrapeTime: 59 * DT });
  ok(out.scrapeGain === 0, 'scrape loop stops after contact ends');
  /* concrete grind: no metal scrape */
  const tr2 = createCrashTrigger();
  out = tr2.update(DT, { impactSeq: 0, time: 0, scrapeVT: 8,
    scrapeTag: 'concrete', scrapeTime: 0 });
  ok(out.scrapeGain === 0, 'concrete grind: no metal scrape loop');
  /* grind sparks accumulate ~rate */
  const tr3 = createCrashTrigger(); let sparks = 0;
  for (let i = 0; i < 60; i++)
    sparks += tr3.update(DT, { impactSeq: 0, time: i * DT,
      scrapeVT: 12, scrapeTag: 'pole', scrapeTime: i * DT }).grindSparks;
  ok(sparks > 10 && sparks < 40, 'grind sparks ~rate (' + sparks + '/s)');
}

/* --- shake decay --- */
{
  const sh = createCrashShake();
  sh.add(0.16);
  let peak = 0, late = 0;
  for (let t = 0; t < 0.5; t += DT) {
    const o = sh.offset(DT);
    peak = Math.max(peak, Math.hypot(o.x, o.y));
    if (t > 0.4) late = Math.max(late, o.amount);
  }
  ok(peak > 0.08 && peak < 0.24, 'big shake peak sane (' + peak.toFixed(3) + ' m)');
  ok(late < 0.01, 'shake decayed by 0.4 s (' + late.toFixed(4) + ')');
  const sh2 = createCrashShake(); sh2.add(0.02); sh2.offset(DT);
  sh2.add(0.16); /* bigger hit re-arms */
  ok(sh2.amplitude > 0.1, 'bigger hit re-arms shake');
}

/* --- sparks pool (THREE stub) --- */
{
  class V3 { constructor() { this.x = this.y = this.z = 0; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; } }
  const THREE = {
    Group: class { constructor() { this.children = []; }
      add(m) { this.children.push(m); } removeFromParent() {} },
    MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } dispose() {} },
    PlaneGeometry: class { dispose() {} },
    InstancedMesh: class { constructor(g, m, n) { this.material = m;
        this.geometry = g; this.count = 0; this.instanceMatrix = {};
        this.mats = new Array(n); }
      setMatrixAt(i, m) { this.mats[i] = m; }
      setColorAt() {} dispose() {} },
    Matrix4: class { compose(v, q, s) { this.v = v; this.s = s; } },
    Quaternion: class { copy() { return this; } multiply() { return this; }
      setFromAxisAngle() { return this; } },
    Vector3: V3,
    Color: class { setRGB(r, g, b) { this.r = r; return this; } },
    DoubleSide: 2, AdditiveBlending: 2, SRGBColorSpace: 'srgb'
  };
  let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sparks = createCrashSparks({ THREE, random: rng });
  const n = sparks.burst({ x: 0, y: 1.6, z: 0, nx: -1, nz: 0, count: 90, intensity: 1 });
  ok(n === 90, 'burst spawns requested count');
  const cam = { quaternion: new THREE.Quaternion() };
  sparks.update(DT, cam);
  ok(sparks.aliveCount() > 60, 'sparks alive after spawn (' + sparks.aliveCount() + ')');
  for (let t = 0; t < 1.2; t += DT) sparks.update(DT, cam);
  ok(sparks.aliveCount() === 0, 'sparks all die < 1.2 s');
  ok(sparkSpeed(1, () => 1) > sparkSpeed(0, () => 0), 'spark speed scales');
}

/* --- physics feed: drive into a pole, impact + scrape fields --- */
{
  const ground = { sample: (x, z, y, out) => {
    out = out || {}; out.y = 0; out.gradX = 0; out.gradZ = 0;
    out.grip = 1; out.drag = 0; out.rough = 0; out.surface = 'road';
    return out; } };
  const world = createCollisionWorld();
  world.add({ kind: 'circle', tag: 'pole', x: 14, z: 0, r: 0.25, y0: 0, y1: 6, step: 0 });
  /* long railing box along x at z=3 for the grind check */
  world.add({ kind: 'box', tag: 'railing', x: 0, z: 3.2, ha: 30, hb: 0.15,
    ax: 1, az: 0, bx: 0, bz: 1, y0: 0, y1: 1.1, step: 0 });
  const phys = createVehiclePhysics({ ground,
    spawn: { x: 0, z: 0, heading: Math.PI / 2 } });
  phys.setWorld(world);
  phys.reset();
  const inp = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  let sawImpact = null;
  for (let t = 0; t < 6 && !sawImpact; t += DT) {
    phys.step(DT, inp);
    if (phys.state.impactSeq > 0 && phys.state.impactSpeed > 2)
      sawImpact = { ...phys.state };
  }
  ok(!!sawImpact, 'pole hit recorded in impact feed');
  ok(sawImpact && sawImpact.impactTag === 'pole', 'impact tag = pole');
  ok(sawImpact && Math.abs(sawImpact.impactX - 14) < 2.5,
    'contact point near pole (x=' + (sawImpact && sawImpact.impactX.toFixed(1)) + ')');
  const cls = sawImpact && classifyImpact({ speed: sawImpact.impactSpeed,
    vt: sawImpact.impactVT, tag: sawImpact.impactTag, step: sawImpact.impactStep });
  ok(cls && (cls.kind === 'thump' || cls.kind === 'big') && cls.sparks > 0,
    'pole hit classifies thump/big with sparks (' + (cls && cls.kind) +
    ' @ ' + (sawImpact && sawImpact.impactSpeed.toFixed(1)) + ' m/s)');
}

console.log(`crashFx: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
