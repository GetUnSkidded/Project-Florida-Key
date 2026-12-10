/* Depth of field (distance blur) unit tests.
   Run from staging root: node tests/depthOfField.test.mjs
   (imports resolve inside staging; at integration the same
   relative paths resolve inside the artifact tree.) */
import { DOF_DEFAULTS as D, dofBlurPxForSpeed, horizonFraction,
  groundFraction, dofMaskAlpha, dofMaskGradient, createDepthOfField }
  from '../js/systems/depthOfField.js';

let pass = 0, fail = 0;
function ok(cond, name){
  if (cond){ pass++; } else { fail++; console.log('FAIL:', name); }
}
function near(a, b, eps){ return Math.abs(a - b) <= (eps || 0.01); }
const DEG = Math.PI / 180;

/* --- Blur curve: cinematic base at rest, gentle speed rise --- */
ok(near(dofBlurPxForSpeed(0), D.restBlurPx), 'rest blur = base');
ok(near(dofBlurPxForSpeed(8), D.restBlurPx), 'no speed add below start');
ok(near(dofBlurPxForSpeed(24), D.maxBlurPx), 'full at 24 m/s (~50 mph)');
ok(near(dofBlurPxForSpeed(38), D.maxBlurPx), 'clamps above');
ok(near(dofBlurPxForSpeed(-24), D.maxBlurPx), 'reverse counts by |speed|');
ok(D.maxBlurPx <= 1.6, 'Rev23: max blur small (signals readable)');
ok(D.restBlurPx >= 0.4 && D.restBlurPx <= 1, 'Rev23: rest base subtle <1px');
ok(D.maxAlpha > 0.4 && D.maxAlpha < 0.8, 'Rev23: peak mask alpha capped');
let mono = true, prev = 0;
for (let s = 0; s <= 40; s += 0.5){
  const v = dofBlurPxForSpeed(s);
  if (v < prev - 1e-9) mono = false;
  prev = v;
}
ok(mono, 'blur monotonic in speed');
ok(dofBlurPxForSpeed(NaN) === D.restBlurPx, 'NaN speed -> rest blur');

/* --- Horizon projection --- */
ok(near(horizonFraction(0, 42), 0.5, 0.001), 'level camera horizon centre');
const hRest = horizonFraction(4.2 * DEG, 42);
ok(hRest > 0.27 && hRest < 0.34, 'rest horizon ~0.31: ' + hRest.toFixed(3));
const hSpeed = horizonFraction(3.9 * DEG, 56);
ok(hSpeed > hRest && hSpeed < 0.42,
  'wider FOV pushes horizon toward centre: ' + hSpeed.toFixed(3));
ok(horizonFraction(-10 * DEG, 42) > 0.5, 'nose-up horizon below centre');
ok(horizonFraction(80 * DEG, 42) >= -0.25, 'extreme pitch clamped');

/* --- Focus mapping in metres (Rev 23 design contract):
   ground sharp to ~200 m rest / ~100 m speed, 5 m signal
   heads at 100-200 m effective blur <0.5 px rest / <1 px
   speed, only true horizon (400 m+) softens.
   Rest: cam 1.18 m, pitch 3.8 deg, FOV 42 (Rev 20 camera).
   Speed: cam 1.30 m, pitch 3.6 deg, FOV 70. --- */
function alphaAtGround(dist, camH, pitchDeg, fov){
  const h = horizonFraction(pitchDeg * DEG, fov);
  return dofMaskAlpha(groundFraction(dist, camH, pitchDeg * DEG, fov), h);
}
function effPxAt(dist, heightM, camH, pitchDeg, fov, blurPx){
  /* screen fraction of a point heightM above ground */
  const elev = Math.atan2(heightM - camH, dist);
  const y = horizonFraction(pitchDeg * DEG + elev, fov);
  const h = horizonFraction(pitchDeg * DEG, fov);
  return dofMaskAlpha(y, h) * blurPx;
}
ok(alphaAtGround(50, 1.18, 3.8, 42) === 0, 'rest: 50 m ground sharp');
ok(alphaAtGround(100, 1.18, 3.8, 42) === 0, 'rest: 100 m ground sharp');
ok(alphaAtGround(200, 1.18, 3.8, 42) < 0.01, 'rest: 200 m ground ~sharp');
const a400 = alphaAtGround(400, 1.18, 3.8, 42);
ok(a400 > 0.2 && a400 <= D.maxAlpha, 'rest: 400 m horizon softening: ' + a400.toFixed(2));
ok(alphaAtGround(100, 1.30, 3.6, 70) === 0, 'speed: 100 m ground sharp');
const s200 = alphaAtGround(200, 1.30, 3.6, 70);
ok(s200 > 0 && s200 < 0.45, 'speed: 200 m entering ramp: ' + s200.toFixed(2));
/* Signal heads (5 m) — the user complaint. */
for (const d of [50, 100, 200]){
  ok(effPxAt(d, 5, 1.18, 3.8, 42, D.restBlurPx) < 0.5,
    'rest: signal ' + d + ' m eff blur <0.5px: ' +
    effPxAt(d, 5, 1.18, 3.8, 42, D.restBlurPx).toFixed(2));
  ok(effPxAt(d, 5, 1.30, 3.6, 70, D.maxBlurPx) < 1.0,
    'speed: signal ' + d + ' m eff blur <1px: ' +
    effPxAt(d, 5, 1.30, 3.6, 70, D.maxBlurPx).toFixed(2));
}
ok(effPxAt(800, 0, 1.18, 3.8, 42, D.restBlurPx) > 0.3,
  'rest: 800 m horizon still softens (DOF not deleted)');

/* --- Mask shape: sharp below, full at horizon, sky taper --- */
ok(dofMaskAlpha(1, hRest) === 0, 'frame bottom sharp (car/near road)');
ok(near(dofMaskAlpha(hRest, hRest), D.maxAlpha), 'horizon peak alpha capped');
ok(near(dofMaskAlpha(hRest - 0.01, hRest), D.maxAlpha), 'just above horizon peak');
const sky = dofMaskAlpha(0, hRest);
ok(sky > 0.05 && sky < 0.4, 'frame top tapered, not smeared: ' + sky.toFixed(2));
let rampMono = true, pa = -1;
for (let y = 1; y >= hRest; y -= 0.01){
  const a = dofMaskAlpha(y, hRest);
  if (a < pa - 1e-9) rampMono = false;
  pa = a;
}
ok(rampMono, 'mask alpha monotonic from road to horizon');

/* --- CSS gradient: monotonic stops, sane at extremes --- */
for (const h of [hRest, hSpeed, 0.5, 0.05, 0.9, -0.2, 1.2]){
  const g = dofMaskGradient(h);
  const pcts = [...g.matchAll(/([\d.]+)%/g)].map(m => parseFloat(m[1]));
  let sorted = pcts.length === 6;
  for (let i = 1; i < pcts.length; i++) if (pcts[i] < pcts[i - 1]) sorted = false;
  ok(sorted && g.startsWith('linear-gradient(to bottom'),
    'gradient stops monotonic h=' + h.toFixed(2));
}

/* --- Overlay lifecycle with a fake DOM --- */
function fakeDoc(){
  const els = [];
  globalThis.document = {
    body: { appendChild(el){ els.push(el); el.parentNode = this;
      this.removeChild = (c) => { els.splice(els.indexOf(c), 1); }; } },
    createElement(){ return { style: {}, setAttribute(){} }; }
  };
  return els;
}
const els = fakeDoc();
const dof = createDepthOfField();
ok(dof.update({ speed: 0, pitchRad: 4.2 * DEG, fovDeg: 42, active: true })
  === D.restBlurPx, 'update returns rest px');
ok(els.length === 1 && els[0].style.display === 'block', 'overlay shown');
ok(String(els[0].style.backdropFilter).includes('blur(0.70px)'),
  'backdrop blur applied: ' + els[0].style.backdropFilter);
ok(String(els[0].style.maskImage).includes('linear-gradient'),
  'horizon mask applied');
ok(els[0].style.zIndex === '4' || els[0].style.cssText.includes('z-index:4'),
  'z under motionBlur(5)/HUD');
const pxFast = dof.update({ speed: 24, pitchRad: 3.9 * DEG, fovDeg: 56, active: true });
ok(near(pxFast, D.maxBlurPx), 'speed px full');
ok(dof.update({ speed: 24, active: false }) === 0 &&
  els[0].style.display === 'none', 'inactive hides (top/orbit)');
dof.update({ speed: 0, pitchRad: 4.2 * DEG, fovDeg: 42, active: true });
dof.setEnabled(false);
ok(els[0].style.display === 'none' && !dof.isEnabled(), 'setEnabled(false) hides');
ok(dof.update({ speed: 30, active: true }) === 0, 'disabled stays off');
dof.setEnabled(true);
ok(dof.update({ speed: 30, pitchRad: 4 * DEG, fovDeg: 50, active: true }) > 0,
  're-enable works');
dof.dispose();
ok(els.length === 0 && dof.element() === null, 'dispose removes overlay');
delete globalThis.document;
const headless = createDepthOfField();
ok(headless.update({ speed: 10, pitchRad: 0.07, fovDeg: 42, active: true }) > 0,
  'no-DOM update is safe no-op');

console.log(`depthOfField: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
