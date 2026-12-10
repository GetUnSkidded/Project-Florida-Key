/* Minimap night theme (Rev 23): node tests/minimapNight.test.mjs */
import assert from 'node:assert';
import { nightFactorForHour, MAP_COLOURS, MAP_COLOURS_NIGHT }
  from '../js/ui/minimap.js';

/* Day hours: no darkening (day map unchanged). */
for (const h of [7.5, 12, 16, 18.2, 18.55])
  assert.equal(nightFactorForHour(h), 0, 'day at ' + h);
/* Sunset start 18:33 still essentially day. */
assert.ok(nightFactorForHour(18.55) < 0.05, 'sunset start day map');
/* Dusk blend monotonic, no snap. */
let prev = -1;
for (let h = 18.6; h <= 19.81; h += 0.1){
  const f = nightFactorForHour(h);
  assert.ok(f >= prev && f <= 1, 'dusk monotonic ' + h);
  prev = f;
}
assert.ok(nightFactorForHour(19.2) > 0.3 &&
  nightFactorForHour(19.2) < 0.7, 'mid-dusk blend');
/* Night full dark (user screenshot 20:04). */
for (const h of [19.8, 20.07, 23, 0, 3, 5.1])
  assert.equal(nightFactorForHour(h), 1, 'night at ' + h);
/* Dawn blends out. */
assert.ok(nightFactorForHour(5.9) > 0.2 &&
  nightFactorForHour(5.9) < 0.8, 'mid-dawn blend');
assert.equal(nightFactorForHour(6.6), 0, 'morning day');
assert.equal(nightFactorForHour(NaN), 0, 'NaN safe');
assert.equal(nightFactorForHour(24 + 23), 1, 'wraps');

/* Night palette is actually dark; roads/route/player readable. */
function lum(hex){
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) +
    0.114 * (n & 255)) / 255;
}
assert.ok(lum(MAP_COLOURS_NIGHT.land) < 0.25, 'night land dark');
assert.ok(lum(MAP_COLOURS_NIGHT.sand) < 0.3, 'night sand dark');
assert.ok(lum(MAP_COLOURS_NIGHT.road) > lum(MAP_COLOURS_NIGHT.land) + 0.08,
  'night roads lighter than land (readable)');
assert.ok(lum(MAP_COLOURS_NIGHT.road) < lum(MAP_COLOURS.road) - 0.3,
  'night roads much darker than day roads');
assert.equal(MAP_COLOURS_NIGHT.route, MAP_COLOURS.route, 'route pink kept');
assert.equal(MAP_COLOURS_NIGHT.player, '#ffffff', 'player arrow white');

console.log('minimapNight: all checks passing');
