// ocean.js — normal-mapped ocean with sun glint, fresnel sky tint and
// shoreline foam, driven by the time cycle.
//
// HOW: MeshPhysicalMaterial (plain standard-family material, so it runs on
// WebGPURenderer + WebGL2 with no custom shader). Two scrolling tileable
// normal layers: normalMap (broad swell, 18 m tile) + clearcoatNormalMap
// (fine chop, 7 m tile) — clearcoat gives the second specular layer that
// makes the sun-glint path sparkle. Fresnel comes from the physical
// material's env/specular response; setTimeOfDay() retints colour, opacity,
// roughness and env intensity so the same water reads blue at noon, pink
// at sunset, near-black with moon/street-light glints at night. The actual
// glint direction comes from the scene's directional sun/moon light, so it
// tracks the time cycle automatically. Transparency over the sand terrain
// gives shallow-water colour for free; a foam band mesh (built from the
// terrain height function) marks the shoreline.
//
// INTERFACE:
//   const ocean = createOcean({ renderer, heightAt: terrainHeightAt,
//                               foamBounds: {minX,maxX,minZ,maxZ} });
//   scene.add(ocean.group); await ocean.ready;
//   per frame: ocean.update(dt, tSeconds);
//   time cycle: ocean.setTimeOfDay({ sunElevationDeg, sunColor, skyColor });
// heightAt(x,z)->world height is optional; without it, no foam band.

import { loadPBRTexture, valueNoise } from './terrainMaterials.js';

export const OCEAN_TEXTURES = {
  normalA: 'water/normalA.jpg', // procedural tileable, CC0 (see manifest)
  normalB: 'water/normalB.jpg',
  foam: 'water/foam.jpg',
};
export const OCEAN_DEFAULTS = {
  size: 6000, waterLevel: 0,
  swellTileMetres: 18, chopTileMetres: 7,
  swellSpeed: [0.55, 0.22],   // m/s drift of each normal layer
  chopSpeed: [-0.85, 0.60],
  foamBand: [-0.38, 0.42],    // terrain heights (rel. water) that get foam
};

// Pure time-of-day -> water look. sunElevationDeg drives day/sunset/night
// blends; explicit sunColor/skyColor (hex) from the cycle override the
// built-in palette tints. Exported for tests + integrator tuning.
export function oceanLightingAt({ sunElevationDeg = 8, sunColor = null, skyColor = null } = {}) {
  const el = sunElevationDeg;
  const day = smoothstep(14, 34, el);
  const night = 1 - smoothstep(-7, 1.5, el);
  const sunset = Math.max(0, 1 - day - night);
  const mix3 = (a, b, c) => a.map((v, i) => v * day + b[i] * sunset + c[i] * night);
  // linear-ish RGB triples (converted through THREE.Color at apply time)
  const water = mix3([0.015, 0.23, 0.32], [0.10, 0.13, 0.22], [0.004, 0.016, 0.035]); // teal / dusk slate / near-black
  const skyTint = mix3([0.35, 0.62, 0.85], [0.98, 0.55, 0.52], [0.05, 0.08, 0.16]);  // blue / pink / moonlit
  return {
    day, sunset, night, water, skyTint,
    opacity: 0.80 + sunset * 0.06 + night * 0.10,       // shallows show sand by day
    roughness: 0.16 - sunset * 0.05 + night * 0.05,      // tightest glint at sunset
    envMapIntensity: 0.85 + sunset * 0.55 - night * 0.45,
    clearcoatRoughness: 0.10 - sunset * 0.04 + night * 0.05,
    foamOpacity: 0.50 * day + 0.42 * sunset + 0.16 * night,
    sunColor, skyColor,
  };
}
function smoothstep(a, b, v) { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }


/* Async foam band: samples the height grid in row chunks, yielding to
   the event loop so boot/first-paint is never starved (the sync grid
   is ~156k height samples). Same output as buildFoamBand. */
export async function buildFoamBandAsync(heightAt, bounds, waterLevel = 0, cell = 4, rowsPerChunk = 20) {
  const nx = Math.max(2, Math.round((bounds.maxX - bounds.minX) / cell));
  const nz = Math.max(2, Math.round((bounds.maxZ - bounds.minZ) / cell));
  const heights = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      heights[j * (nx + 1) + i] = heightAt(bounds.minX + i * cell, bounds.minZ + j * cell) - waterLevel;
    }
    if (j % rowsPerChunk === rowsPerChunk - 1) await new Promise((r) => setTimeout(r, 0));
  }
  return buildFoamBand(heightAt, bounds, waterLevel, cell, heights);
}

export function createOcean({
  baseUrl = 'assets/textures/', renderer = null, anisotropy = 16, onProgress = null,
  size = OCEAN_DEFAULTS.size, waterLevel = OCEAN_DEFAULTS.waterLevel,
  heightAt = null, foamBounds = { minX: -680, maxX: 680, minZ: -920, maxZ: 920 },
  quality = 'high', foamAsync = false,
} = {}) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? anisotropy;
  const aniso = Math.max(1, Math.min(quality === 'low' ? 4 : anisotropy, maxAniso));
  const group = new THREE.Group(); group.name = 'ocean';

  const material = new THREE.MeshPhysicalMaterial({
    name: 'ocean:water',
    color: new THREE.Color(0.10, 0.13, 0.22),
    roughness: 0.12, metalness: 0,
    transparent: true, opacity: 0.86, depthWrite: false,
    envMapIntensity: 1.25,
    clearcoat: quality === 'low' ? 0 : 1, clearcoatRoughness: 0.07,
    side: THREE.DoubleSide, // visible from under the bridge / low camera
  });
  material.normalScale.set(0.55, 0.55);
  if (material.clearcoatNormalScale) material.clearcoatNormalScale.set(0.38, 0.38);

  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(geo, material);
  water.name = 'ocean:water';
  water.position.y = waterLevel;
  water.receiveShadow = true; // bridge shadow on water
  water.renderOrder = 10;
  group.add(water);

  // --- shoreline foam band from terrain heights ---
  let foam = null, foamMaterial = null;
  if (heightAt && quality !== 'low' && !foamAsync) {
    foam = buildFoamBand(heightAt, foamBounds, waterLevel);
    if (foam) {
      foamMaterial = new THREE.MeshBasicMaterial({
        name: 'ocean:foam', color: 0xfff6ec, transparent: true, opacity: 0.42,
        depthWrite: false, vertexColors: true,
      });
      foam.material = foamMaterial;
      foam.renderOrder = 11;
      group.add(foam);
    }
  }

  const textures = {};
  const jobs = []; let done = 0;
  const entries = Object.entries(OCEAN_TEXTURES);
  for (const [name, path] of entries) {
    jobs.push(loadPBRTexture(baseUrl, path, { anisotropy: aniso }).then((tex) => {
      textures[name] = tex;
      if (name === 'normalA') { tex.repeat.set(size / OCEAN_DEFAULTS.swellTileMetres, size / OCEAN_DEFAULTS.swellTileMetres); material.normalMap = tex; }
      if (name === 'normalB') { tex.repeat.set(size / OCEAN_DEFAULTS.chopTileMetres, size / OCEAN_DEFAULTS.chopTileMetres); material.clearcoatNormalMap = tex; }
      if (name === 'foam' && foamMaterial) { tex.repeat.set(1, 1); foamMaterial.alphaMap = tex; }
      material.needsUpdate = true; if (foamMaterial) foamMaterial.needsUpdate = true;
    }).catch((err) => console.warn(`[ocean] ${name} failed, flat water kept:`, err))
      .finally(() => onProgress?.(++done, entries.length)));
  }
  const ready = Promise.allSettled(jobs).then(() => group);

  let elapsed = 0;
  function update(dt, t = elapsed + dt) {
    elapsed = t;
    const a = textures.normalA, b = textures.normalB, f = textures.foam;
    if (a) { a.offset.x = (t * OCEAN_DEFAULTS.swellSpeed[0] / OCEAN_DEFAULTS.swellTileMetres) % 1; a.offset.y = (t * OCEAN_DEFAULTS.swellSpeed[1] / OCEAN_DEFAULTS.swellTileMetres) % 1; }
    if (b) { b.offset.x = (t * OCEAN_DEFAULTS.chopSpeed[0] / OCEAN_DEFAULTS.chopTileMetres) % 1; b.offset.y = (t * OCEAN_DEFAULTS.chopSpeed[1] / OCEAN_DEFAULTS.chopTileMetres) % 1; }
    if (f) { f.offset.x = (t * 0.008) % 1; f.offset.y = (t * 0.013) % 1; } // slow foam crawl
    // gentle swell breathing of the whole plane (keeps shoreline alive
    // without vertex waves); foam rides 3.5 cm above it.
    water.position.y = waterLevel + Math.sin(t * 0.45) * 0.045 + Math.sin(t * 0.23 + 1.7) * 0.03;
    if (foam) foam.position.y = water.position.y + 0.035;
  }

  // Time-cycle hook. Accepts the cycle's state-ish object; only
  // sunElevationDeg is required. Returns the applied look for logging.
  function setTimeOfDay(state = {}) {
    const look = oceanLightingAt(state);
    const waterCol = new THREE.Color(look.water[0], look.water[1], look.water[2]);
    const skyCol = state.skyColor != null ? new THREE.Color(state.skyColor)
      : new THREE.Color(look.skyTint[0], look.skyTint[1], look.skyTint[2]);
    // Fresnel tint approximation: blend sky colour into the water colour;
    // the physical material's specular/env response does the angle part.
    material.color.copy(waterCol).lerp(skyCol, 0.22 + look.sunset * 0.20);
    material.opacity = look.opacity;
    material.roughness = look.roughness;
    material.envMapIntensity = look.envMapIntensity;
    material.clearcoatRoughness = look.clearcoatRoughness;
    if (foamMaterial) {
      foamMaterial.opacity = look.foamOpacity;
      foamMaterial.color.copy(new THREE.Color(0xfff6ec)).lerp(skyCol, 0.35);
    }
    return look;
  }
  setTimeOfDay({ sunElevationDeg: 7.5 }); // game starts at sunset

  const dispose = () => {
    for (const tex of Object.values(textures)) tex.dispose();
    material.dispose(); geo.dispose();
    if (foam) { foam.geometry.dispose(); foamMaterial.dispose(); }
  };
  async function buildFoam() {
    if (foam || !heightAt || quality === 'low') return foam;
    const band = await buildFoamBandAsync(heightAt, foamBounds, waterLevel);
    if (!band) return null;
    foam = band;
    foamMaterial = new THREE.MeshBasicMaterial({
      name: 'ocean:foam', color: 0xfff6ec, transparent: true, opacity: 0.42,
      depthWrite: false, vertexColors: true,
    });
    if (textures.foam) { textures.foam.repeat.set(1, 1); foamMaterial.alphaMap = textures.foam; }
    foam.material = foamMaterial;
    foam.renderOrder = 11;
    group.add(foam);
    foamMaterial.needsUpdate = true;
    return foam;
  }

  return { group, water, foam, material, ready, update, setTimeOfDay, dispose, buildFoam };
}

// Grid band where terrain height crosses the waterline. Vertex alpha peaks
// at the waterline and feathers out; alphaMap lace breaks it up. Only band
// cells emit triangles, so cost is shoreline-length, not island area.
export function buildFoamBand(heightAt, bounds, waterLevel = 0, cell = 4, preHeights = null) {
  const [lo, hi] = OCEAN_DEFAULTS.foamBand;
  const nx = Math.max(2, Math.round((bounds.maxX - bounds.minX) / cell));
  const nz = Math.max(2, Math.round((bounds.maxZ - bounds.minZ) / cell));
  const heights = preHeights || new Float32Array((nx + 1) * (nz + 1));
  if (!preHeights) for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    heights[j * (nx + 1) + i] = heightAt(bounds.minX + i * cell, bounds.minZ + j * cell) - waterLevel;
  }
  const pos = [], col = [], uv = [], idx = [];
  const vertIndex = new Map();
  const vertex = (i, j) => {
    const k = j * (nx + 1) + i;
    if (vertIndex.has(k)) return vertIndex.get(k);
    const x = bounds.minX + i * cell, z = bounds.minZ + j * cell, h = heights[k];
    const a = Math.max(0, 1 - Math.abs(h - 0.02) / Math.max(hi, -lo));
    const lace = 0.55 + 0.45 * valueNoise(x / 9, z / 9);
    vertIndex.set(k, pos.length / 3);
    pos.push(x, 0, z); col.push(1, 1, 1, a * a * lace); uv.push(x / 6, z / 6);
    return vertIndex.get(k);
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const hs = [heights[j * (nx + 1) + i], heights[j * (nx + 1) + i + 1], heights[(j + 1) * (nx + 1) + i], heights[(j + 1) * (nx + 1) + i + 1]];
    if (Math.min(...hs) > hi || Math.max(...hs) < lo) continue; // cell outside band
    const a = vertex(i, j), b = vertex(i + 1, j), c = vertex(i, j + 1), d = vertex(i + 1, j + 1);
    idx.push(a, c, b, b, c, d);
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo);
  mesh.name = 'ocean:foam';
  mesh.position.y = waterLevel + 0.035;
  mesh.frustumCulled = false; // band spans the island; sphere test is useless
  return mesh;
}
