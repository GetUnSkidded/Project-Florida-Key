/* js/systems/blueprintPlane.js — world-registered blueprint
   projection (REGENERATION — 1:1 trace pass).
   A plane textured with assets/blueprint.png, sized and centred
   with the SAME pixel->world transform used to trace COAST and
   the road network (js/data/blueprint.js): 1920x1080 px at
   0.9030 m/px = 1734x975 m, centred at world (-18,-14). It floats
   at BP_Y above the flat island, transparent, so in top-down
   view the blueprint's white coastline/road lines lie directly
   on the 3D geometry they were traced from — a metric 1:1 check,
   replacing the old HUD <img> overlay (which was screen-space
   and could never register). Visibility is toggled by
   toggleOverlay (js/systems/camera.js) via state.blueprintMesh.
   Depends on: js/core/config.js (BP_*), js/core/state.js,
   global THREE. */

import { BP_W, BP_H, BP_CX, BP_CZ, BP_Y } from '../core/config.js';
import { state } from '../core/state.js';

export function createBlueprintPlane(scene){
  var tex=new THREE.TextureLoader().load('assets/blueprint.png');
  if(THREE.SRGBColorSpace)tex.colorSpace=THREE.SRGBColorSpace;
  var mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity:0.55,depthWrite:false,side:THREE.DoubleSide});
  var mesh=new THREE.Mesh(new THREE.PlaneGeometry(BP_W,BP_H),mat);
  mesh.rotation.x=-Math.PI/2;
  mesh.position.set(BP_CX,BP_Y,BP_CZ);
  mesh.renderOrder=10;
  mesh.visible=!!state.overlayOn;
  scene.add(mesh);
  state.blueprintMesh=mesh;
  return mesh;
}
