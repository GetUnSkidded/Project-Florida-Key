/* js/main.js — game entry: boot sequence + main loop ONLY.
   Every system lives in its own module (js/core|systems|entities|
   ui|data); this file wires them together and runs the loop.
   index.html is markup + script loading only. Revision history
   and module inventory: ARCHITECTURE.md.
   Keys: WASD/arrows drive, Space handbrake, M top-down, C orbit,
   T +1h, Shift+T pause, N mute ALL audio (single owner here),
   R radio, wheel radio station, +/- camera zoom,
   Backspace reset car, Esc/H help. THREE is the vendor global. */

import { initRenderer } from './systems/renderer.js';
import { createTerrain, deckAt, distToRoad, terrainHeight, groundHeight } from './systems/terrain.js';
import { createOcean } from './systems/ocean.js';
import { createTerrainMaterials, applyTerrainPBR } from './systems/terrainMaterials.js';
import { createImportedMap, startRoadMaterials } from './systems/importedMap.js';
import { createSky } from './systems/sky.js';
import { buildCollidersAsync } from './systems/colliderBuilder.js';
import { buildGroundIndexAsync, createRaycastGround } from './systems/groundRaycast.js';
import { initAmbientAudio, updateAmbientAudio, toggleAmbientMute, setAmbientLayerScales, isAmbientMuted } from './systems/ambientAudio.js';
import { initEngineAudio, updateEngineAudio, setEngineMuted, setEngineTuningDuck, setEngineRadioDuck } from './systems/engineAudio.js'; import { RADIO_THROTTLE_DUCK_DEPTH } from './systems/carRadio.js'; /* Rev26 mix */
import { initSuspensionAudio, updateSuspensionAudio, setSuspensionMuted, setSuspensionDuck } from './systems/suspensionAudio.js';
import { createRadioWiring } from './systems/radioWiring.js'; import { initBrakeAudio, updateBrakeAudio, setBrakeMuted } from './systems/brakeAudio.js'; import { createBlockout } from './systems/blockoutMesh.js'; import { createBuildingFill } from './systems/buildingFill.js'; /* Rev23/25; Rev33 buildings */
import { createCrashFx } from './systems/crashWiring.js';
import { lightingFrame } from './systems/lightingFrame.js';
import { applyLightingKeyframe } from './systems/lightingPresets.js';
import { createTimeCycle } from './systems/timeCycle.js';
import { setStreetLightsOn, getStreetLightsOn } from './systems/partMaterials.js';
import { createLightGlare } from './systems/lightGlare.js'; import { createNightAdaptation } from './systems/nightAdaptation.js'; /* Rev26 */
import { createTrafficWiring } from './systems/trafficWiring.js'; import { createTrafficAi } from './systems/trafficAiWiring.js'; /* Rev33 NPC traffic */
import { MODEL_SCALE, MODEL_LIFT, CAR_DIMENSIONS } from './core/config.js';
import { state } from './core/state.js';
import { carState, createVehicle, updateVehicle, setCollisionWorld, setPhysicsGround, fallbackGround, getDriveInput, getSuspensionInfo, contactBlob, resetCar, onCarLoadProgress, elCaminoReady, setCarLightsLevel, updateCarLights } from './entities/vehicle.js';
import { computeWheelSlip, wheelWorldPositions } from './systems/tyreSlip.js';
import { createTyreSmoke } from './systems/tyreSmoke.js';
import { createSkidMarks } from './systems/skidMarks.js';
import { initInput } from './systems/input.js';
import { updateCamera, initResize, createTopCamera, getMode, setChaseGroundHook, addCrashShake } from './systems/camera.js';
import { createHud } from './ui/hud.js'; import { initStreetNameHud, updateStreetNameHud } from './ui/streetNameHud.js'; /* Rev29 street names */
import { LOAD_TOTAL_MB, loadedMB } from './data/payloadManifest.js'; import { createStreetTracker } from './systems/streetLookup.js'; /* Rev29 */
(async function(){
"use strict";
var errBox=document.getElementById('errBox');
window.onerror=function(m,s,l){errBox.style.display='block';errBox.textContent='Error: '+m+' (line '+l+')';};
window.addEventListener('unhandledrejection',function(e){errBox.style.display='block';errBox.textContent='Error: '+(e.reason&&e.reason.message||e.reason);});

var __rendererParts=await initRenderer(errBox);
if(!__rendererParts)return;
var renderer=__rendererParts.renderer;
var scene=__rendererParts.scene, camera=__rendererParts.camera;
var shadows=__rendererParts.shadows;
var isWebGPU=__rendererParts.rendererKind==='webgpu';
var topCam=createTopCamera();

/* ---------- HUD (single owner of on-screen UI + radio UI) ---------- */
var hud=createHud({onToggleMute:function(){toggleSound();}}); initStreetNameHud(); var streetTracker=createStreetTracker(); /* Rev29 street-name pill + announcement */
window.__hud=hud;

/* ---------- world: terrain PBR + ocean ---------- */
var terrainMesh=createTerrain(scene);
var terrainMats=createTerrainMaterials({renderer:renderer,quality:isWebGPU?'high':'low',
  onProgress:function(done,total){prog.terrain=done/total;updLoad('Loading terrain textures…');}});
/* Rev 12.1: PBR splat + ocean foam are heavy synchronous jobs;
   they run after model load, behind the loading screen (boot
   starved first paint). Base terrain + plain ocean cover gap. */
var ocean=null;
async function buildTerrainPBR(){
  /* One layer per macrotask (182k verts each; all-at-once blocked
     the main thread for tens of seconds on slow renderers). */
  var keys=['sand','wetSand','dirtGrass','grass'];
  var built=0;
  for(var li=0;li<keys.length;li++){
    if(!isWebGPU&&keys[li]==='dirtGrass')continue;
    try{
      var g=applyTerrainPBR(terrainMesh,terrainMats.materials,{
        waterLevel:0,quality:isWebGPU?'high':'low',only:keys[li],
        roadDistanceAt:function(x,z){return distToRoad(x,z);}});
      scene.add(g);built++;
    }catch(err){console.warn('Terrain PBR layer '+keys[li]+' failed',err);}
    await new Promise(function(r){setTimeout(r,0);});
  }
  if(built)terrainMesh.removeFromParent();
}
async function buildOcean(){
  ocean=createOcean({renderer:renderer,heightAt:terrainHeight,quality:isWebGPU?'high':'low',foamAsync:true,
    foamBounds:{minX:-680,maxX:680,minZ:-920,maxZ:920},
    onProgress:function(done,total){prog.water=done/total;}});
  scene.add(ocean.group);
  var s=timeCycle.getState();
  ocean.setTimeOfDay({sunElevationDeg:s.el,skyColor:s.fog});
  await ocean.buildFoam(); /* row-chunked async: never blocks the thread */
  return ocean.ready;
}

var car=createVehicle(scene);
/* Rev 16: tyre smoke + skid trails, fed per-frame in step() from
   tyreSlip's estimate over carState + the task-34 burnout feed. */
var tyreSmoke=createTyreSmoke({});
var skidMarks=createSkidMarks({});
scene.add(tyreSmoke.group);scene.add(skidMarks.group);
var crashFx=createCrashFx(scene,{addShake:addCrashShake}); /* Rev 19 */
onCarLoadProgress(function(f){prog.car=f;updLoad('Loading El Camino…');});
initInput(renderer);
initAmbientAudio();
initSuspensionAudio();initBrakeAudio(); /* Rev23 worn-brake squeal */
crashFx.init();
initEngineAudio({onStatus:function(s){window.__engineAudioStatus=s;console.log('[engine] RevForge status:',s.state,s.detail||'');}});

/* Chase-cam ground clamp follows the same ground physics uses
   (raycast once swapped in, baked sampler before that). */
var activeGround=fallbackGround;
setChaseGroundHook(function(x,z,refY){
  var s=activeGround.sample(x,z,refY||0,{});
  return s?s.y:null;
});

var __radioWiring=createRadioWiring(hud,{onTuningActive:function(a){setEngineTuningDuck(a);},onRadioActive:function(a){setEngineRadioDuck(a);}}); /* Rev26 tune dip; Rev30 radio-on engine at 2/3 of doubled level */
var radio=__radioWiring.radio, radioStatic=__radioWiring.radioStatic;

/* ---------- single mute owner: N + HUD sound button ---------- */
function toggleSound(){
  var muted=toggleAmbientMute();
  setEngineMuted(muted);
  setSuspensionMuted(muted);setBrakeMuted(muted);
  crashFx.setMuted(muted); /* single N mute owns crash FX too */
  radio.setMuted(muted);
  radioStatic.setMuted(muted); /* single N mute owns static too */ if(typeof trafficAi!=='undefined'&&trafficAi)trafficAi.setMuted(muted); /* Rev33 horns follow N */
  hud.setMuted(muted);
  return muted;
}
window.addEventListener('keydown',function(e){
  if(e.key&&e.key.toLowerCase()==='n'&&!e.repeat)toggleSound();
  if(e.key==='Backspace'&&!e.repeat){e.preventDefault();resetCar();hud.toast('Car reset',{icon:'car'});}
});

/* ---------- time cycle + lighting (single look owner) ---------- */
var lightingRefs={scene:scene,renderer:renderer,sun:shadows.sun,
  hemisphere:__rendererParts.hemisphere,ambient:__rendererParts.ambient,
  oceanMaterial:null, /* ocean look is owned by ocean.setTimeOfDay */
  contactBlob:contactBlob,
  canvas:isWebGPU?renderer.domElement:null};
var lastLabel='';
/* Street-light glare shares the exact dusk factor as the lamp emissive:
   one wrapper drives both so halos/pools fade in lockstep with the lenses. */
var glare=null; /* Rev26 eye adaptation below */ var adaptSrc=[],adaptKey='',headSrc={x:0,y:0,z:0,fx:0,fz:1,intensity:0};
var nightAdapt=createNightAdaptation({renderer:renderer,getSources:function(){var heads=window.__trafficFurniture&&window.__trafficFurniture.heads;var key=(glare?glare.count:0)+':'+(heads?heads.length:0);if(key!==adaptKey){adaptKey=key;adaptSrc=[];if(glare)glare.positions.forEach(function(p){adaptSrc.push({x:p.x,y:p.y,z:p.z,intensity:1});});if(heads)heads.forEach(function(h){adaptSrc.push({x:h.x,y:h.y,z:h.z,fx:h.fx,fz:h.fz,intensity:2.2});});adaptSrc.push(headSrc);}var fx=Math.sin(carState.heading),fz=Math.cos(carState.heading);headSrc.x=carState.x+fx*1.7;headSrc.y=car.position.y+0.6;headSrc.z=carState.z+fz*1.7;headSrc.fx=fx;headSrc.fz=fz;headSrc.intensity=18*getStreetLightsOn();return adaptSrc;}}); window.__nightAdaptation=nightAdapt;
function setStreet(level){ setStreetLightsOn(level); if(glare)glare.setLevel(level); setCarLightsLevel(level); tyreSmoke.setLightLevel(level); }
var timeCycle=createTimeCycle({
  scene:scene,
  hudEl:document.getElementById('clock'),
  setStreetLights:setStreet,
  setAudioScales:setAmbientLayerScales,
  onUpdate:function(s){
    shadows.setSunDirection(s.az,s.el);
    applyLightingKeyframe(lightingFrame(s,isWebGPU),lightingRefs);
    if(ocean)ocean.setTimeOfDay({sunElevationDeg:s.el,skyColor:s.fog});
    if(scene.background&&scene.background.isColor)scene.background.setHex(s.fog);
    if(s.label!==lastLabel){lastLabel=s.label;}
  }
});
window.__timeCycle=timeCycle;
/* Minimap bake is deferred to the load .then (heavy, synchronous). */
async function bakeMinimap(){
  try{
    await hud.minimap.bakeAsync({bounds:{minX:-500,maxX:500,minZ:-750,maxZ:750},
      sample:function(x,z){
        if(distToRoad(x,z)<9&&deckAt(x,z)!==null)return 3;
        var h=terrainHeight(x,z);
        return h<0.25?0:(h<1.1?2:1);
      },resolution:512});
  }catch(err){console.warn('Minimap bake failed',err);}
}

/* ---------- loading: model + textures + sky + terrain ----------
   Rev 23 sizes from data/payloadManifest.js (measured, test-
   guarded); Rev 26 ONE denominator: fetched-by-Ready
   (~156 MB) drives bar, MB and % alike — no second total. */
var prog={model:0,tex:0,sky:0,terrain:0,water:1,car:0,traffic:0,code:1,buildings:0,npc:0};
function updLoad(phase){ /* quantised: bar/%/MB always agree */
  var got=Math.round(loadedMB(prog)),total=Math.round(LOAD_TOTAL_MB);
  hud.setLoading({progress:got/total,
    label:phase+' · '+got+' / '+total+' MB'});
}
var roadMats=startRoadMaterials(renderer,function(done,total){
  prog.tex=done/total;updLoad('Loading PBR road textures…');
},isWebGPU?16:4);
var skyPromise=createSky(scene,renderer,{
  useEnvironment:isWebGPU,
  onProgress:function(frac){prog.sky=frac;updLoad('Loading sunset sky…');}
}).then(function(r){
  timeCycle.setHour(timeCycle.getState().hour);
  return r;
});
var traffic=createTrafficWiring(scene,deckAt,roadMats.materials.asphalt); var blockout=createBlockout({distToRoad:distToRoad,deckAt:deckAt,terrainHeight:terrainHeight,intersections:traffic.signals.registry()});scene.add(blockout.group); var trafficAi=createTrafficAi({scene:scene,paths:traffic.paths,signals:traffic.signals,getPlayer:function(){return carState;},getStreetLevel:getStreetLightsOn,ground:fallbackGround}); trafficAi.ready.then(function(){prog.npc=1;updLoad('Loading traffic cars…');}).catch(function(e){console.warn('traffic cars',e);}); createBuildingFill(blockout,function(f){prog.buildings=f;updLoad('Loading buildings…');}).then(function(f){scene.add(f.group);prog.buildings=1;}).catch(function(e){console.warn('buildings',e);}); /* Rev22 signals / Rev25 blockout / Rev33 traffic AI + real buildings */
createImportedMap(scene,roadMats,function(frac){
  prog.model=frac;updLoad('Loading road network…');
}).then(async function(built){
  try{
    glare=createLightGlare({parts:built.parts,scale:MODEL_SCALE,lift:MODEL_LIFT});
    scene.add(glare.group);
    glare.setLevel(getStreetLightsOn());
    window.__lightGlare=glare; /* verification hook, like __colliderStats */
  }catch(err){console.warn('Light glare build failed',err);}
  await roadMats.ready;
  await skyPromise;
  await terrainMats.ready;
  updLoad('Building ocean + terrain textures…');
  await new Promise(function(r){setTimeout(r,30);}); /* let the label paint */
  await buildOcean();
  await buildTerrainPBR();
  await bakeMinimap();
  try{
    updLoad('Building raycast ground index…');
    var gi=await buildGroundIndexAsync(built.parts,
      {scale:MODEL_SCALE,lift:MODEL_LIFT},
      function(p){updLoad('Building raycast ground index…');});
    activeGround=createRaycastGround({index:gi,fallback:fallbackGround});
    setPhysicsGround(activeGround); trafficAi.setGround(activeGround); traffic.buildRoadPaint(activeGround); /* Rev23 flat decal markings + road patches on exact deck */
    window.__groundStats=gi.stats;
    console.log('ground index',gi.stats);
    updLoad('Building colliders…');
    var res=await buildCollidersAsync(built.parts,
      {scale:MODEL_SCALE,lift:MODEL_LIFT,
       deckHeightAtModel:function(mx,mz){
         var d=deckAt(mx*MODEL_SCALE,mz*MODEL_SCALE);
         return d===null?null:(d-MODEL_LIFT)/MODEL_SCALE;
       }});
    setCollisionWorld(res.world); trafficAi.setCollisionWorld(res.world);
    await traffic.addColliders(res.world); res.world.addAll(blockout.colliders); /* poles + Rev25 1,190 building boxes */
    await elCaminoReady;prog.car=1;prog.traffic=1;updLoad('Building colliders…'); /* car+kit fetched: 100% honest */
    window.__colliderStats=res.stats;
    console.log('colliders',res.stats);
  }catch(err){
    console.warn('Ground/collision build failed; driving on fallback ground',err);
  }
  hud.setLoading({progress:1,label:'Ready',done:true});
  hud.toast('Sunset · 18:33',{icon:'clock',sub:'Press R for radio · scroll to change station'});
}).catch(function(err){
  hud.setLoading({progress:1,label:'Road network failed to load: '+err.message});
  errBox.style.display='block';errBox.textContent='Error: Road network failed to load: '+err.message;
});

/* ---------- main loop ---------- */
var clock=new THREE.Timer();
function step(){
  try{
    clock.update();var dt=Math.min(clock.getDelta(),0.05);var t=clock.getElapsed();
    updateVehicle(car,dt);
    var di=getDriveInput();
    /* Rev 16: tyre smoke + trails from the slip estimate; the
       task-34 burnout state (burnout bool + rearSlip m/s) is the
       hard feed — a held standstill burnout makes the big cloud
       + darkening stamps, drift/handbrake wisps + ribbons. */
    var slip=computeWheelSlip({
      speed:carState.speed,lateralSpeed:carState.lateralSpeed,
      yawRate:carState.yawRate,steer:carState.steer,
      throttle:di.throttle,brake:di.brake,handbrake:di.handbrake,
      grounded:carState.grounded,surface:carState.surface,
      burnout:carState.burnout,rearSlip:carState.rearSlip,
      wheelSlip:carState.wheelSlip},CAR_DIMENSIONS);
    var wheels=wheelWorldPositions(carState,getSuspensionInfo(),CAR_DIMENSIONS);
    var fxSample={slip:slip,wheels:wheels,vx:carState.vx,vz:carState.vz,
      heading:carState.heading,speed:carState.speed};
    tyreSmoke.update(dt,getMode()==='top'?topCam:camera,fxSample);
    skidMarks.update(dt,fxSample);
    updateEngineAudio(dt,{speedMs:carState.speed,throttle:di.throttle,
      brake:di.brake,handbrake:di.handbrake?1:0,surface:carState.surface,
      driftMs:carState.burnout?carState.rearSlip:carState.lateralSpeed}); /* burnout tyre squeal */
    var crashDuck=crashFx.update(dt,carState,getMode()==='top'?topCam:camera);
    radio.setDuck(Math.min(1-RADIO_THROTTLE_DUCK_DEPTH*(di.throttle||0),crashDuck)); /* Rev26: shallow duck, station foreground; tune element is separate, never written here */
    setSuspensionDuck(1-0.15*(di.throttle||0)); /* Rev19 duck */ updateBrakeAudio(dt,{brake:di.brake,speed:carState.speed,throttle:di.throttle,grounded:carState.grounded,burnout:carState.burnout}); /* Rev23 */
    updateSuspensionAudio(dt,{heaveVel:carState.shellHeaveVel,
      pitchVel:carState.shellPitchVel,rollVel:carState.shellRollVel,
      heave:carState.bump,pitch:carState.shellPitch,roll:carState.shellRoll,
      wheelCompression:carState.wheelCompression,speed:carState.speed,
      grounded:carState.grounded,landingSeq:carState.landingSeq,
      landingFall:carState.landingFall});
    timeCycle.update(dt);
    var fwdX=Math.sin(carState.heading),fwdZ=Math.cos(carState.heading);
    hud.update({x:carState.x,z:carState.z,
      headingRad:Math.atan2(fwdX,-fwdZ),zone:'Florida Key',
      hour:timeCycle.getState().hour, /* minimap night theme */
      handbrake:!!state.keys[' ']}); updateStreetNameHud(streetTracker.update(carState.x,carState.z)); /* Rev29 */
    if(ocean)ocean.update(dt,t);
    updateAmbientAudio(dt,null);
    shadows.update(car.position,getMode()==='top'?900:0);
    updateCamera(camera,car,carState,dt);
    updateCarLights(getMode()==='top'?topCam:camera,
      {dt:dt,brake:di.brake>0&&carState.speed>0.5,reverse:carState.speed<-0.5});
    if(glare)glare.update(getMode()==='top'?topCam:camera);
    traffic.update(dt,getMode()==='top'?topCam:camera,getStreetLightsOn()); trafficAi.update(dt); nightAdapt.update(dt,getMode()==='top'?topCam:camera,{baseExposure:timeCycle.getState().exposure,streetLevel:getStreetLightsOn(),enabled:getMode()!=='top'}); /* Rev26; Rev33 NPC step beside signal step */
    renderer.render(scene,getMode()==='top'?topCam:camera);
  }catch(err){errBox.style.display='block';errBox.textContent='Loop error: '+err.message;}
}
if(renderer.setAnimationLoop){renderer.setAnimationLoop(step);}
else{(function loop(){requestAnimationFrame(loop);step();})();}
initResize(renderer,camera,topCam);
})();
