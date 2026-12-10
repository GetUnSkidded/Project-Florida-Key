/* js/systems/importedMap.js — the imported road network.
   Loads the downloaded "City infrastructure base map" by
   Alphaland (Sketchfab), converted at FULL quality (user's
   gaming PC — no simplification): the green rectangular base
   plane deleted, world transforms baked, network centred at
   origin with the flat deck at y~0.
   REVISION 9: the model group — and ONLY the model — is scaled
   xMODEL_SCALE (1.25) and lifted +MODEL_LIFT (1.6 m).
   REVISION 11 (PBR + intersection/pole fix): the old per-part
   flat materials and the orphaned-PNG atlas assignment are
   DELETED entirely. Materials now come from:
   - js/systems/roadMaterials.js — ambientCG CC0 PBR sets
     (Asphalt 033 / Concrete 047A / Concrete 034 / Metal 027)
     with world-space box-projected UVs (the model's own UVs are
     a 0..1 atlas per part, unusable for tiling);
   - js/systems/partMaterials.js — the definitive part -> key
     table (Lane/LaneMarking intersection pads -> asphalt,
     Detail poles -> poleMetal with NO colour map so no atlas
     stripe can ever appear, TrafficLights lenses -> emissive
     lampHead driven by the time cycle).
   Intersection pads / crossings are lifted in GEOMETRY space
   (translate before meshes/indexes are built) so the visible
   deck, the raycast ground index and the colliders all agree —
   tyres rest on the pad you see.
   Depends on: js/core/config.js, js/systems/modelLoader.js,
   js/systems/roadMaterials.js, js/systems/partMaterials.js,
   js/systems/shadows.js, global THREE. */

import { loadGLB } from './modelLoader.js';
import { createRoadMaterials, applyWorldUVs, ROAD_MATERIAL_DEFS } from './roadMaterials.js';
import { applyPartMaterials, classifyPart, PART_MATERIAL_TABLE } from './partMaterials.js';
import { applyModelShadowPolicy } from './shadows.js';
import { MODEL_SCALE, MODEL_LIFT } from '../core/config.js';

/* Start the 61.7 MB texture download early (parallel with the
   model + sky). Materials exist immediately with tint fallbacks;
   maps swap in as they land. onProgress(done,total) feeds the
   loading overlay. */
export function startRoadMaterials(renderer,onProgress,anisotropy){
  return createRoadMaterials({renderer:renderer,onProgress:onProgress,
    anisotropy:anisotropy||16});
}

/* roadMaterials key for a partMaterials key (agent-4 table is
   authoritative for part -> key; two names differ by design). */
function factoryKey(key){
  if(key==='asphaltCenter')return 'asphalt';
  if(key==='lampLens')return 'lampHead';
  return key;
}

export async function createImportedMap(scene,roadMats,onProgress){
  var parts=await loadGLB('assets/map/part-',onProgress);
  var group=new THREE.Group();
  group.scale.setScalar(MODEL_SCALE);
  group.position.y=MODEL_LIFT;

  /* 1) Geometry-space lifts for pads/crossings (see header). */
  var partObjs=[];
  for(var i=0;i<parts.length;i++){
    var cls=classifyPart(parts[i].name);
    var entry=cls?PART_MATERIAL_TABLE[cls]:null;
    if(entry&&entry.liftWorld)
      parts[i].geometry.translate(0,entry.liftWorld/MODEL_SCALE,0);
    var mesh=new THREE.Mesh(parts[i].geometry,new THREE.MeshStandardMaterial());
    mesh.name=parts[i].name;
    mesh.userData.__partLiftApplied=true; /* lift already in geometry */
    partObjs.push({name:parts[i].name,mesh:mesh});
  }

  /* 2) Material assignment via the definitive table; the factory
     hands back roadMaterials instances (no atlas anywhere). */
  var mats=roadMats.materials;
  var res=applyPartMaterials(partObjs,function(key){
    var fk=factoryKey(key);
    return mats[fk]||null;
  },{modelScale:MODEL_SCALE,THREE:THREE});
  if(res.unknown.length)console.warn('importedMap: unknown parts -> concrete',res.unknown);

  /* 3) World-space UVs for every textured (non-flat) part, at the
     key's tile size. Flat paint/lens parts keep their geometry. */
  for(var j=0;j<partObjs.length;j++){
    var key=factoryKey(res.assigned[partObjs[j].name]||'concrete');
    var def=ROAD_MATERIAL_DEFS[key];
    if(def&&!def.flat)
      partObjs[j].mesh.geometry=applyWorldUVs(partObjs[j].mesh.geometry,
        {tileMetres:def.tileMetres,modelScale:MODEL_SCALE});
    applyModelShadowPolicy(partObjs[j].mesh,partObjs[j].name);
    group.add(partObjs[j].mesh);
  }
  scene.add(group);
  return {group:group,parts:parts};
}
