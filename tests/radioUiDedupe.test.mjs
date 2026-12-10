// Radio UI must be ONE layer: the GTA strip. The station popup card that
// rendered on top of it (same top-centre anchor) was removed 2026-12-08.
// Run: node tests/radioUiDedupe.test.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const index = read('index.html');
const hud = read('js/ui/hud.js');
const main = read('js/main.js') + read('js/systems/radioWiring.js'); /* Rev18 split */
const css = read('assets/css/styles.css');

// The front/duplicate layer is gone everywhere.
for (const [name, src] of [['index.html', index], ['hud.js', hud], ['main.js', main], ['styles.css', css]]) {
  assert.ok(!src.includes('hud-station-card'), `${name}: station card markup/style must be gone`);
  assert.ok(!src.includes('hud-station-in'), `${name}: station card class must be gone`);
}
assert.ok(!hud.includes('showStation') && !hud.includes('hideStation'), 'hud.js: popup API removed');
assert.ok(!main.includes('hud.showStation'), 'main.js: must not call the removed popup');

// The single remaining layer: strip with logos + name + genre sub-line.
assert.ok(index.includes('id="hud-radio-strip"'), 'index.html: radio strip present');
assert.ok(index.includes('id="hud-radio-sub"'), 'index.html: genre sub-line inside strip');
assert.ok(hud.includes('setRadioStrip'), 'hud.js: setRadioStrip present');
assert.ok(hud.includes('radioSub'), 'hud.js: strip renders genre/bitrate sub-line');
assert.ok(main.includes('genre:s.genre') && main.includes('bitrate:s.bitrate'),
  'main.js: feeds genre/bitrate into the strip');
assert.ok(css.includes('#hud-radio-sub'), 'styles.css: sub-line styled');

// Radio-off shows the blank/off slot in the strip (staging 26, supersedes
// the Rev 13 hide-immediately behaviour): still exactly one radio layer.
assert.ok(main.includes("name:'Radio Off',off:true") && main.includes('index<0?slots.length-1:index'),
  'main.js: radio off shows blank/off slot in strip');
assert.ok(hud.includes('hud-radio-blank'), 'hud.js: blank disc rendered for off slot');

console.log('radioUiDedupe: all checks passing (single radio UI layer)');
