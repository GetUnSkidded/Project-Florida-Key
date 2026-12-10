// terrainMaterials.js — ambientCG PBR grass/sand for the procedural island.
//
// WHY LAYERED MESHES (not a splat shader): onBeforeCompile GLSL does not run
// on Three r186's WebGPURenderer node path. Plain MeshStandardMaterial does,
// identically on WebGPU + WebGL2. So the terrain is drawn as stacked layers
// sharing one position/normal/index buffer: opaque sand base, then wet-sand,
// dirt-grass and grass layers whose per-vertex RGBA colour carries macro
// tint (RGB) + splat alpha (A). Each layer gets world-space XZ UVs at its
// own metres-per-tile + rotation, so detail scale is true everywhere and
// the layers decorrelate. Alpha compositing blends albedo/normal/roughness
// approximately — visually gradual, which is what the beach->grass
// transition needs. Cost: terrain fragments shade up to 4x (alphaTest
// discards empty layer fragments); fine on a gaming PC, see quality:'low'.
//
// INTERFACE:
//   const terrain = createTerrainMaterials({ renderer, onProgress });
//   const group = applyTerrainPBR(terrainMesh, terrain.materials);
//   scene.add(group); terrainMesh.removeFromParent(); await terrain.ready;
// Positions are assumed world metres, Y-up (pass worldOffset/worldScale if
// the terrain geometry is local). Physics/height sampling is untouched —
// this only replaces the visible surface.

export const TERRAIN_TEXTURE_SETS = {
  grass: { // ambientCG Grass 004, CC0, lush dense short lawn
    assetId: 'Grass004', url: 'https://ambientcg.com/a/Grass004',
    maps: {
      color: { parts: ['grass/color.part-0.bin', 'grass/color.part-1.bin'] },
      normal: { parts: ['grass/normal.part-0.bin', 'grass/normal.part-1.bin'] },
      roughness: 'grass/roughness.jpg',
    },
  },
  sand: { // ambientCG Ground 101, CC0, fine near-white Florida beach sand
    assetId: 'Ground101', url: 'https://ambientcg.com/a/Ground101',
    maps: { color: 'sand/color.jpg', normal: 'sand/normal.jpg', roughness: 'sand/roughness.jpg' },
  },
  dirtGrass: { // ambientCG Ground 003, CC0, patchy dirt/sparse grass (1K: transition only)
    assetId: 'Ground003', url: 'https://ambientcg.com/a/Ground003',
    maps: { color: 'dirtGrass/color.jpg', normal: 'dirtGrass/normal.jpg', roughness: 'dirtGrass/roughness.jpg' },
  },
};

// tint RGB may exceed 1 (grass albedo is olive-dark; >1 lifts it lush).
export const TERRAIN_LAYER_DEFS = {
  sand:      { set: 'sand',      tileMetres: 5.0, rotation: 0.12,  tint: [1.03, 1.00, 0.94], normalScale: 0.55, roughness: 1.0,  envMapIntensity: 0.45, order: 0 },
  wetSand:   { set: 'sand',      tileMetres: 5.0, rotation: 0.12,  tint: [0.62, 0.57, 0.50], normalScale: 0.35, roughness: 0.38, envMapIntensity: 0.85, order: 1 },
  dirtGrass: { set: 'dirtGrass', tileMetres: 6.5, rotation: -0.53, tint: [1.06, 1.03, 0.90], normalScale: 0.80, roughness: 1.0,  envMapIntensity: 0.35, order: 2 },
  grass:     { set: 'grass',     tileMetres: 7.0, rotation: 0.37,  tint: [1.12, 1.30, 1.02], normalScale: 1.00, roughness: 1.0,  envMapIntensity: 0.35, order: 3 },
};
export const TERRAIN_LAYER_KEYS = Object.keys(TERRAIN_LAYER_DEFS);
const MAP_SLOTS = { color: 'map', normal: 'normalMap', roughness: 'roughnessMap' };

// Shared chunked-texture loader (same pattern as roadMaterials/sky/model):
// entries are a path string or {parts:[...]} reassembled byte-identical.
export async function loadPBRTexture(baseUrl, entry, { colorSpace = null, anisotropy = 8 } = {}) {
  const loader = new THREE.TextureLoader();
  let tex;
  if (typeof entry === 'string') {
    tex = await loader.loadAsync(baseUrl + entry);
  } else {
    const chunks = await Promise.all(entry.parts.map(async (p) => {
      const res = await fetch(baseUrl + p);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${p}`);
      return res.arrayBuffer();
    }));
    const url = URL.createObjectURL(new Blob(chunks, { type: 'image/jpeg' }));
    try { tex = await loader.loadAsync(url); } finally { URL.revokeObjectURL(url); }
  }
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.colorSpace = colorSpace ?? THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// --- deterministic value noise (macro variation + splat breakup) ---
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
export function fbm(x, z) {
  return valueNoise(x, z) * 0.55 + valueNoise(x * 2.13 + 7.3, z * 2.13 - 3.1) * 0.30
       + valueNoise(x * 4.41 - 2.7, z * 4.41 + 5.9) * 0.15;
}
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Layer alphas for one terrain vertex. y = world height (water at
// waterLevel), normalY = up-facing-ness (1 flat). Heights assume the
// current island: beach ~0-1.2 m, road plateau ~1.43 m, hills above.
// Optional roadDistance (metres) keeps grass from swallowing road edges:
// pass a function in applyTerrainPBR opts if the integrator has one.
export function terrainSplatWeights(x, y, z, normalY = 1, { waterLevel = 0, roadDistance = Infinity } = {}) {
  const h = y - waterLevel;
  const patch = fbm(x / 55, z / 55);            // ~55 m patches
  const detail = fbm(x / 13 + 31, z / 13 - 17); // ~13 m breakup
  const slope = clamp01((0.92 - normalY) / 0.35); // 0 flat -> 1 steep
  // Wet band hugging the waterline, feathered by noise so it isn't a contour line.
  const wetSand = (1 - smooth(0.35, 0.95, h + (detail - 0.5) * 0.35)) * (1 - slope * 0.6);
  // Grass takes over inland/above the beach; noise makes fingers of grass
  // reach down and sand pockets persist up high — gradual, not banded.
  let grass = smooth(1.35, 2.9, h + (patch - 0.5) * 1.5 + (detail - 0.5) * 0.55);
  grass *= 1 - slope * 0.75;                    // steep faces shed grass
  grass *= smooth(1.5, 7, roadDistance);        // verge next to asphalt
  // Dirt-grass fills the transition + steep patches, under the grass alpha.
  let dirtGrass = smooth(0.85, 1.7, h + (detail - 0.5) * 0.5) * (1 - grass);
  dirtGrass = Math.max(dirtGrass, slope * smooth(0.7, 1.6, h) * 0.85 * (1 - grass));
  dirtGrass *= 0.35 + 0.65 * smooth(0.5, 4, roadDistance);
  return { sand: 1, wetSand: clamp01(wetSand), dirtGrass: clamp01(dirtGrass), grass: clamp01(grass) };
}

// Macro tint multiplier per layer: low-frequency value/hue drift so the
// 5-7 m texture repeat never reads as a grid from top-down or the road.
export function terrainMacroTint(key, x, z) {
  const n = fbm(x / 85 + key.length * 13.7, z / 85 - key.length * 7.1);
  const m = fbm(x / 23 - key.length * 3.3, z / 23 + key.length * 9.4);
  if (key === 'grass') return [0.82 + n * 0.36, 0.88 + m * 0.30, 0.78 + n * 0.30]; // lush <-> sun-bleached patches
  if (key === 'sand' || key === 'wetSand') { const v = 0.92 + n * 0.14; return [v, v * (0.98 + m * 0.04), v * (0.94 + m * 0.06)]; }
  const v = 0.85 + n * 0.30; return [v, v * (0.96 + m * 0.08), v * 0.92];
}

export function createTerrainMaterials({ baseUrl = 'assets/textures/', renderer = null, anisotropy = 16, onProgress = null, quality = 'high' } = {}) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? anisotropy;
  const aniso = Math.max(1, Math.min(quality === 'low' ? 4 : anisotropy, maxAniso));
  const materials = {};
  for (const [key, def] of Object.entries(TERRAIN_LAYER_DEFS)) {
    const mat = new THREE.MeshStandardMaterial({
      name: `terrain:${key}`,
      color: new THREE.Color(def.tint[0], def.tint[1], def.tint[2]),
      roughness: def.roughness, metalness: 0, envMapIntensity: def.envMapIntensity,
      vertexColors: true,
      transparent: def.order > 0, depthWrite: def.order === 0,
      alphaTest: def.order > 0 ? 0.004 : 0,
      polygonOffset: def.order > 0, polygonOffsetFactor: -def.order, polygonOffsetUnits: -def.order,
    });
    mat.normalScale.set(def.normalScale, def.normalScale);
    materials[key] = mat;
  }
  const jobs = []; let done = 0;
  const total = Object.values(TERRAIN_TEXTURE_SETS).reduce((n, s) => n + Object.keys(s.maps).length, 0);
  for (const [setName, set] of Object.entries(TERRAIN_TEXTURE_SETS)) {
    for (const [mapName, entry] of Object.entries(set.maps)) {
      jobs.push(loadPBRTexture(baseUrl, entry, {
        anisotropy: aniso,
        colorSpace: mapName === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace,
      }).then((tex) => {
        for (const [key, def] of Object.entries(TERRAIN_LAYER_DEFS)) {
          if (def.set !== setName) continue;
          materials[key][MAP_SLOTS[mapName]] = tex;
          materials[key].needsUpdate = true;
        }
      }).catch((err) => console.warn(`[terrainMaterials] ${set.assetId} ${mapName} failed, tint fallback kept:`, err))
        .finally(() => onProgress?.(++done, total)));
    }
  }
  const ready = Promise.allSettled(jobs).then(() => materials);
  const dispose = () => {
    const seen = new Set();
    for (const mat of Object.values(materials)) {
      for (const slot of Object.values(MAP_SLOTS)) if (mat[slot] && !seen.has(mat[slot])) { seen.add(mat[slot]); mat[slot].dispose(); }
      mat.dispose();
    }
  };
  return { materials, ready, dispose };
}

// Builds the layered terrain group from the existing terrain mesh.
// opts: waterLevel, worldOffset {x,y,z}, worldScale, roadDistanceAt(x,z),
// quality 'low' drops the dirt layer (3 layers) for weak GPUs.
export function applyTerrainPBR(mesh, materials, opts = {}) {
  const { waterLevel = 0, worldOffset = { x: 0, y: 0, z: 0 }, worldScale = 1, roadDistanceAt = null, quality = 'high' } = opts;
  const src = mesh.geometry;
  if (!src.attributes.normal) src.computeVertexNormals();
  const pos = src.attributes.position, nor = src.attributes.normal;
  const keys = TERRAIN_LAYER_KEYS.filter((k) => (quality !== 'low' || k !== 'dirtGrass') && (!opts.only || k === opts.only));
  const group = new THREE.Group();
  group.name = 'terrain-pbr';
  group.position.copy(mesh.position); group.quaternion.copy(mesh.quaternion); group.scale.copy(mesh.scale);
  for (const key of keys) {
    const def = TERRAIN_LAYER_DEFS[key];
    const uv = new Float32Array(pos.count * 2);
    const col = new Float32Array(pos.count * 4);
    const cos = Math.cos(def.rotation), sin = Math.sin(def.rotation);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) * worldScale + worldOffset.x;
      const y = pos.getY(i) * worldScale + worldOffset.y;
      const z = pos.getZ(i) * worldScale + worldOffset.z;
      uv[i * 2] = (x * cos - z * sin) / def.tileMetres;
      uv[i * 2 + 1] = (x * sin + z * cos) / def.tileMetres;
      const w = terrainSplatWeights(x, y, z, nor.getY(i), {
        waterLevel, roadDistance: roadDistanceAt ? roadDistanceAt(x, z) : Infinity,
      });
      const tint = terrainMacroTint(key, x, z);
      col.set([tint[0], tint[1], tint[2], w[key]], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', pos);       // shared, not copied
    geo.setAttribute('normal', nor);
    if (src.index) geo.setIndex(src.index);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.boundingSphere = src.boundingSphere ?? (src.computeBoundingSphere(), src.boundingSphere);
    const layer = new THREE.Mesh(geo, materials[key]);
    layer.name = `terrain:${key}`;
    layer.receiveShadow = true; layer.castShadow = false;
    layer.renderOrder = def.order;
    layer.matrixAutoUpdate = false;
    group.add(layer);
  }
  return group;
}
