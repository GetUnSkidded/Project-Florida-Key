// minimap.js — rounded-rectangle minimap, bottom-left.
// NORTH-UP (Rev 32, task 95; was heading-up GTA-style): the baked
// island stands still orientation-wise and only pans with the car,
// OpenStreetMap style; the player arrow rotates to heading. User:
// heading-up labels "look choppy... would look better if they
// stood still like how open street maps does it".
// Bake once from a sampler, then each frame is one transformed drawImage.
//
// Coordinate contract (integrator adapts vehicle state to this):
//   world x = east, world z = south (Three.js ground plane, -z = north)
//   headingRad = compass heading, 0 = north (-z), increasing clockwise
//     e.g. headingRad = Math.atan2(forward.x, -forward.z)
//
// Rev 30/32: street-name labels are drawn on the roads themselves
// by minimapLabels.js — a fixed world-space layout (OSM style),
// per-frame transform+cull only. The current street is fed via
// setCurrentStreetLabel (streetNameHud) / setCurrentStreet below
// and is subtly emphasised (bold pink, same size).

import { drawStreetLabels, setCurrentStreetLabel }
  from './minimapLabels.js';

export const MAP_COLOURS = {
  water: 'rgba(24, 62, 74, 0.72)',
  land: '#b9c4a4',
  sand: '#e3d3a8',
  road: '#f4f1e8',
  roadEdge: 'rgba(60,64,58,0.55)',
  route: '#f773a4', // GTA VI pink (f5stud docs: HUD colour 142)
  player: '#ffffff',
  playerEdge: 'rgba(10,14,18,0.85)',
  north: '#8ff0c8',
};

/* Rev 23: Google-Maps-style dark theme for night driving. The island
   is baked twice (day + night palettes, same sampler pass) and the
   night bake crossfades over the day bake by nightFactor, so dusk
   is a smooth blend, never a snap. Route pink / player arrow /
   north marker are drawn after the blend and stay readable in both. */
export const MAP_COLOURS_NIGHT = {
  water: 'rgba(10, 26, 40, 0.94)',
  land: '#1e2a22',
  sand: '#33302a',
  road: '#4a5766',
  roadEdge: 'rgba(8,12,16,0.6)',
  route: '#f773a4',
  player: '#ffffff',
  playerEdge: 'rgba(10,14,18,0.85)',
  north: '#8ff0c8',
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth01 = (v) => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };

/** Pure helper (tested): night factor 0..1 for a clock hour.
 *  Day until golden hour, blends in across dusk (18.6 -> 19.8,
 *  matching timeCycle's sunset/dusk keyframes), full dark through
 *  the night, blends out across dawn (5.2 -> 6.6). Start hour
 *  18:33 sunset reads ~0 (still day map), 20:04 night reads 1. */
export function nightFactorForHour(hour) {
  if (!Number.isFinite(hour)) return 0;
  const h = ((hour % 24) + 24) % 24;
  if (h >= 19.8 || h < 5.2) return 1;
  if (h > 18.6) return smooth01((h - 18.6) / 1.2);
  if (h >= 6.6) return 0;
  return 1 - smooth01((h - 5.2) / 1.4); /* dawn 5.2..6.6 */
}

/** Pure helper (tested): compass label for a heading in radians. */
export function compassLabel(headingRad) {
  const pts = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const deg = ((headingRad * 180) / Math.PI % 360 + 360) % 360;
  return pts[Math.round(deg / 45) % 8];
}

export function createMinimap(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const viewMetres = opts.viewMetres ?? 340; // world width shown across map
  let baked = null;      // offscreen day bake of the whole island
  let bakedNight = null; // same bake in the night palette (Rev 23)
  let nightFactor = 0;   // 0 day .. 1 night, crossfade weight
  let bounds = null;     // {minX, maxX, minZ, maxZ} the bake covers
  let route = null;      // [{x,z}, ...] pink route polyline, world coords
  let last = { x: 0, z: 0, headingRad: 0 };

  /**
   * Bake the island once.
   * sample(x, z) -> 0 water | 1 land | 2 sand | 3 road
   * Adapter examples are in INTEGRATION.md (road grid / ground sampler).
   */
  function makeBakeCanvas(b, resolution) {
    const c = document.createElement('canvas');
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    c.width = resolution;
    c.height = Math.max(64, Math.round(resolution * d / w));
    return c;
  }
  function soften(c) {
    // One translucent pass so cell steps read as coastline, not pixels.
    const g = c.getContext('2d');
    g.globalAlpha = 0.25;
    g.drawImage(c, -1, 0); g.drawImage(c, 1, 0);
    g.globalAlpha = 1;
  }
  const DAY_COLS = [MAP_COLOURS.water, MAP_COLOURS.land, MAP_COLOURS.sand, MAP_COLOURS.road];
  const NIGHT_COLS = [MAP_COLOURS_NIGHT.water, MAP_COLOURS_NIGHT.land,
    MAP_COLOURS_NIGHT.sand, MAP_COLOURS_NIGHT.road];

  function bake({ bounds: b, sample, resolution = 1024 }) {
    bounds = b;
    baked = makeBakeCanvas(b, resolution);
    bakedNight = makeBakeCanvas(b, resolution);
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    const g = baked.getContext('2d'), gn = bakedNight.getContext('2d');
    const step = 2; // px per sample cell in the bake; roads stay legible
    for (let py = 0; py < baked.height; py += step) {
      const z = b.minZ + (py / baked.height) * d;
      for (let px = 0; px < baked.width; px += step) {
        const x = b.minX + (px / baked.width) * w;
        const v = clamp(sample(x, z) | 0, 0, 3);
        g.fillStyle = DAY_COLS[v]; g.fillRect(px, py, step, step);
        gn.fillStyle = NIGHT_COLS[v]; gn.fillRect(px, py, step, step);
      }
    }
    soften(baked); soften(bakedNight);
    return baked;
  }

  /* Same bake, but yields every few rows so a big bake never blocks
     the main thread (boot/first paint). Returns a Promise. */
  async function bakeAsync({ bounds: b, sample, resolution = 1024, rowsPerChunk = 12 }) {
    bounds = b;
    baked = makeBakeCanvas(b, resolution);
    bakedNight = makeBakeCanvas(b, resolution);
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    const g = baked.getContext('2d'), gn = bakedNight.getContext('2d');
    const step = 2;
    for (let py = 0; py < baked.height; py += step) {
      const z = b.minZ + (py / baked.height) * d;
      for (let px = 0; px < baked.width; px += step) {
        const x = b.minX + (px / baked.width) * w;
        const v = clamp(sample(x, z) | 0, 0, 3);
        g.fillStyle = DAY_COLS[v]; g.fillRect(px, py, step, step);
        gn.fillStyle = NIGHT_COLS[v]; gn.fillRect(px, py, step, step);
      }
      if ((py / step) % rowsPerChunk === rowsPerChunk - 1) await new Promise((r) => setTimeout(r, 0));
    }
    soften(baked); soften(bakedNight);
    return baked;
  }

  /** Rev 23: 0 = day map, 1 = dark night map; in between crossfades. */
  function setNightFactor(f) {
    nightFactor = Number.isFinite(f) ? clamp(f, 0, 1) : 0;
    return nightFactor;
  }

  function setRoute(points) { route = points?.length > 1 ? points : null; }

  function worldToBake(x, z) {
    return [
      ((x - bounds.minX) / (bounds.maxX - bounds.minX)) * baked.width,
      ((z - bounds.minZ) / (bounds.maxZ - bounds.minZ)) * baked.height,
    ];
  }

  /** Call per frame (cheap) or on position change. */
  function update(x, z, headingRad) {
    last = { x, z, headingRad };
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    // Rounded-rect mask, GTA VI style.
    const r = Math.min(W, H) * 0.09;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(1, 1, W - 2, H - 2, r);
    ctx.clip();
    ctx.fillStyle = nightFactor > 0.5 ? MAP_COLOURS_NIGHT.water : MAP_COLOURS.water;
    ctx.fillRect(0, 0, W, H);

    if (baked && bounds) {
      const pxPerMetre = W / viewMetres;
      const bakePxPerMetre = baked.width / (bounds.maxX - bounds.minX);
      const scale = pxPerMetre / bakePxPerMetre;
      const [bx, bz] = worldToBake(x, z);
      ctx.translate(W / 2, H / 2);
      /* North-up: no rotation — the map stands still, only pans
         (subpixel) with position. The arrow rotates instead. */
      ctx.scale(scale, scale);
      ctx.translate(-bx, -bz);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(baked, 0, 0);
      if (bakedNight && nightFactor > 0) {
        ctx.globalAlpha = nightFactor;
        ctx.drawImage(bakedNight, 0, 0);
        ctx.globalAlpha = 1;
      }
      if (route) {
        ctx.strokeStyle = MAP_COLOURS.route;
        ctx.lineWidth = 5 / scale;
        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.beginPath();
        route.forEach((p, i) => {
          const [rx, rz] = worldToBake(p.x, p.z);
          i ? ctx.lineTo(rx, rz) : ctx.moveTo(rx, rz);
        });
        ctx.stroke();
        const [ex, ez] = worldToBake(route.at(-1).x, route.at(-1).z);
        ctx.fillStyle = MAP_COLOURS.route;
        ctx.beginPath(); ctx.arc(ex, ez, 7 / scale, 0, Math.PI * 2); ctx.fill();
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      /* Street labels on the roads, inside the rounded clip.
         Fixed in map space; heading plays no part. */
      drawStreetLabels(ctx, { x, z, W, H, pxPerMetre, nightFactor });
    }
    ctx.restore();

    // Border + north marker fixed at top-centre (north-up map).
    ctx.beginPath();
    ctx.roundRect(1, 1, W - 2, H - 2, r);
    ctx.strokeStyle = nightFactor > 0.5
      ? 'rgba(160,190,220,0.28)' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    const nx = W / 2, ny = 14;
    ctx.fillStyle = 'rgba(8,12,16,0.55)';
    ctx.beginPath(); ctx.arc(nx, ny, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = MAP_COLOURS.north;
    ctx.font = '700 12px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);

    // Player arrow, centre, rotated to compass heading (north-up
    // map: heading 0 = up/north, clockwise toward east).
    ctx.translate(W / 2, H / 2);
    ctx.rotate(headingRad);
    ctx.beginPath();
    ctx.moveTo(0, -11); ctx.lineTo(7.5, 9); ctx.lineTo(0, 4.5); ctx.lineTo(-7.5, 9);
    ctx.closePath();
    ctx.fillStyle = MAP_COLOURS.player;
    ctx.strokeStyle = MAP_COLOURS.playerEdge;
    ctx.lineWidth = 2;
    ctx.fill(); ctx.stroke();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** Resize backing store for devicePixelRatio; call on window resize. */
  function resize(cssW, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    update(last.x, last.z, last.headingRad);
  }

  return { bake, bakeAsync, setRoute, update, resize, setNightFactor,
    setCurrentStreet: setCurrentStreetLabel,
    getNightFactor: () => nightFactor };
}
