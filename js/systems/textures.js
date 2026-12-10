/* js/systems/textures.js — materials (REVISION 8, imported-map island).
   The imported glTF ships with effectively no materials (3 near-empty
   materials, orphaned textures), so every part of the road model gets
   a clean flat MeshStandardMaterial by part name here: dark asphalt,
   light pavement, white lane markings / crossings, grey concrete and
   bridge supports, metal railings, dark street-light furniture with a
   warm emissive tint. Terrain uses vertex colours (sand -> grass, see
   js/systems/terrain.js); the ocean is a single standard material.
   Depends on: global THREE. */

export var terrainMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0});
export var oceanMat=new THREE.MeshStandardMaterial({color:0x136a94,roughness:0.32,metalness:0.05,transparent:true,opacity:0.94});

export var MAP_MATS={
  Pavement:new THREE.MeshStandardMaterial({color:0xa3a8ab,roughness:0.95}),
  Asphalt:new THREE.MeshStandardMaterial({color:0x33373b,roughness:0.94}),
  AsphaltSide:new THREE.MeshStandardMaterial({color:0x2b2f33,roughness:0.94}),
  Detail:new THREE.MeshStandardMaterial({color:0x484d52,roughness:0.8,metalness:0.2}),
  TrafficLights:new THREE.MeshStandardMaterial({color:0x23282d,roughness:0.55,metalness:0.4,emissive:0xffca7a,emissiveIntensity:0.22}),
  LaneMarking:new THREE.MeshStandardMaterial({color:0xe9edf0,roughness:0.8}),
  Crossing:new THREE.MeshStandardMaterial({color:0xdfe4e7,roughness:0.85}),
  Railing:new THREE.MeshStandardMaterial({color:0x79828a,roughness:0.45,metalness:0.65}),
  BridgeSupport:new THREE.MeshStandardMaterial({color:0x8d9296,roughness:0.95}),
  Concrete:new THREE.MeshStandardMaterial({color:0xa9aeb1,roughness:0.95})
};
export var MAP_MAT_DEFAULT=new THREE.MeshStandardMaterial({color:0x6a7076,roughness:0.9});
/* Full-quality textured material for parts whose own texture was
   identified among the model's orphaned PNGs (embedded in the GLB
   at full resolution). White base colour so the texture reads true;
   TrafficLights keeps its warm emissive tint over its dark atlas. */
export function texturedMat(part,texture){
  var opts={map:texture,roughness:0.92,metalness:0.0};
  if(part==='TrafficLights'){opts.emissive=new THREE.Color(0xffca7a);opts.emissiveIntensity=0.18;opts.metalness=0.3;}
  if(part==='Detail')opts.metalness=0.15;
  return new THREE.MeshStandardMaterial(opts);
}
