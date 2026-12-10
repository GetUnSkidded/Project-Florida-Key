// partMaterials.js — definitive part -> material assignment for the imported
// Alphaland road model. Fixes: greyed-out intersections + white lane-line
// stripes on street-light poles. See INTEGRATION.md / DIAGNOSIS.md.
//
// Why this exists: the source glTF is a rip — 3 materials, no textures.
// The previous pass guessed orphan-PNG assignments by part name and got two
// wrong in a way that produced the reported symptoms:
//   * `Lane` is NOT lane markings. Top-down coverage analysis shows the
//     `Lane` geometry is exactly the intersection pads (one ~14x17 m pad at
//     every junction, nothing else). It was given a flat grey "marking"
//     material, so every intersection rendered as a flat grey patch.
//   * `Material.001` (renamed `Detail`) is the street-light poles: shafts,
//     arms and lamp housings. It was textured with the furniture atlas,
//     whose white lamp-lens/pedestrian patches land on the pole shafts
//     (1,410 shaft vertices sit inside the atlas white-patch UV rect, at
//     ~1 m above the deck) — the white bands on the poles.
//   * `TrafficLights_White` is ONLY the lamp lens/diffuser bits (100% of
//     its UVs inside the atlas white patch, 184 m^2 total, at arm height).
//     That is the separable emissive part; pole vs housing is not separable
//     (same mesh), so poles+arms+housings share one metal material.
//
// Interface with the PBR texture work (agent 2): this module owns part
// classification; the material factory owns textures. The factory is called
// as factory(key, opts) and must return a THREE material for each key in
// MATERIAL_KEYS (asphaltCenter / lampLens optional — fallbacks below).
// No part may ever receive a texture atlas: every key is a tiling PBR
// material or a flat PBR colour, so nothing can wear lane lines again.

/** Material keys the PBR factory (agent 2) must provide. */
export const MATERIAL_KEYS = [
  'asphalt',        // tiling PBR asphalt — roads AND intersection pads
  'asphaltCenter',  // optional: centre-strip variant (fallback: asphalt)
  'pavement',       // sidewalk paving
  'concrete',       // bridge supports / concrete structures
  'poleMetal',      // dark galvanized metal, NO map (poles/arms/housings)
  'railingMetal',   // galvanized railing metal, NO map
  'markingWhite',   // painted white marking (zebra crossings)
  'lampLens',       // optional: emissive lens (fallback: built here)
];

/**
 * Definitive part -> material-key table.
 * `liftWorld` raises the whole part mesh in world metres (see below).
 * `uvRepeatHint` is passed to the factory: source UVs are per-segment
 * 0..1 (u across, v along), so a tiling texture needs repeat to land at
 * a sane world scale; the factory may ignore it if it uses triplanar /
 * world-space mapping instead.
 */
export const PART_MATERIAL_TABLE = {
  // Road surfaces — all the same PBR asphalt so intersections match roads.
  Two_Lane:        { key: 'asphalt',       uvRepeatHint: [1, 8] }, // lane strips (main driving surface)
  Lane:            { key: 'asphalt',       uvRepeatHint: [3, 3], liftWorld: 0.025, polygonOffset: true }, // INTERSECTION PADS
  Asphalt_Side:    { key: 'asphalt',       uvRepeatHint: [1, 8] }, // shoulder / edge strips
  Asphalt_Middle:  { key: 'asphaltCenter', uvRepeatHint: [1, 8] }, // centre strip between lanes
  // Painted markings: zebra geometry sits coplanar with the intersection
  // pad, so lift it clear of the pad and polygon-offset it — no
  // z-fighting, reads as paint on asphalt.
  // REVISION 24 (intersection gaps): pad lift 0.10 -> 0.025 and crossing
  // 0.16 -> 0.05. The pad is a flat sheet with NO side faces, coplanar
  // with the lane asphalt in the model (both 1.595 world); lifting it
  // 0.10 made a floating slab at every junction — straight 10 cm step
  // edge with a see-through gap under it, which is exactly the "gaps
  // at all intersections" the user reported (staging 63 measured pad =
  // 74% of junction-disc area at 1.695 vs lane 1.595, shoulder 1.72).
  // 0.025 keeps z-fight clearance over the lane strips (plus polygon
  // offset on a cloned material, see materialFor) with a 2.5 cm lip
  // tyres barely register. Ground index / markings / patches all
  // sample the exact translated geometry, so they follow automatically.
  // Rev 31: baked Crossing = 260 solid 2.5x7.5 m slabs (pair per
  // leg) — the wide solid-white bands the user reported. Hidden;
  // laneMarkings paints narrower striped ladder crosswalks
  // instead. Geometry stays in parts (ground index already
  // excludes it, colliders never included it).
  Crossing:        { key: 'markingWhite',  liftWorld: 0.05, polygonOffset: true, hidden: true },
  // Sidewalks / structures.
  Pavement_Side:   { key: 'pavement',      uvRepeatHint: [1, 8] },
  Concrete:        { key: 'concrete',      uvRepeatHint: [2, 2] },
  BridgeSupport:   { key: 'concrete',      uvRepeatHint: [2, 2] },
  // Street furniture — flat metal, never an atlas.
  'Material.001':  { key: 'poleMetal' },   // pole shafts + arms + housings (5 split meshes)
  Detail:          { key: 'poleMetal' },   // integrator's rename of Material.001
  Railing:         { key: 'railingMetal' },
  // Lamp lenses only — the emissive part, driven by the time cycle.
  TrafficLights_White: { key: 'lampLens', emissive: true },
  // Aliases from the previous integration pass. `LaneMarking` was the
  // misnomer that caused the grey intersections if it renamed `Lane`;
  // map it to asphalt so the bug cannot come back under that name.
  LaneMarking:     { key: 'asphalt',       uvRepeatHint: [3, 3], liftWorld: 0.025, polygonOffset: true },
  // REVISION 11: the actual mesh names in the shipped GLB (the Rev 8
  // conversion renamed the source parts). Same table, game names:
  Asphalt:         { key: 'asphalt',       uvRepeatHint: [1, 8] }, // main driving surface (2 meshes)
  AsphaltSide:     { key: 'asphalt',       uvRepeatHint: [1, 8] }, // shoulder / edge strips
  Pavement:        { key: 'pavement',      uvRepeatHint: [1, 8] }, // sidewalks
  TrafficLights:   { key: 'lampLens', emissive: true }, // lens bits only (source TrafficLights_White)
};

const FALLBACK_CHAIN = { asphaltCenter: 'asphalt', lampLens: null };
const UNKNOWN_ENTRY = { key: 'concrete', unknown: true };

/**
 * Normalise a raw node/part name to a table key.
 * Handles: "Road__2773494_LOD0_local_Lane_0_15", "Road__..._Material.001_0_9",
 * plain "Lane", integrator renames ("Detail", "LaneMarking").
 */
export function classifyPart(rawName) {
  if (!rawName) return null;
  let name = String(rawName);
  name = name.replace(/^.*_LOD0_(local_)?/, ''); // strip Road__<id>_LOD0_local_
  name = name.replace(/_0_\d+$/, '');            // strip _0_<index> suffix
  if (PART_MATERIAL_TABLE[name]) return name;
  // Last resort: substring match for unexpected prefixes/suffixes.
  for (const key of Object.keys(PART_MATERIAL_TABLE)) {
    if (name.includes(key)) return key;
  }
  return null;
}

// --- Street-light emissive state (time-cycle interface) -------------------
// Agent 6 (time cycle) calls setStreetLightsOn(t) with t in [0,1]
// (0 = day/off, 1 = night/full). Safe to call before materials exist;
// the value is remembered and applied when the lens material registers.
let streetLightLevel = 0;
let lensMaterial = null;
const LENS_MAX_INTENSITY = 2.4; // warm sodium/LED glow at full night
const LENS_OFF_COLOR = 0x3a3f44; // unlit lens: dark grey glass

export function setStreetLightsOn(level01) {
  streetLightLevel = Math.min(1, Math.max(0, Number(level01) || 0));
  if (lensMaterial) applyLensLevel(lensMaterial);
  return streetLightLevel;
}
export function getStreetLightsOn() { return streetLightLevel; }

function applyLensLevel(mat) {
  if ('emissiveIntensity' in mat) mat.emissiveIntensity = streetLightLevel * LENS_MAX_INTENSITY;
  if (mat.color && mat.color.setHex) {
    // Slight warm tint as lights come on, even before bloom/emissive reads.
    mat.color.setHex(streetLightLevel > 0.02 ? 0xffd9a0 : LENS_OFF_COLOR);
  }
  // Rev31 (90): NO mat.needsUpdate here. This runs every frame via
  // timeCycle; emissiveIntensity/color are uniforms, and bumping
  // material.version per frame forces program re-evaluation /
  // pipeline churn in the WebGPU renderer — stacking cost that
  // showed up as look-direction hitches after long sessions.
}

function buildLensMaterial(THREE) {
  const mat = new THREE.MeshStandardMaterial({
    color: LENS_OFF_COLOR,
    emissive: 0xffb36b, // warm street-light glow, matches sunset palette
    emissiveIntensity: 0,
    roughness: 0.35,
    metalness: 0.0,
  });
  applyLensLevel(mat);
  return mat;
}

/**
 * Assign materials to every imported part.
 *
 * @param {Array<{name:string, mesh:object}>} parts  from importedMap
 * @param {(key:string, opts:object)=>object|null} materialFactory
 *        agent 2's PBR factory; return null/undefined for optional keys
 * @param {object} [opts]
 * @param {object} [opts.THREE]  global THREE (only needed for lens fallback)
 * @param {number} [opts.modelScale=1.25]  scale of the group the part
 *        meshes live in, so liftWorld offsets land in world metres
 * @param {(msg:string)=>void} [opts.warn]
 * @returns {{assigned:Object<string,string>, unknown:string[]}}
 */
export function applyPartMaterials(parts, materialFactory, opts = {}) {
  const THREE = opts.THREE || globalThis.THREE;
  const modelScale = opts.modelScale || 1.25;
  const warn = opts.warn || ((m) => console.warn(m));
  const cache = new Map(); // one material instance per key+repeat
  const assigned = {};
  const unknown = [];

  const materialFor = (entry) => {
    const cacheKey = entry.key + '|' + (entry.uvRepeatHint || []).join('x');
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    let mat = materialFactory ? materialFactory(entry.key, { uvRepeatHint: entry.uvRepeatHint }) : null;
    if (!mat && FALLBACK_CHAIN[entry.key]) {
      mat = materialFactory(FALLBACK_CHAIN[entry.key], { uvRepeatHint: entry.uvRepeatHint });
    }
    if (!mat && entry.key === 'lampLens' && THREE) mat = buildLensMaterial(THREE);
    if (!mat) throw new Error(`partMaterials: factory returned no material for key "${entry.key}"`);
    if (entry.polygonOffset) {
      // Clone before mutating: the factory may hand back a SHARED
      // instance (roadMaterials asphalt is shared by roads + pads);
      // polygon-offsetting it would offset every road in the game.
      if (mat.clone) mat = mat.clone();
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      mat.polygonOffsetUnits = -2;
    }
    if (entry.emissive) { lensMaterial = mat; applyLensLevel(mat); }
    cache.set(cacheKey, mat);
    return mat;
  };

  for (const part of parts || []) {
    const cls = classifyPart(part.name);
    const entry = cls ? PART_MATERIAL_TABLE[cls] : UNKNOWN_ENTRY;
    if (!cls) {
      unknown.push(part.name);
      warn(`partMaterials: unknown part "${part.name}" -> neutral concrete (never atlas)`);
    }
    part.mesh.material = materialFor(entry);
    if (entry.hidden) part.mesh.visible = false;
    part.mesh.name = part.name; // shadows/collision policies key off name
    if (entry.liftWorld) {
      // Part meshes sit inside the scaled model group; divide so the
      // lift is in world metres. Idempotent-ish: only lift once.
      if (!part.mesh.userData.__partLiftApplied) {
        part.mesh.position.y += entry.liftWorld / modelScale;
        part.mesh.userData.__partLiftApplied = true;
      }
    }
    assigned[part.name] = entry.key;
  }
  return { assigned, unknown };
}
