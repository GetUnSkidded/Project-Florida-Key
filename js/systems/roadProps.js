/* js/systems/roadProps.js — small road-kit props + deterministic
   prop scatter + pothole groups (Step 8).
   Moved verbatim from the inline script in index.html: the prop
   constructors manhole / stormDrain / pothole (same geometries,
   sizes, y-offsets, materials and rotations) and the deterministic
   scatter that places them along the five band roads — same seed
   (mulberry(4242) as srng, created at the same point in the build),
   same loop order, strides, thresholds and offset formulas, so
   every manhole, drain and pothole lands in exactly the same spot
   as the former inline build. pothole() still draws its rotation
   from the shared rng (js/core/noise.js) at the same call points.
   Plumbing (the only changes): manhole / stormDrain take the target
   group as a first parameter instead of closing over the inline
   roadGroup global, and the scatter lives behind
   scatterRoadProps(roadGroup), which creates potholeGroup /
   potholeGroup2, adds them to roadGroup, fills them, and returns
   them.
   'preset:changed' subscriber (moved here in this step): the
   pothole-visibility toggle — potholeGroup.visible = (k!=='A') —
   was a second subscriber inline since Step 5/6 because
   potholeGroup lived inline. It is registered here, inside
   scatterRoadProps, at the end of the road build. Registration
   order is preserved: terrain's recolour subscriber registers
   earlier (inside createTerrain, called before createRoads in the
   boot script) and this one second; both run before the boot-time
   applyPreset('A') at the bottom of the boot script, the emit is
   synchronous, and handler order (recolour, then pothole toggle)
   is unchanged. Neither handler imports the other — both subscribe
   to the bus independently, so there is no cycle.
   Consumers: js/systems/roads.js calls scatterRoadProps once during
   createRoads; the returned pothole groups are re-exposed to the
   still-inline boot script via window.FKCore glue only so its final
   `potholeGroup.visible=false;` line stays verbatim.
   THREE is the global from assets/three-webgpu.js (loaded first);
   this module does not import Three.js.
   Depends on: js/core/noise.js (mulberry, rng), js/core/events.js
   (bus), js/data/roadNetwork.js (HIGHWAY/NORTH/NORTHMID/SOUTHMID/
   SOUTH for allRoads), js/systems/roadGeometry.js (sampleCurve),
   js/systems/terrain.js (terrainHeight), js/systems/textures.js
   (MATS), global THREE. */

import { mulberry, rng } from '../core/noise.js';
import { bus } from '../core/events.js';
import { HIGHWAY, USER_ROADS } from '../data/roadNetwork.js';
import { sampleCurve } from './roadGeometry.js';
import { groundHeight } from './terrain.js';
import { MATS } from './textures.js';

/* small kit props — REVISION 2: props sit on the draped road
   surface (groundHeight), not raw terrain, so they move with the
   road drape and never float or sink. */
export function manhole(group,x,z){var y=groundHeight(x,z);var m=new THREE.Mesh(new THREE.CircleGeometry(0.55,18),MATS.manhole);m.rotation.x=-Math.PI/2;m.position.set(x,y+0.015,z);group.add(m);var ring=new THREE.Mesh(new THREE.RingGeometry(0.55,0.68,18),MATS.drain);ring.rotation.x=-Math.PI/2;ring.position.set(x,y+0.015,z);group.add(ring);}
export function stormDrain(group,x,z,rot){var y=groundHeight(x,z);var m=new THREE.Mesh(new THREE.BoxGeometry(1.1,0.1,0.55),MATS.drain);m.position.set(x,y+0.03,z);m.rotation.y=rot||0;group.add(m);}
export function pothole(x,z,s){var y=groundHeight(x,z);var m=new THREE.Mesh(new THREE.CircleGeometry(Math.min(s||0.8,1.2),9),MATS.pothole);m.rotation.x=-Math.PI/2;m.rotation.z=rng()*3;m.position.set(x,y+0.012,z);m.scale.set(1,0.72,1);return m;}

/* deterministic scatter: manholes, drains, potholes */
/* REVISION 7: dormant full scatter (unused in the trace pass) now ranges
   over the user's submitted network. */
var allRoads=[HIGHWAY].concat(USER_ROADS);
export function scatterRoadProps(roadGroup){
  /* 1:1 trace pass: NO props scattered (manholes/drains/potholes
     removed) — plain roads only, so the trace comparison is
     unambiguous. Groups still created for the boot contract. */
  var potholeGroup=new THREE.Group();var potholeGroup2=new THREE.Group();roadGroup.add(potholeGroup);roadGroup.add(potholeGroup2);
  bus.on('preset:changed',function(k){potholeGroup.visible=false;});
  return {potholeGroup:potholeGroup,potholeGroup2:potholeGroup2};
}
export function scatterRoadPropsFull(roadGroup){
  var srng=mulberry(4242);
  allRoads.forEach(function(rd){
    var s=sampleCurve(rd,10);
    for(var i=3;i<s.length;i+=7){if(srng()>0.45){var o=(srng()-0.5)*3;var px=-s[i].t.z,pz=s[i].t.x;manhole(roadGroup,s[i].p.x+px*o,s[i].p.z+pz*o);}}
    for(var i=5;i<s.length;i+=11){if(srng()>0.4){var px2=-s[i].t.z,pz2=s[i].t.x;var side=srng()>0.5?1:-1;stormDrain(roadGroup,s[i].p.x+px2*side*4.6,s[i].p.z+pz2*side*4.6,Math.atan2(s[i].t.x,s[i].t.z));}}
  });
  var potholeGroup=new THREE.Group();var potholeGroup2=new THREE.Group();roadGroup.add(potholeGroup);roadGroup.add(potholeGroup2);
  allRoads.forEach(function(rd){var s=sampleCurve(rd,10);for(var i=4;i<s.length;i+=9){if(srng()>0.55){var o=(srng()-0.5)*4;var px=-s[i].t.z,pz=s[i].t.x;var ph=pothole(s[i].p.x+px*o,s[i].p.z+pz*o,0.6+srng()*0.7);(srng()>0.5?potholeGroup:potholeGroup2).add(ph);}}});
  /* 'preset:changed' pothole-visibility subscriber — moved here from
     the bottom of the inline boot script in this step (see header
     for registration-order notes). */
  bus.on('preset:changed',function(k){potholeGroup.visible=(k!=='A'); /* worn preset reveals extra pothole patches; A keeps a sparse few via potholeGroup2 */});
  return {potholeGroup:potholeGroup,potholeGroup2:potholeGroup2};
}
