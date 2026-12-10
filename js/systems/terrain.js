/* js/systems/terrain.js — procedural island terrain (REVISION 8;
   REVISION 9: grid lookups convert world <-> model space so the
   plateau and groundHeight track the x1.25-scaled, +1.6 m-lifted
   road model — see the grid decode note below and config.js).
   The traced coastline/roads are gone. The island is a Perlin/fbm
   heightfield shaped AROUND the imported road network:
   - Island mask: a superellipse fitted to the road footprint plus
     a beach margin, its radius perturbed by low-frequency fbm so
     the coastline is organic (bays and points, never a rectangle
     or a plain ellipse).
   - Height: seabed at -6 m rising through the waterline to a
     beach, then rolling fbm hills inland (faded near the coast).
   - Road plateau: the rasterised road grid (js/data/roadGrid.js,
     baked from the imported model) gives distance-to-road per
     point; within ~7 m of a road the terrain is flattened to
     PLATEAU_Y (just under the deck), blending back to natural
     ground by ~30 m, so no road is buried, floating or poked
     through, while land away from roads rolls.
   - Vertex colours blend gradually — wet sand at the waterline,
     dry sand, a noise-broken sand->grass transition, richer grass
     inland, dirt/rock on steep slopes. All smoothstep mixes.
   groundHeight() returns the drivable surface: imported deck
   height (incl. the elevated bridge) on/near roads, terrain
   elsewhere.
   Depends on: js/core/noise.js, js/core/config.js,
   js/data/roadGrid.js, js/systems/textures.js (terrainMat),
   global THREE. */

import { fbm } from '../core/noise.js';
import { TW, TD, SX, SZ, ISLAND_A, ISLAND_B, ISLAND_P, PLATEAU_Y, MODEL_SCALE, MODEL_LIFT } from '../core/config.js';
import { GRID, ROAD_H_B64, ROAD_D_B64 } from '../data/roadGrid.js';
import { terrainMat } from './textures.js';

/* ---------- road grid decode ---------- */
/* REVISION 9: the grid was baked in MODEL space (unscaled, deck at
   y~0). The visible model is scaled xMODEL_SCALE and lifted
   +MODEL_LIFT (see importedMap.js), so the *Model helpers below
   work in raw grid space and the exported deckAt / distToRoad /
   nearestDeck convert world <-> model space: world deck height =
   modelDeck*MODEL_SCALE + MODEL_LIFT, world distance = model
   distance * MODEL_SCALE. Everything downstream (plateau mask,
   groundHeight, spawn grounding) therefore tracks the scaled,
   raised model exactly, while relative deck heights (streets vs
   bridge) are preserved by the uniform scale. */
function b64ToArray(b64, Type){
  var bin=atob(b64);var arr=new Type(bin.length);
  for(var i=0;i<bin.length;i++)arr[i]=Type===Int8Array?(bin.charCodeAt(i)<<24)>>24:bin.charCodeAt(i);
  return arr;
}
var roadH=b64ToArray(ROAD_H_B64,Int8Array);   /* -128 = no road, else (deckY+8)/0.25 */
var roadD=b64ToArray(ROAD_D_B64,Uint8Array);  /* model metres to nearest road cell, cap 100 */
function cellIndexModel(mx,mz){
  var cx=Math.floor((mx-GRID.x0)/GRID.cell), cz=Math.floor((mz-GRID.z0)/GRID.cell);
  if(cx<0||cz<0||cx>=GRID.nx||cz>=GRID.nz)return -1;
  return cz*GRID.nx+cx;
}
function deckAtModel(mx,mz){
  var i=cellIndexModel(mx,mz);if(i<0)return null;
  var q=roadH[i];return q===-128?null:q*0.25-8.0;
}
function nearestDeckModel(mx,mz){
  var d=deckAtModel(mx,mz);if(d!==null)return d;
  /* search a small ring for the nearest road cell's deck */
  for(var r=1;r<=3;r++){
    for(var a=0;a<8;a++){
      var nx=mx+Math.cos(a*Math.PI/4)*r*GRID.cell, nz=mz+Math.sin(a*Math.PI/4)*r*GRID.cell;
      d=deckAtModel(nx,nz);if(d!==null)return d;
    }
  }
  return null;
}
function liftDeck(modelDeck){
  return modelDeck===null?null:modelDeck*MODEL_SCALE+MODEL_LIFT;
}
export function deckAt(x,z){
  return liftDeck(deckAtModel(x/MODEL_SCALE,z/MODEL_SCALE));
}
function nearestDeck(x,z){
  return liftDeck(nearestDeckModel(x/MODEL_SCALE,z/MODEL_SCALE));
}
function distToRoadModel(mx,mz){
  /* bilinear sample of the distance grid for a smooth plateau blend */
  var fx=(mx-GRID.x0)/GRID.cell-0.5, fz=(mz-GRID.z0)/GRID.cell-0.5;
  var x0=Math.floor(fx), z0=Math.floor(fz);
  if(x0<-1||z0<-1||x0>GRID.nx||z0>GRID.nz)return 999;
  var tx=fx-x0, tz=fz-z0, sum=0;
  for(var dz=0;dz<=1;dz++)for(var dx=0;dx<=1;dx++){
    var cx=x0+dx, cz=z0+dz, v=100;
    if(cx>=0&&cz>=0&&cx<GRID.nx&&cz<GRID.nz)v=roadD[cz*GRID.nx+cx];
    sum+=v*(dx?tx:1-tx)*(dz?tz:1-tz);
  }
  return sum;
}
export function distToRoad(x,z){
  return distToRoadModel(x/MODEL_SCALE,z/MODEL_SCALE)*MODEL_SCALE;
}

/* ---------- island height ---------- */
function ss(a,b,x){var t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);}
export function naturalHeight(x,z){
  var ex=Math.abs(x/ISLAND_A), ez=Math.abs(z/ISLAND_B);
  var r=Math.pow(Math.pow(ex,ISLAND_P)+Math.pow(ez,ISLAND_P),1/ISLAND_P);
  var rp=r+0.085*fbm(x*0.0035+11.3,z*0.0035-4.1); /* organic coast wobble */
  var inland=1-ss(0.80,1.02,rp); /* 1 deep inland -> 0 at the coast */
  var hills=fbm(x*0.0055,z*0.0055)*5.2+fbm(x*0.021+3.7,z*0.021-1.2)*1.1;
  var landH=1.7+Math.max(hills,-1.2)*inland+hills*0.12;
  var t=1-ss(0.97,1.16,rp); /* 0 open sea -> 1 on land */
  return -6.0+t*(landH+6.0);
}
export function terrainHeight(x,z){
  var base=naturalHeight(x,z);
  var d=distToRoad(x,z);
  if(d>=30)return base;
  var k=1-ss(7,30,d); /* 1 at the road edge -> 0 at 30 m out */
  return base*(1-k)+PLATEAU_Y*k;
}
export function groundHeight(x,z){
  var d=distToRoad(x,z);
  if(d<12){
    var deck=nearestDeck(x,z);
    if(deck!==null){
      if(d<=3)return deck+0.05;
      var t=terrainHeight(x,z);
      var w=1-ss(3,12,d);
      return (deck+0.05)*w+t*(1-w);
    }
  }
  return terrainHeight(x,z);
}
/* waterline outline of the natural island (for the foam ring) */
export function coastOutline(){
  var pts=[];
  for(var i=0;i<220;i++){
    var a=i/220*Math.PI*2, ca=Math.cos(a), sa=Math.sin(a);
    var lo=60, hi=1150;
    for(var it=0;it<22;it++){
      var mid=(lo+hi)/2;
      if(naturalHeight(ca*mid,sa*mid)>0)hi=mid;else lo=mid;
    }
    pts.push(new THREE.Vector3(ca*hi,0.07,sa*hi));
  }
  return pts;
}

/* ---------- terrain mesh + gradual sand -> grass colours ---------- */
var C_UNDER=new THREE.Color(0x9a8a64), C_WET=new THREE.Color(0xcdb488),
    C_SAND=new THREE.Color(0xe6cf9a), C_GDRY=new THREE.Color(0x7f9a4b),
    C_GRICH=new THREE.Color(0x527c33), C_ROCK=new THREE.Color(0x8b7d63);
export function createTerrain(scene){
  var geo=new THREE.PlaneGeometry(TW,TD,SX,SZ);geo.rotateX(-Math.PI/2);
  var pos=geo.attributes.position;
  for(var vi=0;vi<pos.count;vi++)pos.setY(vi,terrainHeight(pos.getX(vi),pos.getZ(vi)));
  geo.computeVertexNormals();
  var nrm=geo.attributes.normal;
  var colors=new Float32Array(pos.count*3);
  var tmp=new THREE.Color(), grass=new THREE.Color();
  for(var i=0;i<pos.count;i++){
    var x=pos.getX(i), h=pos.getY(i), z=pos.getZ(i);
    var n=fbm(x*0.03+5.1,z*0.03-2.3)*0.5+0.5;      /* transition breakup */
    var n2=fbm(x*0.008-2.0,z*0.008+6.4)*0.5+0.5;   /* grass patchiness */
    if(h<0.15)tmp.copy(C_UNDER).lerp(C_WET,ss(-4.5,0.15,h));
    else{
      tmp.copy(C_WET).lerp(C_SAND,ss(0.15,0.85,h));
      grass.copy(C_GDRY).lerp(C_GRICH,ss(0.25,0.75,n2));
      tmp.lerp(grass,ss(0.8+n*0.8,2.1+n*0.8,h));   /* gradual sand -> grass */
    }
    var steep=1-ss(0.68,0.88,nrm.getY(i));          /* 0 flat -> 1 steep */
    if(h>0.4)tmp.lerp(C_ROCK,steep*0.65);
    colors[i*3]=tmp.r;colors[i*3+1]=tmp.g;colors[i*3+2]=tmp.b;
  }
  geo.setAttribute('color',new THREE.BufferAttribute(colors,3));
  var mesh=new THREE.Mesh(geo,terrainMat);
  mesh.receiveShadow=true;
  scene.add(mesh);
  return mesh;
}
