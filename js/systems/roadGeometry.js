/* js/systems/roadGeometry.js — spline sampling + draped sweep
   geometry for the modular road kit.
   REVISION 2 (roads hug/wrap the terrain, GTA-style one piece):
   every ribbon is ONE continuous mesh swept along its spline,
   and its height no longer comes from raw per-vertex terrain
   (which let terrain spikes poke through between samples).
   Instead buildProfile() samples the spline centreline, takes
   the natural terrain height there, clamps it, and smooths it
   along the spline with the SAME two-pass moving average the
   terrain carve uses (js/systems/terrain.js smoothHeights) —
   so the road undulates gently with the terrain's character
   but has no spikes or kinks, it is flat across its width
   (plus a small crown), and it always sits ROAD_LIFT above the
   carved ground beneath it. Markings, curbs, sidewalks, dashes
   and cracks all build from the same profile for a given spline,
   so every layer shares one draped surface and moves together.
   Cross-sections are denser than before (9 points across the
   asphalt, 7 across sidewalks) and longitudinal sampling is
   2 m, so curves stay smooth at the new larger scale.
   Depends on: js/systems/terrain.js (baseTerrainHeight,
   smoothHeights), global THREE. */

import { baseTerrainHeight, smoothHeights } from './terrain.js';

export function sampleCurve(pts,step){
  var v=pts.map(function(q){return new THREE.Vector3(q[0],0,q[1]);});
  /* REVISION 7: tension 0.12 (was 0.35) so the ribbons hug the user's
     traced nodes — worst deviation from their node-to-node lines is
     ~2 blueprint px (Road 15's long jump); see terrain.js, which uses
     the same tension for the shared drape profile. */
  var curve=new THREE.CatmullRomCurve3(v,false,'catmullrom',0.12);
  var len=curve.getLength();var n=Math.max(4,Math.round(len/step));
  var out=[];for(var i=0;i<=n;i++){var u=i/n;var pt=curve.getPoint(u);var tg=curve.getTangent(u);out.push({p:pt,t:tg});}
  return out;
}
/* smoothed centreline height profile for a spline (shared drape).
   Cached per spline+step in a WeakMap: every layer of a road
   (asphalt, sidewalks, curbs, markings, cracks) asks for the same
   profile, and it must be identical each time so layers align. */
var profileCache=new WeakMap();
export function buildProfile(pts,step){
  step=step||2;
  var byStep=profileCache.get(pts);
  if(byStep&&byStep[step])return byStep[step];
  var s=sampleCurve(pts,step);
  var hs=s.map(function(q){return Math.max(baseTerrainHeight(q.p.x,q.p.z),1.05);});
  hs=smoothHeights(hs);
  for(var i=0;i<s.length;i++)s[i].h=hs[i];
  if(!byStep){byStep={};profileCache.set(pts,byStep);}
  byStep[step]=s;
  return s;
}
export function ribbon(pts,width,yOff,mat,uvScale,cols){
  var s=buildProfile(pts,2);var COLS=cols||9;
  var offs=[],crown=[];
  for(var j=0;j<COLS;j++){var f=-1+2*j/(COLS-1);offs.push(f);crown.push(0.06*(1-f*f));}
  var verts=[],uvs=[],idx=[];
  for(var i=0;i<s.length;i++){
    var px=-s[i].t.z,pz=s[i].t.x;
    var hw=width/2;
    for(var j=0;j<COLS;j++){
      var ox=px*offs[j]*hw,oz=pz*offs[j]*hw;var x=s[i].p.x+ox,z=s[i].p.z+oz;
      verts.push(x,s[i].h+yOff+crown[j],z);
      uvs.push((offs[j]+1)/2,i*0.25*(uvScale||1));
    }
    if(i>0){var r0=(i-1)*COLS;for(var j2=0;j2<COLS-1;j2++){var a=r0+j2;idx.push(a,a+1,a+COLS, a+1,a+COLS+1,a+COLS);}}
  }
  var g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(idx);g.computeVertexNormals();
  var m=new THREE.Mesh(g,mat);m.receiveShadow=true;return m;
}
export function sweptStrip(pts,offsetFn,width,yOff,mat,i0,i1){
  var s=buildProfile(pts,2);var a0=i0||0,a1=(i1===undefined?s.length-1:Math.min(i1,s.length-1));
  var verts=[],idx=[];
  for(var i=a0;i<=a1;i++){
    var px=-s[i].t.z,pz=s[i].t.x;var off=offsetFn(i);
    var cx=s[i].p.x+px*off,cz=s[i].p.z+pz*off;var hw=width/2;
    var lx=cx+px*hw,lz=cz+pz*hw,rx=cx-px*hw,rz=cz-pz*hw;
    verts.push(lx,s[i].h+yOff,lz,rx,s[i].h+yOff,rz);
    if(i>a0){var a=(i-a0-1)*2;idx.push(a,a+2,a+1, a+1,a+2,a+3);}
  }
  var g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));g.setIndex(idx);g.computeVertexNormals();
  var m=new THREE.Mesh(g,mat);m.receiveShadow=true;return m;
}
export var crackMat=new THREE.MeshBasicMaterial({color:0x191a1c,side:THREE.DoubleSide});
export function addCracks(g,pts,seedBase){
  var sLen=buildProfile(pts,3).length;
  for(var k=0;k<3;k++){
    (function(kk){
      var i0=Math.floor((0.15+0.3*kk+((seedBase*7+kk*13)%10)/40)*(sLen-8));var baseOff=((seedBase+kk*2.3)%3)-1.5;
      g.add(sweptStrip(pts,function(i){return baseOff+Math.sin(i*0.8+kk*2.1)*0.55;},0.07,0.235,crackMat,i0,i0+6));
    })(k);
  }
}
export function dashes(pts,colorMat,size,gap,offset,yOff){
  /* Longitudinal lane dashes: 0.16 m wide x `size` m long, long axis
     ALIGNED with the spline tangent (rotation.y = atan2(tx,tz) maps
     the plane's long Z axis onto the tangent). */
  var s=buildProfile(pts,2);var group=new THREE.Group();var geo=new THREE.PlaneGeometry(0.16,size);geo.rotateX(-Math.PI/2);
  var dist=0;
  for(var i=1;i<s.length;i++){
    var d=s[i].p.distanceTo(s[i-1].p);dist+=d;
    if(Math.floor(dist/gap)%2===0&&i%2===0){
      var px=-s[i].t.z,pz=s[i].t.x;var x=s[i].p.x+px*offset,z=s[i].p.z+pz*offset;
      var dash=new THREE.Mesh(geo,colorMat);dash.position.set(x,s[i].h+yOff,z);dash.rotation.y=Math.atan2(s[i].t.x,s[i].t.z);group.add(dash);
    }
  }
  return group;
}
export function ribbonOffset(pts,offset,width,yOff,mat){
  var s=buildProfile(pts,3);var verts=[],idx=[];
  for(var i=0;i<s.length;i++){
    var px=-s[i].t.z,pz=s[i].t.x;
    var cx=s[i].p.x+px*offset,cz=s[i].p.z+pz*offset;var hw=width/2;
    var lx=cx+px*hw,lz=cz+pz*hw,rx=cx-px*hw,rz=cz-pz*hw;
    verts.push(lx,s[i].h+yOff,lz,rx,s[i].h+yOff,rz);
    if(i>0){var a=(i-1)*2;idx.push(a,a+2,a+1, a+1,a+2,a+3);}
  }
  var g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));g.setIndex(idx);g.computeVertexNormals();
  var mm=new THREE.Mesh(g,mat);mm.receiveShadow=true;return mm;
}
