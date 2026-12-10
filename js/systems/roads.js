/* js/systems/roads.js — road assembly + full network build.
   REVISION 6 (1:1 trace pass): road widths are the blueprint's
   painted bands (config.js: highway 22 m, locals 16 m,
   connectors 13 m), so the dark ribbons can be compared with the
   painted bands edge-for-edge. Sidewalk slabs + curbs are OFF
   this pass (the Rev 5 light-grey slab beside a narrow asphalt
   strip made the rendered road read ~12 m against a 16 m painted
   band), the draped intersection discs + crosswalk stripes are
   OFF (their blobs hid the centrelines at junctions; the ribbons
   overlap and cover the junctions), and the 100 m scale bar is
   removed (not in the blueprint; it polluted the comparison).
   All three return in a later stage. Highway markings re-spaced
   for 22 m: dividers at +/-3.6 and +/-7.2 m (the 3.6 m lane
   boundaries), median double-yellow at +/-0.42 m, edge lines at
   +/-(wHalf-0.6).
   REVISION 1: the centre road is a true 6-LANE HIGHWAY, marked
   GTA-style from the spline: double-yellow median lines, DASHED
   WHITE lane dividers at the lane boundaries, and solid white
   edge lines. A car (1.85 m wide) sits inside one 3.6 m lane
   with margin.
   REVISION 2: intersection patches are now DRAPED — the disc
   geometry's vertices are displaced onto the carved terrain /
   road surface instead of one flat height — and highway
   junctions get wide 15 m patches so the full 6-lane width is
   covered where connectors meet it; local intersections 8 m.
   Sidewalks/curbs scale with each road (highway gets wider
   sidewalks), and all layers come from roadGeometry's shared
   draped profile.
   Depends on: js/data/roadNetwork.js, js/core/config.js,
   js/systems/roadGeometry.js, js/systems/roadProps.js,
   js/systems/terrain.js (terrainHeight), js/systems/textures.js
   (MATS), global THREE. */

import { HIGHWAY, USER_ROADS } from '../data/roadNetwork.js';
import { HIGHWAY_W, LOCAL_W } from '../core/config.js';
import { ribbon, sweptStrip, ribbonOffset, dashes, addCracks } from './roadGeometry.js';
import { scatterRoadProps } from './roadProps.js';
import { terrainHeight } from './terrain.js';
import { MATS } from './textures.js';

var roadGroup;
function buildRoad(pts,opts){
  opts=opts||{};var w=opts.width||LOCAL_W;var g=new THREE.Group();
  if(opts.sidewalk!==false){
    var swW=opts.highway?2.4:1.8;
    g.add(ribbon(pts,w+swW*2,0.09,MATS.sidewalk,0.6,7)); /* sidewalk slab both sides */
    var off=w/2+0.3;
    g.add(ribbonOffset(pts,off,0.5,0.155,MATS.curb));
    g.add(ribbonOffset(pts,-off,0.5,0.155,MATS.curb));
  }
  var road=ribbon(pts,w,0.16,opts.highway?MATS.highway:MATS.asphalt,0.8,9);
  g.add(road);
  var wHalf=w/2;
  if(opts.highway){
    /* median double-yellow (continuous, swept from the spline) */
    g.add(sweptStrip(pts,function(){return -0.42;},0.15,0.25,MATS.lineYellow));
    g.add(sweptStrip(pts,function(){return 0.42;},0.15,0.25,MATS.lineYellow));
    /* dashed white lane dividers between the 3 lanes each direction
       (REVISION 6: at the 3.6 m lane boundaries of the 22 m band) */
    [-7.2,-3.6,3.6,7.2].forEach(function(o){
      g.add(dashes(pts,MATS.lineWhite,3.0,9.0,o,0.255));
    });
    /* solid edge lines */
    g.add(sweptStrip(pts,function(){return wHalf-0.6;},0.15,0.25,MATS.lineWhite));
    g.add(sweptStrip(pts,function(){return -wHalf+0.6;},0.15,0.25,MATS.lineWhite));
  }else{
    g.add(dashes(pts,MATS.lineWhite,2.6,6.5,0,0.25));
    g.add(sweptStrip(pts,function(){return wHalf-0.45;},0.12,0.245,MATS.lineWhite));
    g.add(sweptStrip(pts,function(){return -wHalf+0.45;},0.12,0.245,MATS.lineWhite));
  }
  /* 1:1 trace pass: no cracks — plain asphalt only. */
  roadGroup.add(g);return g;
}
/* Draped intersection patch + crosswalk (no crosswalk stripes on
   highway junctions — a 6-lane crossing has none in the blueprint) */
function intersection(x,z,r,stripes){
  var geo=new THREE.CircleGeometry(r,28);geo.rotateX(-Math.PI/2);
  var p=geo.attributes.position;
  for(var vi=0;vi<p.count;vi++){
    p.setY(vi,terrainHeight(x+p.getX(vi),z+p.getZ(vi))+0.235);
  }
  geo.computeVertexNormals();
  var disc=new THREE.Mesh(geo,MATS.patch);disc.position.set(x,0,z);disc.receiveShadow=true;roadGroup.add(disc);
  if(stripes===false)return;
  for(var k=0;k<4;k++){
    for(var s2=-1;s2<=1;s2++){
      var stripe=new THREE.Mesh(new THREE.PlaneGeometry(0.55,2.6),MATS.lineWhite);stripe.rotation.x=-Math.PI/2;
      var ang=k*Math.PI/2;stripe.rotation.z=ang;
      var sx=x+Math.cos(ang)*(r-1.4)+Math.sin(ang)*s2*1.1,sz=z+Math.sin(ang)*(r-1.4)-Math.cos(ang)*s2*1.1;
      stripe.position.set(sx,terrainHeight(sx,sz)+0.25,sz);
      roadGroup.add(stripe);
    }
  }
}

export function createRoads(scene){
  roadGroup=new THREE.Group();scene.add(roadGroup);
  /* REVISION 6: sidewalk:false on every road this pass (see header).
     REVISION 7: the network is the user's submitted trace (submission
     #4) — their highway spline at 22 m plus each of their 17 local
     strokes as one continuous 16 m ribbon through their nodes. */
  buildRoad(HIGHWAY,{width:HIGHWAY_W,highway:true,sidewalk:false});
  USER_ROADS.forEach(function(r){buildRoad(r,{width:LOCAL_W,sidewalk:false});});
  /* REVISION 6: intersection discs + crosswalks OFF this pass (see
     header) — the ribbons overlap and cover the junctions. */
  var props=scatterRoadProps(roadGroup);
  /* REVISION 6: the 100 m scale bar is removed — it is not in the
     blueprint and polluted the trace comparison. */
  return {roadGroup:roadGroup,potholeGroup:props.potholeGroup,potholeGroup2:props.potholeGroup2};
}
