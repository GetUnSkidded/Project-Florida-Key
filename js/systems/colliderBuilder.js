/* js/systems/colliderBuilder.js — extract simplified colliders
   from the imported model's merged-by-type parts, once, at load.
   The model has no per-object nodes (16 meshes, ~504k triangles),
   so colliders are derived from geometry occupancy per part type:
   - TrafficLights/Detail: vertical-column analysis. A pole fills
     one XZ column over metres of height; a lamp arm fills its
     columns only near the top. Tall continuous columns from near
     the deck become circle colliders; arms never block the car.
   - Railing/BridgeSupport/Concrete/Detail: XZ occupancy grid;
     cells with real vertical extent (wall/pier/barrier, not flat
     slab) merge into thin boxes with true y0..y1, so bridge
     railings block on the bridge, not the road underneath.
   - Pavement: boundary cells of the sidewalk occupancy become
     kerb colliders with a step height (mount slowly, deflect at
     speed; driveway crossings have no boundary and stay open).
   - Asphalt/LaneMarking/Crossing: ground only, no colliders.
   Sampling = vertices + edge points + interior lattice (+ grid
   rasterisation of pavement tops), robust for dense furniture
   and huge low-tessellation pier faces. Generator-based so the
   async wrapper can yield to the loading overlay. Input is
   modelLoader.js output [{name,geometry}] in MODEL space;
   opts.scale/lift map to world. Depends on: collision.js only. */
import { createCollisionWorld } from './collision.js';
import { BUILDER_DEFAULTS } from './colliderClassify.js';
import { sampleColliderGrids } from './colliderSampling.js';
import { emitColliders } from './colliderEmission.js';
export { BUILDER_DEFAULTS, classifyPart } from './colliderClassify.js';
function* extract(parts,o,stats){
  var grids=yield* sampleColliderGrids(parts,o,stats);
  return yield* emitColliders(grids,o,stats);
}
function prepare(parts,opts){
  var o={},k;
  for(k in BUILDER_DEFAULTS)o[k]=BUILDER_DEFAULTS[k];
  if(opts)for(k in opts)o[k]=opts[k];
  var stats={parts:[],unknownParts:[],samples:0,colliders:0,byTag:{}};
  return {gen:extract(parts,o,stats),stats:stats};
}
export function buildColliders(parts,opts){
  var p=prepare(parts,opts),step;
  do{step=p.gen.next();}while(!step.done);
  var world=createCollisionWorld(opts&&opts.world);
  world.addAll(step.value);
  return {world:world,colliders:step.value,stats:p.stats};
}
export async function buildCollidersAsync(parts,opts,onProgress){
  var p=prepare(parts,opts),step;
  do{
    step=p.gen.next();
    if(!step.done){
      if(onProgress)onProgress(step.value.frac,step.value.phase);
      await new Promise(function(r){setTimeout(r,0);});
    }
  }while(!step.done);
  var world=createCollisionWorld(opts&&opts.world);
  world.addAll(step.value);
  return {world:world,colliders:step.value,stats:p.stats};
}
