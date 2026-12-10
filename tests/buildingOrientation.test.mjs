/* Upside-down building regression (post-Rev 33 audit):
   - every instance transform: Y/Z scales positive, yaw-only,
     mirroring ONLY as an X-sign flag on MIRROR_OK meshes
   - the render path must never emit a negative-determinant
     instance matrix: buildingFill bakes mirroring into a
     mirrored geometry (mirrorGeometryData) whose winding +
     normals stay outward and whose roof normals stay +Y, and
     whose world placement equals the old negative-scale path
   - shipped GLB: base at minY=0, roof at maxY, sizes match
     MESH_DIMS, face winding agrees with vertex normals
   - grey prism roofs wind outward
   - ground contact: base at baseY+0.2, never floating
   Run: node tests/buildingOrientation.test.mjs */
import fs from 'fs';
globalThis.THREE = {
  Color: class { copy() { return this; } lerp() { return this; } },
  MeshStandardMaterial: class { constructor(o) { Object.assign(this, o || {}); } },
  Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } },
  BufferGeometry: class {
    setAttribute(n, a) { (this.attributes = this.attributes || {})[n] = a; }
    computeVertexNormals() {}
  },
  BufferAttribute: class { constructor(arr, item) { this.array = arr; this.itemSize = item; } }
};
const terrain = await import('../js/systems/terrain.js');
const { TRAFFIC_INTERSECTIONS } = await import('../js/data/trafficData.js');
const { generateBlockout } = await import('../js/systems/blockoutPlacement.js');
const { assignBuildings } = await import('../js/systems/buildingAssign.js');
const { mirrorGeometryData, uninvertGeometryData, INVERTED_MESH_KEYS } =
  await import('../js/systems/buildingFill.js');
const { prismGeometry } = await import('../js/systems/blockoutMesh.js');
const { MESH_DIMS, MIRROR_OK, BUILDING_PARTS, BUILDING_BYTES } =
  await import('../js/data/buildingData.js');

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('FAIL  ' + label + (extra !== undefined ? '  ' + extra : '')); }
}

/* ---------- instance transforms ---------- */
const gen = generateBlockout({
  distToRoad: terrain.distToRoad, deckAt: terrain.deckAt,
  terrainHeight: terrain.terrainHeight,
  intersections: TRAFFIC_INTERSECTIONS.map(r => ({ x: r[0], z: r[1] }))
});
const B = gen.buildings;
const { assignments, stats } = assignBuildings(B);
const byId = new Map(B.map(b => [b.id, b]));
let negY = 0, negZ = 0, negDetAfterFix = 0, mirrorBad = 0, mirrored = 0;
let badYaw = 0, badGround = 0, floaters = 0;
for (const a of assignments.values()) {
  if (a.sy <= 0) negY++;
  if (a.sz <= 0) negZ++;
  if (a.sx < 0) { mirrored++; if (!MIRROR_OK[a.key]) mirrorBad++; }
  /* the matrix buildingFill now composes uses |sx|: */
  if (Math.abs(a.sx) * a.sy * a.sz <= 0) negDetAfterFix++;
  if (!isFinite(a.angle)) badYaw++;
  const b = byId.get(a.id);
  if (Math.abs(a.y - (b.baseY + 0.2)) > 1e-6) badGround++;
  /* never floats: base at/below the lowest footprint corner
     (corner-sampled; blockout sink design is 0.25 m) */
  const fx = Math.sin(b.angle), fz = Math.cos(b.angle), rx = fz, rz = -fx;
  let lo = 1e9;
  for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const h = terrain.terrainHeight(
      b.x + rx * cx * b.w / 2 + fx * cz * b.d / 2,
      b.z + rz * cx * b.w / 2 + fz * cz * b.d / 2);
    lo = Math.min(lo, h);
  }
  if (a.y > lo + 0.01) floaters++;
}
ok(stats.filled === 738, '738 filled placements audited', stats.filled);
ok(negY === 0, 'all instance Y scales > 0 (never Y-mirrored)', negY);
ok(negZ === 0, 'all instance Z scales > 0', negZ);
ok(mirrored > 0 && mirrorBad === 0,
   'mirroring only as X-sign on MIRROR_OK meshes', mirrored + ' mirrored, ' + mirrorBad + ' bad');
ok(negDetAfterFix === 0,
   'render path determinant > 0 for every instance (|sx| + baked mirror geometry)');
ok(badYaw === 0, 'rotations yaw-only (single finite heading angle, no pitch/roll fields)');
ok(badGround === 0, 'every base at baseY + 0.2 sink', badGround);
ok(floaters === 0, 'no floating bases (base <= lowest footprint corner)', floaters);

/* ---------- mirrorGeometryData correctness ---------- */
function windAgree(pos, nor, idx) {
  let agree = 0, disagree = 0;
  for (let f = 0; f < idx.length; f += 3) {
    const a = idx[f] * 3, b = idx[f + 1] * 3, c = idx[f + 2] * 3;
    const gx = (pos[b + 1] - pos[a + 1]) * (pos[c + 2] - pos[a + 2]) - (pos[b + 2] - pos[a + 2]) * (pos[c + 1] - pos[a + 1]);
    const gy = (pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]);
    const gz = (pos[b] - pos[a]) * (pos[c + 1] - pos[a + 1]) - (pos[b + 1] - pos[a + 1]) * (pos[c] - pos[a]);
    const gl = Math.hypot(gx, gy, gz); if (gl < 1e-12) continue;
    const dot = (gx * (nor[a] + nor[b] + nor[c]) + gy * (nor[a + 1] + nor[b + 1] + nor[c + 1]) + gz * (nor[a + 2] + nor[b + 2] + nor[c + 2])) / (3 * gl);
    if (dot > 0.05) agree++; else if (dot < -0.05) disagree++;
  }
  return agree / (agree + disagree || 1);
}
/* single roof triangle facing +Y, wound upward (CCW from above) */
const roofPos = new Float32Array([-1, 2, -1, 0, 2, 1, 1, 2, -1]);
const roofNor = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
const roofIdx = new Uint16Array([0, 1, 2]);
const rm = mirrorGeometryData(roofPos, roofNor, null, roofIdx);
ok(rm.normal[1] === 1 && rm.normal[4] === 1 && rm.normal[7] === 1,
   'mirrored roof normal stays +Y (roof never becomes a floor)');
ok(rm.position[0] === 1 && rm.position[6] === -1,
   'mirrored positions negate X only');
ok(windAgree(rm.position, rm.normal, rm.index) === windAgree(roofPos, roofNor, roofIdx),
   'mirrored winding agreement preserved (winding reversed back)');
/* placement equivalence: old path R*S(-s)*p == new path R*S(s)*mirror(p)
   for a sample yaw + scale, checked on the roof triangle */
{
  const ang = 0.7, sx = 2.3, sy = 1.4, sz = 0.9;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  /* set comparison: transform both vertex sets, sort, compare */
  const xform = (P, s) => {
    const out = [];
    for (let vtx = 0; vtx < 3; vtx++) {
      const X = s * P[vtx * 3], Y = sy * P[vtx * 3 + 1], Z = sz * P[vtx * 3 + 2];
      out.push([X * ca + Z * sa, Y, -X * sa + Z * ca].map(n => n.toFixed(5)).join(','));
    }
    return out.sort().join('|');
  };
  ok(xform(roofPos, -sx) === xform(rm.position, sx),
     'mirrored-geometry + positive scale lands on identical world points as old negative scale');
}

/* ---------- shipped GLB orientation ---------- */
let buf = Buffer.concat(Array.from({ length: BUILDING_PARTS }, (_, p) =>
  fs.readFileSync('assets/buildings/buildings-' + p + '.bin')));
ok(buf.length === BUILDING_BYTES, 'GLB bytes match manifest', buf.length);
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
const binOff = 20 + jsonLen + 8;
const bin = buf.slice(binOff, binOff + buf.readUInt32LE(20 + jsonLen));
function accData(idx) {
  const a = json.accessors[idx], bv = json.bufferViews[a.bufferView];
  const compMap = { 5126: [Float32Array, 4], 5125: [Uint32Array, 4], 5123: [Uint16Array, 2], 5121: [Uint8Array, 1] };
  const [Arr, cs] = compMap[a.componentType];
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const start = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const slice = bin.slice(start, start + cs * n * a.count);
  return new Arr(slice.buffer, slice.byteOffset, a.count * n);
}
const agg = {};
let nodeXforms = 0;
for (const node of json.nodes) {
  if (node.rotation || node.scale || node.translation || node.matrix) nodeXforms++;
  const key = node.name.split('__')[0];
  const g = agg[key] = agg[key] || { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9], agree: 0, disagree: 0 };
  for (const prim of json.meshes[node.mesh].primitives) {
    const pa = json.accessors[prim.attributes.POSITION];
    for (let k = 0; k < 3; k++) {
      g.min[k] = Math.min(g.min[k], pa.min[k]); g.max[k] = Math.max(g.max[k], pa.max[k]);
    }
    const pos = accData(prim.attributes.POSITION), nor = accData(prim.attributes.NORMAL), idx = accData(prim.indices);
    for (let f = 0; f < idx.length; f += 3) {
      const a = idx[f] * 3, b = idx[f + 1] * 3, c = idx[f + 2] * 3;
      const gx = (pos[b + 1] - pos[a + 1]) * (pos[c + 2] - pos[a + 2]) - (pos[b + 2] - pos[a + 2]) * (pos[c + 1] - pos[a + 1]);
      const gy = (pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]);
      const gz = (pos[b] - pos[a]) * (pos[c + 1] - pos[a + 1]) - (pos[b + 1] - pos[a + 1]) * (pos[c] - pos[a]);
      const gl = Math.hypot(gx, gy, gz); if (gl < 1e-12) continue;
      const dot = (gx * (nor[a] + nor[b] + nor[c]) + gy * (nor[a + 1] + nor[b + 1] + nor[c + 1]) + gz * (nor[a + 2] + nor[b + 2] + nor[c + 2])) / (3 * gl);
      if (dot > 0.05) g.agree++; else if (dot < -0.05) g.disagree++;
    }
    /* mirrored variant of this exact prim must stay outward too */
    const mp = mirrorGeometryData(pos, nor, null, idx);
    const before = windAgree(pos, nor, idx), after = windAgree(mp.position, mp.normal, mp.index);
    if (Math.abs(before - after) > 0.002) g.mirrorDrift = (g.mirrorDrift || 0) + 1;
  }
}
ok(nodeXforms === 0, 'no GLB node transforms to ignore (0/57)', nodeXforms);
let badBase = 0, badSize = 0, badWind = 0, badMirror = 0;
for (const key of Object.keys(MESH_DIMS)) {
  const g = agg[key], m = MESH_DIMS[key];
  if (!g || Math.abs(g.min[1]) > 1e-4 || g.max[1] <= g.min[1]) badBase++;
  else if (Math.abs((g.max[0] - g.min[0]) - m[0]) > 0.01 ||
           Math.abs((g.max[2] - g.min[2]) - m[1]) > 0.01 ||
           Math.abs((g.max[1] - g.min[1]) - m[2]) > 0.01) badSize++;
  if (g && g.agree / (g.agree + g.disagree) < 0.98) badWind++;
  if (g && g.mirrorDrift) badMirror++;
}
ok(Object.keys(agg).length === 36, '36 distinct meshes in GLB', Object.keys(agg).length);
ok(badBase === 0, 'every mesh base at minY=0, roof at maxY (none baked upside down)', badBase);
ok(badSize === 0, 'every mesh bounds match MESH_DIMS', badSize);
ok(badWind === 0, 'every prim winding agrees with normals (>=0.98)', badWind);
ok(badMirror === 0, 'mirrored variants keep identical winding agreement on all prims', badMirror);


/* ---------- geometry-feature orientation (staging 100) ----------
   Bounds + winding-agreement cannot see a mesh baked
   inside-out (winding AND normals flipped together agree
   with each other). Feature checks that can: total signed
   volume (negative = inside-out shell), area-weighted
   radial normal direction, and UV-V vs height correlation
   on wall faces (positive = texture upside down). The
   chapel failed all three (vol -53.8, radial -0.05,
   UV corr +1.00) while passing every bounds check. */
{
  const feat = {};
  for (const node of json.nodes) {
    if (node.mesh === undefined || !node.name) continue;
    const key = node.name.split('__')[0];
    const f = feat[key] = feat[key] || { vol: 0, prims: [] };
    for (const prim of json.meshes[node.mesh].primitives) {
      const pos = accData(prim.attributes.POSITION);
      const nor = accData(prim.attributes.NORMAL);
      const uv = prim.attributes.TEXCOORD_0 !== undefined
        ? accData(prim.attributes.TEXCOORD_0) : null;
      const idx = accData(prim.indices);
      f.prims.push({ pos, nor, uv, idx });
    }
  }
  function metrics(prims) {
    let vol = 0, radial = 0, area = 0;
    let sy = 0, sv = 0, syy = 0, svv = 0, syv = 0, nn = 0;
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const p of prims) for (let i = 0; i < p.pos.length; i += 3)
      for (let k = 0; k < 3; k++) {
        mn[k] = Math.min(mn[k], p.pos[i + k]);
        mx[k] = Math.max(mx[k], p.pos[i + k]);
      }
    const ctr = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    for (const p of prims) {
      for (let t = 0; t < p.idx.length; t += 3) {
        const A = p.idx[t] * 3, B = p.idx[t + 1] * 3, C = p.idx[t + 2] * 3;
        const a = [p.pos[A], p.pos[A + 1], p.pos[A + 2]];
        const b = [p.pos[B], p.pos[B + 1], p.pos[B + 2]];
        const c = [p.pos[C], p.pos[C + 1], p.pos[C + 2]];
        vol += (a[0] * (b[1] * c[2] - b[2] * c[1])
              - a[1] * (b[0] * c[2] - b[2] * c[0])
              + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const g = [ab[1] * ac[2] - ab[2] * ac[1],
                   ab[2] * ac[0] - ab[0] * ac[2],
                   ab[0] * ac[1] - ab[1] * ac[0]];
        const gl = Math.hypot(g[0], g[1], g[2]); if (gl < 1e-12) continue;
        const ar = gl / 2;
        const rel = [(a[0] + b[0] + c[0]) / 3 - ctr[0],
                     ((a[1] + b[1] + c[1]) / 3 - ctr[1]) * 0.3,
                     (a[2] + b[2] + c[2]) / 3 - ctr[2]];
        const rl = Math.hypot(rel[0], rel[1], rel[2]) || 1;
        radial += ar * (g[0] * rel[0] + g[1] * rel[1] + g[2] * rel[2]) / (gl * rl);
        area += ar;
        if (p.uv && Math.abs(g[1]) / gl < 0.5) {
          for (const vi of [p.idx[t], p.idx[t + 1], p.idx[t + 2]]) {
            const y = p.pos[vi * 3 + 1], v = p.uv[vi * 2 + 1];
            sy += y; sv += v; syy += y * y; svv += v * v; syv += y * v; nn++;
          }
        }
      }
    }
    const corr = nn > 10
      ? (nn * syv - sy * sv) / Math.sqrt((nn * syy - sy * sy) * (nn * svv - sv * sv) || 1)
      : 0;
    return { vol, radial: radial / (area || 1), corr };
  }
  const invertedRaw = [];
  for (const key of Object.keys(feat)) {
    const m = metrics(feat[key].prims);
    feat[key].raw = m;
    if (m.vol < 0) invertedRaw.push(key);
  }
  ok(invertedRaw.length === 1 && invertedRaw[0] === 'chapel',
     'exactly one inside-out mesh in shipped GLB (signed volume < 0): chapel',
     invertedRaw.join(','));
  ok(Object.keys(INVERTED_MESH_KEYS).sort().join(',') === invertedRaw.sort().join(','),
     'INVERTED_MESH_KEYS covers exactly the inside-out meshes');
  ok(feat.chapel.raw.corr > 0.5,
     'chapel raw UV V runs with height (texture upside down)', feat.chapel.raw.corr.toFixed(2));
  const fixedPrims = feat.chapel.prims.map(p =>
    uninvertGeometryData(p.pos, p.nor, p.uv, p.idx));
  const fm = metrics(fixedPrims.map(d => ({
    pos: d.position, nor: d.normal, uv: d.uv, idx: d.index })));
  ok(fm.vol > 0, 'chapel corrected: signed volume positive (right-side out)', fm.vol.toFixed(1));
  ok(fm.radial > 0, 'chapel corrected: normals point outward (radial > 0)', fm.radial.toFixed(3));
  ok(fm.corr < -0.5, 'chapel corrected: UV V runs against height (texture upright)', fm.corr.toFixed(2));
  /* no other mesh may be texture-upside-down by the same
     feature check (atlas meshes sit near 0; tiled walls -1) */
  const uvBad = Object.keys(feat).filter(k =>
    k !== 'chapel' && feat[k].raw.corr > 0.5);
  ok(uvBad.length === 0, 'no other mesh has upside-down wall UVs (corr > 0.5)', uvBad.join(','));
}

/* ---------- grey prism roofs ---------- */
{
  const g = prismGeometry();
  const v = g.attributes.position.array;
  const C = [0, 1 / 3, 0];
  let inward = 0, tris = 0;
  for (let f = 0; f * 9 < v.length; f++, tris++) {
    const A = [v[f * 9], v[f * 9 + 1], v[f * 9 + 2]], Bp = [v[f * 9 + 3], v[f * 9 + 4], v[f * 9 + 5]], Cp = [v[f * 9 + 6], v[f * 9 + 7], v[f * 9 + 8]];
    const ab = [Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]], ac = [Cp[0] - A[0], Cp[1] - A[1], Cp[2] - A[2]];
    const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const fc = [(A[0] + Bp[0] + Cp[0]) / 3, (A[1] + Bp[1] + Cp[1]) / 3, (A[2] + Bp[2] + Cp[2]) / 3];
    const dot = n[0] * (fc[0] - C[0]) + n[1] * (fc[1] - C[1]) + n[2] * (fc[2] - C[2]);
    if (dot <= 0) inward++;
  }
  ok(tris === 8 && inward === 0, 'blockout prism roof: all 8 triangles wind outward', inward + ' inward');
}

console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
