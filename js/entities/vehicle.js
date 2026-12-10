/* js/entities/vehicle.js — the car: mesh + spawn + physics
   delegation (REVISION 11).
   Mesh built from the CAR dims in js/core/config.js — the car is
   0.75x its old size (body 1.39 x 3.45 m, overall height 1.07 m,
   wheels r 0.2475) with NO group scaling, so the visible car, the
   physics footprint and the collision OBB are the same size.
   REVISION 11 structure: the car group (physics pose) splits into
   a SHELL subgroup (body + cabin — gets the bump + weight-transfer
   pitch/roll, which are visual-only) and four WHEEL meshes as
   direct children of the group, so per-wheel suspension travel
   (js/systems/suspension.js) moves each tyre independently and
   all four stay on the deck on crests, camber and kerbs. Wheel
   order matches suspension: 0:(+x,+z) 1:(-x,+z) 2:(+x,-z)
   3:(-x,-z), +z = nose.
   Ground: physics starts on the baked-grid groundSampler
   (fallbackGround, exported); main.js swaps in the raycast
   ground (groundRaycast.js over the model's own triangles) via
   setPhysicsGround once the model index is built.
   Spawn: the imported network's southern east-west road in world
   space (model (-210, 506) x MODEL_SCALE), heading east.
   Depends on: js/core/state.js (keys), js/core/config.js (CAR,
   CAR_DIMENSIONS, MODEL_SCALE), js/systems/terrain.js (deckAt,
   distToRoad, terrainHeight), js/data/roadGrid.js (GRID),
   js/systems/groundSampler.js, js/systems/vehiclePhysics.js,
   js/systems/shadows.js (car shadow policy + contact blob),
   global THREE. */

import { state } from '../core/state.js';
import { CAR, CAR_DIMENSIONS, MODEL_SCALE } from '../core/config.js';
import { deckAt, distToRoad, terrainHeight } from '../systems/terrain.js';
import { GRID } from '../data/roadGrid.js';
import { createGroundSampler } from '../systems/groundSampler.js';
import { createVehiclePhysics, inputFromKeys } from '../systems/vehiclePhysics.js';
import { applyCarShadowPolicy, createCarContactShadow } from '../systems/shadows.js';
import { loadElCamino } from './elCamino.js';
import { createCarLights } from './carLights.js';

var SPAWN={x:-262.5,z:632.5,heading:Math.PI/2};
export var fallbackGround=createGroundSampler(
  {deckAt:deckAt,distToRoad:distToRoad,terrainHeight:terrainHeight},
  {grid:GRID,modelScale:MODEL_SCALE});
var physics=createVehiclePhysics({ground:fallbackGround,dimensions:CAR_DIMENSIONS,spawn:SPAWN});

export var carState=physics.state;
export function resetCar(){physics.reset();}
export function setCollisionWorld(world){physics.setWorld(world);}
export function setPhysicsGround(g){physics.setGround(g);}
export function getDriveInput(){return inputFromKeys(state.keys);}
export function getSuspensionInfo(){return physics.getSuspensionInfo();} /* Rev 16: tyre FX wheel heights */
export var contactBlob=null;
var wheelMeshes=[], shellGroup=null;
/* REVISION 13 (task 22): El Camino costume (elCamino.js).
   The red box car below is built first and stays as the
   fallback; when the mesh loads it is hidden and replaced —
   shell parts under shellGroup (bump/pitch/roll), wheel
   pivots under the car group (suspension offsets + spin +
   front steer). carLoadState feeds the loading screen;
   elCaminoReady resolves true/false, never rejects. */
var elCaminoWheels=null;
/* Task 32: auto headlights/taillights + glare (carLights.js).
   Group parents under shellGroup so boat pitch/roll/bump move
   lamps, glare and beam aim with the body. Starts on the box
   car fallback lenses; bindElCamino on costume load. main.js
   feeds setCarLightsLevel(streetFactor) via setStreet and
   updateCarLights(camera, {dt,brake,reverse}) per frame. */
var carLights=null;
export function setCarLightsLevel(street){if(carLights)carLights.setLevel(street);}
export function updateCarLights(camera,opts){if(carLights)carLights.update(camera,opts);}
export var carLoadState={progress:0,done:false,failed:false};
var carProgressCb=null;
export function onCarLoadProgress(cb){carProgressCb=cb;}
export var elCaminoReady=null;

export function createVehicle(scene){
  var car=new THREE.Group();car.rotation.order='YXZ';
  shellGroup=new THREE.Group();car.add(shellGroup);
  var body=new THREE.Mesh(
    new THREE.BoxGeometry(CAR.bodyW,CAR.bodyH,CAR.bodyL),
    new THREE.MeshStandardMaterial({color:0xd8433a,roughness:0.35,metalness:0.3}));
  body.position.y=CAR.bodyY;shellGroup.add(body);
  var cabin=new THREE.Mesh(
    new THREE.BoxGeometry(CAR.cabinW,CAR.cabinH,CAR.cabinL),
    new THREE.MeshStandardMaterial({color:0x1d2b36,roughness:0.15,metalness:0.4}));
  cabin.position.set(0,CAR.cabinY,CAR.cabinZ);shellGroup.add(cabin);
  var wheelGeo=new THREE.CylinderGeometry(CAR.wheelR,CAR.wheelR,CAR.wheelW,14);
  wheelGeo.rotateZ(Math.PI/2);
  var wheelMat=new THREE.MeshStandardMaterial({color:0x111214,roughness:0.9});
  wheelMeshes=[];
  /* Order by sign of local position = suspension order:
     0:(+x,+z) 1:(-x,+z) 2:(+x,-z) 3:(-x,-z), +z = nose. */
  [[CAR.trackHalf,CAR.axleZ],[-CAR.trackHalf,CAR.axleZ],
   [CAR.trackHalf,-CAR.axleZ],[-CAR.trackHalf,-CAR.axleZ]].forEach(function(wp){
    var w=new THREE.Mesh(wheelGeo,wheelMat);
    w.position.set(wp[0],CAR.wheelR,wp[1]);car.add(w);
    wheelMeshes.push(w);
  });
  applyCarShadowPolicy(car);
  carLights=createCarLights();
  shellGroup.add(carLights.group);
  contactBlob=createCarContactShadow(car,CAR.overallW+0.45,CAR.overallL+0.55);
  scene.add(car);
  /* El Camino costume: swap in when loaded, keep the red box
     car if anything fails. */
  elCaminoReady=loadElCamino(function(frac){
    carLoadState.progress=frac;
    if(carProgressCb)carProgressCb(frac);
  }).then(function(built){
    body.visible=false;cabin.visible=false;
    wheelMeshes.forEach(function(w){w.visible=false;});
    shellGroup.add(built.shellGroup);
    if(carLights)carLights.bindElCamino(built.shellGroup);
    elCaminoWheels=built.wheelPivots;
    elCaminoWheels.forEach(function(w){car.add(w.steer);});
    applyCarShadowPolicy(car);
    carLoadState.done=true;carLoadState.progress=1;
    if(carProgressCb)carProgressCb(1);
    console.log('El Camino costume loaded');
    return true;
  }).catch(function(err){
    carLoadState.done=true;carLoadState.failed=true;
    console.warn('El Camino failed to load; keeping box car',err);
    return false;
  });
  resetCar();
  physics.applyPose(car);
  return car;
}
export function updateVehicle(car,dt){
  physics.step(dt,inputFromKeys(state.keys));
  physics.applyPose(car);
  /* Per-wheel suspension travel + spin (visual): each tyre rides
     at wheelRadius + its own offset from the contact plane fit. */
  var info=physics.getSuspensionInfo();
  for(var i=0;i<wheelMeshes.length;i++){
    wheelMeshes[i].position.y=CAR.wheelR+(info?info.wheelOffsets[i]:0);
    /* rear wheels (2,3) use rearWheelSpin: burnout slip spin */
    wheelMeshes[i].rotation.x=i>=2?(carState.rearWheelSpin||0):carState.wheelSpin;
  }
  /* El Camino wheels: same suspension offsets + spin as the
     box wheels, plus front steer from the physics steer
     angle (same sign as heading yaw). */
  if(elCaminoWheels){
    for(var j=0;j<elCaminoWheels.length;j++){
      var w=elCaminoWheels[j];
      w.steer.position.y=CAR.wheelR+(info?info.wheelOffsets[j]:0);
      w.spin.rotation.x=w.front?carState.wheelSpin:(carState.rearWheelSpin||0);
      if(w.front)w.steer.rotation.y=carState.steer;
    }
  }
  /* Shell-only visuals: bump + weight transfer never move tyres. */
  if(shellGroup){
    shellGroup.position.y=carState.bump;
    shellGroup.rotation.x=carState.shellPitch||0;
    shellGroup.rotation.z=carState.shellRoll||0;
  }
}
