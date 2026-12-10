// Run: node tests/partMaterials.test.mjs
import assert from 'node:assert';
import {
  classifyPart, applyPartMaterials, setStreetLightsOn, getStreetLightsOn,
  PART_MATERIAL_TABLE, MATERIAL_KEYS,
} from '../js/systems/partMaterials.js';

// Classification: raw glTF node names, plain names, integrator renames.
assert.equal(classifyPart('Road__2773494_LOD0_local_Lane_0_15'), 'Lane');
assert.equal(classifyPart('Road__2773494_LOD0_Material.001_0_9'), 'Material.001');
assert.equal(classifyPart('Road__2773494_LOD0_TrafficLights_White_0_14'), 'TrafficLights_White');
assert.equal(classifyPart('Road__2773494_LOD0_local_Pavement_Side_0_6'), 'Pavement_Side');
assert.equal(classifyPart('Detail'), 'Detail');
assert.equal(classifyPart('LaneMarking'), 'LaneMarking');
assert.equal(classifyPart('SomethingNew'), null);

// The two bug fixes, pinned:
assert.equal(PART_MATERIAL_TABLE.Lane.key, 'asphalt', 'intersection pads = asphalt, not grey marking');
assert.equal(PART_MATERIAL_TABLE['Material.001'].key, 'poleMetal', 'poles = flat metal, no atlas');
assert.equal(PART_MATERIAL_TABLE.Detail.key, 'poleMetal');
assert.equal(PART_MATERIAL_TABLE.TrafficLights_White.key, 'lampLens');
assert.equal(PART_MATERIAL_TABLE.Crossing.key, 'markingWhite');
for (const e of Object.values(PART_MATERIAL_TABLE)) assert.ok(MATERIAL_KEYS.includes(e.key));

// Apply with a fake factory that lacks the optional keys.
const made = [];
const factory = (key) => {
  if (key === 'asphaltCenter' || key === 'lampLens') return null; // optional
  const m = { key, needsUpdate: false };
  made.push(m); return m;
};
class FakeMat { constructor(o) { Object.assign(this, o); this.color = { setHex(h) { this.hex = h; } }; } }
const THREE = { MeshStandardMaterial: FakeMat };
const mk = (name) => ({ name, mesh: { position: { y: 0 }, userData: {} } });
const parts = ['Lane', 'Crossing', 'Detail', 'TrafficLights_White', 'Asphalt_Middle', 'Mystery'].map(mk);
const { assigned, unknown } = applyPartMaterials(parts, factory, { THREE, warn: () => {} });
assert.equal(assigned.Lane, 'asphalt');
assert.equal(assigned.Asphalt_Middle, 'asphaltCenter'); // fell back to asphalt material
assert.equal(parts[4].mesh.material.key, 'asphalt');
assert.deepEqual(unknown, ['Mystery']);
assert.equal(parts[5].mesh.material.key, 'concrete'); // neutral, never atlas
// Lifts (Rev 24): Lane +0.025 world, Crossing +0.05 world, at
// modelScale 1.25. Pad was +0.10: a floating slab with a see-through
// gap under its edge at every junction (user-reported).
assert.ok(Math.abs(parts[0].mesh.position.y - 0.02) < 1e-9);
assert.ok(Math.abs(parts[1].mesh.position.y - 0.04) < 1e-9);
assert.equal(PART_MATERIAL_TABLE.LaneMarking.liftWorld, 0.025);
assert.equal(PART_MATERIAL_TABLE.Crossing.liftWorld, 0.05);
assert.equal(parts[1].mesh.material.polygonOffset, true);
// Rev 31: baked solid Crossing slabs hidden (striped ladder
// crosswalks are painted by laneMarkings instead); others visible.
assert.equal(PART_MATERIAL_TABLE.Crossing.hidden, true);
assert.equal(parts[1].mesh.visible, false, 'baked Crossing hidden');
assert.notEqual(parts[0].mesh.visible, false, 'pads stay visible');
// Re-applying does not double-lift.
applyPartMaterials(parts, factory, { THREE, warn: () => {} });
assert.ok(Math.abs(parts[0].mesh.position.y - 0.02) < 1e-9);

// Street-light emissive interface for the time cycle.
const lens = parts[3].mesh.material;
setStreetLightsOn(1);
assert.equal(getStreetLightsOn(), 1);
assert.ok(lens.emissiveIntensity > 2);
setStreetLightsOn(0);
assert.equal(lens.emissiveIntensity, 0);
setStreetLightsOn(5); // clamped
assert.equal(getStreetLightsOn(), 1);

// Polygon offset must not leak into a SHARED factory material:
// pad entry clones before offsetting, road entry stays clean.
const shared = { key: 'asphalt', needsUpdate: false,
  clone() { return { ...this, cloned: true }; } };
const parts2 = ['Asphalt', 'LaneMarking'].map(mk);
applyPartMaterials(parts2, () => shared, { THREE, warn: () => {} });
assert.equal(shared.polygonOffset, undefined, 'shared asphalt not offset');
assert.equal(parts2[1].mesh.material.cloned, true, 'pad material cloned');
assert.equal(parts2[1].mesh.material.polygonOffset, true);

console.log('partMaterials: all checks passed');
