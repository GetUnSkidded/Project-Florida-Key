// roadMaterials.js — ambientCG PBR materials for the imported road model.
//
// WHY WORLD-SPACE UVs: the model's own UVs are a 0..1 atlas spread over each
// whole merged part (verified against the source glTF), so tiling a texture
// through them is impossible. Instead applyWorldUVs() rewrites the uv
// attribute from model-space position (box projection by dominant face axis),
// giving true metres-per-tile scale on every part. This works identically on
// the WebGPU and WebGL2 backends with plain MeshStandardMaterial — no custom
// shader / triplanar node graph needed.
//
// INTERFACE (agent 4 owns part classification; this module owns materials):
//   const { materials, ready } = createRoadMaterials({ renderer });
//   applyRoadMaterial(mesh, 'asphalt', materials);   // key from agent 4
//   await ready;                                     // textures settled
// Keys: asphalt, pavement, concrete, kerb, railingMetal, poleMetal,
//       markingWhite, markingYellow, crossingWhite, lampHead.
// Textures live under assets/textures/<set>/ (see INTEGRATION.md). Two normal
// maps exceed the host's single-file cap and ship as .part-N.bin chunks that
// are reassembled here, same pattern as the road model and HDRI sky.

export const ROAD_TEXTURE_SETS = {
  asphalt: { // ambientCG Asphalt 033, CC0, native tile 2.5 m
    assetId: 'Asphalt033', url: 'https://ambientcg.com/a/Asphalt033',
    maps: {
      color: 'asphalt/color.jpg',
      normal: { parts: ['asphalt/normal.part-0.bin', 'asphalt/normal.part-1.bin'] },
      roughness: 'asphalt/roughness.jpg',
      ao: 'asphalt/ao.jpg',
    },
  },
  pavement: { // ambientCG Concrete 047 A, CC0
    assetId: 'Concrete047A', url: 'https://ambientcg.com/a/Concrete047A',
    maps: {
      color: 'pavement/color.jpg',
      normal: { parts: ['pavement/normal.part-0.bin', 'pavement/normal.part-1.bin'] },
      roughness: 'pavement/roughness.jpg',
      ao: 'pavement/ao.jpg',
    },
  },
  concrete: { // ambientCG Concrete 034, CC0, native tile 1.1 x 0.55 m, no AO map in set
    assetId: 'Concrete034', url: 'https://ambientcg.com/a/Concrete034',
    maps: {
      color: 'concrete/color.jpg',
      normal: 'concrete/normal.jpg',
      roughness: 'concrete/roughness.jpg',
    },
  },
  metal: { // ambientCG Metal 027, CC0 (dark blue-black painted metal)
    assetId: 'Metal027', url: 'https://ambientcg.com/a/Metal027',
    maps: {
      color: 'metal/color.jpg',
      normal: 'metal/normal.jpg',
      roughness: 'metal/roughness.jpg',
      metalness: 'metal/metalness.jpg',
    },
  },
};

// tileMetres = world metres covered by one texture repeat (via UV scale).
// tint multiplies the colour map (and is the fallback colour if a map fails).
export const ROAD_MATERIAL_DEFS = {
  asphalt:      { set: 'asphalt',  tileMetres: 4.0, tint: 0xffffff, normalScale: 0.85, roughness: 1.0, metalness: 0.0, aoIntensity: 0.85, envMapIntensity: 0.55 },
  pavement:     { set: 'pavement', tileMetres: 3.6, tint: 0xf2ece0, normalScale: 0.7,  roughness: 1.0, metalness: 0.0, aoIntensity: 0.8,  envMapIntensity: 0.5 },
  concrete:     { set: 'concrete', tileMetres: 2.2, tint: 0xe8e4dc, normalScale: 0.5,  roughness: 1.0, metalness: 0.0, aoIntensity: 1.0,  envMapIntensity: 0.5 },
  kerb:         { set: 'concrete', tileMetres: 1.6, tint: 0xcfc8bb, normalScale: 0.45, roughness: 1.0, metalness: 0.0, aoIntensity: 1.0,  envMapIntensity: 0.5 },
  railingMetal: { set: 'metal',    tileMetres: 1.5, tint: 0xffffff, normalScale: 0.6,  roughness: 1.0, metalness: 1.0, aoIntensity: 1.0,  envMapIntensity: 1.0 },
  // Poles are light grey in the model, so reuse Metal 027's normal/roughness/
  // metalness only and take the base colour from the tint (no colour map =
  // no atlas stripes can ever appear on a pole).
  poleMetal:    { set: 'metal',    tileMetres: 1.2, tint: 0xa7b0b8, normalScale: 0.4,  roughness: 1.0, metalness: 0.9, aoIntensity: 1.0,  envMapIntensity: 0.9, useColorMap: false },
  markingWhite:  { flat: true, tileMetres: 1, tint: 0xf4f2ec, roughness: 0.55, metalness: 0.0, envMapIntensity: 0.6 },
  markingYellow: { flat: true, tileMetres: 1, tint: 0xe8b93c, roughness: 0.55, metalness: 0.0, envMapIntensity: 0.6 },
  crossingWhite: { flat: true, tileMetres: 1, tint: 0xeeece6, roughness: 0.6,  metalness: 0.0, envMapIntensity: 0.6 },
  lampHead:      { flat: true, tileMetres: 1, tint: 0x3a3f45, roughness: 0.4,  metalness: 0.6, envMapIntensity: 0.8, emissive: 0xffc37a, emissiveIntensity: 1.2 },
};
export const ROAD_MATERIAL_KEYS = Object.keys(ROAD_MATERIAL_DEFS);

const MAP_SLOTS = { color: 'map', normal: 'normalMap', roughness: 'roughnessMap', ao: 'aoMap', metalness: 'metalnessMap' };

function configureTexture(tex, mapName, anisotropy) {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.colorSpace = mapName === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (mapName === 'ao') tex.channel = 0; // share the world-space uv
  tex.needsUpdate = true;
  return tex;
}

async function loadMap(loader, baseUrl, entry) {
  if (typeof entry === 'string') return loader.loadAsync(baseUrl + entry);
  const chunks = await Promise.all(entry.parts.map(async (p) => {
    const res = await fetch(baseUrl + p);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${p}`);
    return res.arrayBuffer();
  }));
  const url = URL.createObjectURL(new Blob(chunks, { type: 'image/jpeg' }));
  try { return await loader.loadAsync(url); } finally { URL.revokeObjectURL(url); }
}

// Creates all materials immediately (tint-coloured, safe to render) and loads
// the PBR maps in the background; `ready` resolves when every map has settled
// (a failed map leaves the tint fallback and logs, never rejects).
export function createRoadMaterials({ baseUrl = 'assets/textures/', renderer = null, anisotropy = 16, onProgress = null } = {}) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? anisotropy;
  const aniso = Math.max(1, Math.min(anisotropy, maxAniso));
  const loader = new THREE.TextureLoader();
  const materials = {};
  for (const [key, def] of Object.entries(ROAD_MATERIAL_DEFS)) {
    materials[key] = new THREE.MeshStandardMaterial({
      name: `road:${key}`,
      color: def.tint,
      roughness: def.roughness,
      metalness: def.metalness,
      envMapIntensity: def.envMapIntensity,
      side: THREE.DoubleSide, // source model is double-sided (bridge underside)
      ...(def.flat ? { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 } : {}),
      ...(def.emissive ? { emissive: def.emissive, emissiveIntensity: def.emissiveIntensity } : {}),
    });
    if (def.normalScale) materials[key].normalScale.set(def.normalScale, def.normalScale);
    materials[key].aoMapIntensity = def.aoIntensity ?? 1;
  }

  const jobs = [];
  let done = 0;
  const total = Object.values(ROAD_TEXTURE_SETS).reduce((n, s) => n + Object.keys(s.maps).length, 0);
  for (const [setName, set] of Object.entries(ROAD_TEXTURE_SETS)) {
    for (const [mapName, entry] of Object.entries(set.maps)) {
      jobs.push(loadMap(loader, baseUrl, entry).then((tex) => {
        configureTexture(tex, mapName, aniso);
        for (const [key, def] of Object.entries(ROAD_MATERIAL_DEFS)) {
          if (def.set !== setName) continue;
          if (mapName === 'color' && def.useColorMap === false) continue;
          materials[key][MAP_SLOTS[mapName]] = tex;
          materials[key].needsUpdate = true;
        }
      }).catch((err) => console.warn(`[roadMaterials] ${set.assetId} ${mapName} failed, tint fallback kept:`, err))
        .finally(() => onProgress?.(++done, total)));
    }
  }
  const ready = Promise.allSettled(jobs).then(() => materials);
  const dispose = () => {
    const seen = new Set();
    for (const mat of Object.values(materials)) {
      for (const slot of Object.values(MAP_SLOTS)) {
        if (mat[slot] && !seen.has(mat[slot])) { seen.add(mat[slot]); mat[slot].dispose(); }
      }
      mat.dispose();
    }
  };
  return { materials, ready, dispose };
}

// Rewrites geometry uv from position (box projection). Positions are in
// model units; world metres = model units * modelScale (1.25 in game), so
// uv = projectedPosition * modelScale / tileMetres. If the integrator bakes
// the model transform into the geometry first, pass modelScale: 1.
// Returns the geometry to use (a non-indexed copy if the input was indexed —
// per-face axis choice needs split vertices). Caller replaces mesh.geometry.
export function applyWorldUVs(geometry, { tileMetres = 4, modelScale = 1.25, upAxis = 'y' } = {}) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const s = modelScale / tileMetres;
  const up = upAxis === 'z' ? 2 : 1;
  const ax = [0, 1, 2].filter((a) => a !== up); // ground-plane axes
  const p = (i, a) => pos.getComponent(i, a);
  for (let t = 0; t < pos.count; t += 3) {
    const ux = p(t + 1, 0) - p(t, 0), uy = p(t + 1, 1) - p(t, 1), uz = p(t + 1, 2) - p(t, 2);
    const vx = p(t + 2, 0) - p(t, 0), vy = p(t + 2, 1) - p(t, 1), vz = p(t + 2, 2) - p(t, 2);
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const dom = Math.abs(n[up]) >= Math.abs(n[ax[0]]) && Math.abs(n[up]) >= Math.abs(n[ax[1]])
      ? up : (Math.abs(n[ax[0]]) >= Math.abs(n[ax[1]]) ? ax[0] : ax[1]);
    const others = [0, 1, 2].filter((a) => a !== dom);
    // Keep v along the up axis on side faces so texture "up" stays up.
    const [uAxis, vAxis] = dom === up ? [ax[0], ax[1]] : [others.find((a) => a !== up), up];
    for (let k = 0; k < 3; k++) {
      uv[(t + k) * 2] = p(t + k, uAxis) * s;
      uv[(t + k) * 2 + 1] = p(t + k, vAxis) * s;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (geo.attributes.uv1) geo.deleteAttribute('uv1');
  return geo;
}

// Convenience: world-UV a mesh at its material key's tile size and assign.
export function applyRoadMaterial(mesh, key, materials, { modelScale = 1.25, upAxis = 'y' } = {}) {
  const def = ROAD_MATERIAL_DEFS[key];
  if (!def) throw new Error(`[roadMaterials] unknown material key "${key}" (have: ${ROAD_MATERIAL_KEYS.join(', ')})`);
  if (!def.flat) mesh.geometry = applyWorldUVs(mesh.geometry, { tileMetres: def.tileMetres, modelScale, upAxis });
  mesh.material = materials[key];
  return mesh;
}

// For the time-cycle system: drive lamp glow from dusk into night.
export function setLampIntensity(materials, intensity) {
  if (materials.lampHead) materials.lampHead.emissiveIntensity = intensity;
}
