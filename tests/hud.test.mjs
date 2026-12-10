// Pure-helper + speedometer-removal tests: node tests/hud.test.mjs
// Rev30: user removed the speedometer ("for more sense of speed") —
// no MPH readout, gear number, or speed bar anywhere in markup, CSS,
// or HUD update code. Minimap, compass, clock, radio, toasts, and the
// handbrake chip (which lived inside the speed cluster) all stay.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import * as hudModule from '../js/ui/hud.js';
import { clamp01 } from '../js/ui/hud.js';
import { compassLabel } from '../js/ui/minimap.js';

assert.equal(clamp01(-1), 0);
assert.equal(clamp01(2), 1);
assert.equal(compassLabel(0), 'N');
assert.equal(compassLabel(Math.PI / 2), 'E');
assert.equal(compassLabel(Math.PI), 'S');
assert.equal(compassLabel(-Math.PI / 2), 'W');
assert.equal(compassLabel(Math.PI * 2), 'N');

// The mph helper is gone from the HUD module's exports.
assert.equal('mph' in hudModule, false, 'mph helper removed');

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const html = read('../index.html');
const css = read('../assets/css/styles.css');
const hudJs = read('../js/ui/hud.js');
const mainJs = read('../js/main.js');

// No speedometer markup, styling, or writes survive.
for (const dead of ['hud-speed', 'hud-gear', '>MPH<']) {
  assert.ok(!html.includes(dead), `index.html has no ${dead}`);
  assert.ok(!css.includes(dead), `styles.css has no ${dead}`);
}
for (const dead of ['hud-speed', 'hud-gear', 'shownSpeed', 'speedBar']) {
  assert.ok(!hudJs.includes(dead), `hud.js has no ${dead}`);
}
// main.js no longer feeds speed/gear into the HUD (engine audio keeps
// its own speedMs input — that is not the speedometer).
assert.ok(!/hud\.update\(\{[^}]*speedMs/.test(mainJs), 'main.js passes no speedMs to hud.update');
assert.ok(!/hud\.update\(\{[^}]*gear/.test(mainJs), 'main.js passes no gear to hud.update');

// Everything else in the HUD is still wired: minimap + handbrake chip
// bottom-left, compass, clock, radio strip, toasts, help overlay.
for (const kept of ['hud-minimap-canvas', 'hud-chip-handbrake', 'hud-compass-strip',
                    'id="clock"', 'hud-radio-strip', 'hud-toasts', 'hud-help']) {
  assert.ok(html.includes(kept), `index.html keeps ${kept}`);
}
assert.ok(css.includes('.hud-chip-on'), 'handbrake chip styling kept');
assert.ok(hudJs.includes("el.handbrake?.classList.toggle('hud-chip-on'"),
  'handbrake chip still updates per frame');
assert.ok(hudJs.includes('minimap.update(x, z, headingRad)'), 'minimap still updates');
assert.ok(hudJs.includes('updateCompass(headingRad)'), 'compass still updates');

console.log('hud helpers + speedometer removal: all checks passing');
