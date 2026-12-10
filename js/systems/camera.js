/* js/systems/camera.js — camera modes (REVISION 13).
   drive = close GTA-style chase (js/systems/chaseCamera.js:
   Rev 14 low camera 4.5 m behind / 1.55 m high (roof sliver,
   not top-down), 42 deg
   long-focal at rest widening to 56 deg at top speed, drift-
   aware yaw, reverse swing, deck ground clamp, +/- zoom — the
   mouse wheel belongs to the radio and is never touched here)
   plus peripheral speed motion blur (js/systems/motionBlur.js,
   drive mode only) and distance depth of field
   (js/systems/depthOfField.js, horizon-anchored, drive only).
   top = orthographic
   island view (M). orbit = free orbit (C). Leaving chase
   restores the previous FOV via chase.deactivate().
   Depends on: js/systems/chaseCamera.js, js/systems/motionBlur.js,
   js/systems/depthOfField.js,
   js/systems/terrain.js (groundHeight fallback), global THREE. */

import { groundHeight } from './terrain.js';
import { createChaseCamera } from './chaseCamera.js';
import { createMotionBlur } from './motionBlur.js';
import { createDepthOfField } from './depthOfField.js';

var mode='drive'; /* drive | top | orbit */
export function getMode(){return mode;}
export var topCam=null;
function topViewHeight(){
  var aspect=window.innerWidth/Math.max(window.innerHeight,1);
  return Math.max(1560,1080/Math.max(aspect,0.2));
}
export function createTopCamera(){
  var aspect=window.innerWidth/Math.max(window.innerHeight,1);
  var viewH=topViewHeight();
  topCam=new THREE.OrthographicCamera(-viewH*aspect/2,viewH*aspect/2,viewH/2,-viewH/2,1,3200);
  topCam.up.set(0,0,-1);
  topCam.position.set(0,1200,0);
  topCam.lookAt(0,0,0);
  return topCam;
}
export function fitTopCamera(){
  if(!topCam)return;
  var aspect=window.innerWidth/Math.max(window.innerHeight,1);
  var viewH=topViewHeight();
  topCam.left=-viewH*aspect/2;topCam.right=viewH*aspect/2;
  topCam.top=viewH/2;topCam.bottom=-viewH/2;
  topCam.updateProjectionMatrix();
}
export var orbit={theta:0.7,phi:0.9,dist:340,target:new THREE.Vector3(0,0,0)};

/* Chase camera instance, created lazily on first drive frame
   (needs the live camera object). Ground hook: main.js can swap
   in the raycast ground via setChaseGroundHook; default is the
   terrain/deck groundHeight, which already follows bridge decks. */
var chase=null, chaseGroundHook=null, lastCarState=null;
var motionBlur=null; /* Rev 13: peripheral speed blur, drive only */
var depthOfField=null; /* distance DOF, drive only */
var _dofDir=null; /* scratch for getWorldDirection (no per-frame alloc) */
export function setChaseGroundHook(fn){chaseGroundHook=fn;}
/* Rev 19: crash impact jolt into the chase camera (crashFx
   amplitude, metres). No-op before first drive frame. */
export function addCrashShake(peakAmp){if(chase)chase.addCrashShake(peakAmp);}
function chaseGround(x,z,refY){
  if(chaseGroundHook){var v=chaseGroundHook(x,z,refY);if(v!==null&&v!==undefined)return v;}
  return groundHeight(x,z);
}
export function setMode(m){
  var prev=mode; mode=m;
  /* Rev 12: no btnDrive/btnTop/btnOrbit elements in the GTA HUD —
     mode is keys (M/C) + help overlay; guard every lookup. */
  ['Drive','Top','Orbit'].forEach(function(n){var el=document.getElementById('btn'+n);if(el)el.classList.remove('active');});
  var activeEl=document.getElementById(m==='drive'?'btnDrive':m==='top'?'btnTop':'btnOrbit');
  if(activeEl)activeEl.classList.add('active');
  if(chase){
    if(m==='drive'&&prev!=='drive')chase.activate(lastCarState);
    if(m!=='drive'&&prev==='drive')chase.deactivate();
  }
}
export function updateCamera(camera,car,carState,dt){
  lastCarState=carState;
  if(mode==='drive'){
    camera.up.set(0,1,0);
    if(!chase){
      chase=createChaseCamera(camera,{groundHeightAt:chaseGround,bindZoomKeys:true});
      chase.activate(carState);
    }
    /* chaseCamera wants body height: physics state y is the
       contact-plane height; car group y is bodyY. */
    var t={x:carState.x,z:carState.z,y:car.position.y,heading:carState.heading,
      vx:carState.vx,vz:carState.vz,speed:carState.speed,
      yawRate:carState.yawRate,slipAngle:carState.slipAngle,
      grounded:carState.grounded,airTime:carState.airTime,
      pitch:carState.pitch}; /* alignment pitch: incline tilt */
    chase.update(dt||0.016,t);
    if(!motionBlur)motionBlur=createMotionBlur();
    motionBlur.update(carState.speed,true);
    if(!depthOfField)depthOfField=createDepthOfField();
    if(!_dofDir)_dofDir=new THREE.Vector3();
    camera.getWorldDirection(_dofDir);
    depthOfField.update({speed:carState.speed,active:true,
      pitchRad:Math.asin(Math.max(-1,Math.min(1,-_dofDir.y))),
      fovDeg:camera.fov});
  }else if(mode==='top'){
    if(motionBlur)motionBlur.hide();
    if(depthOfField)depthOfField.hide();
    camera.up.set(0,0,-1);
    camera.position.lerp(new THREE.Vector3(0,1200,0),0.12);
    camera.lookAt(0,0,0);
  }else{
    if(motionBlur)motionBlur.hide();
    if(depthOfField)depthOfField.hide();
    camera.up.set(0,1,0);
    orbit.target.lerp(new THREE.Vector3(carState.x,0,carState.z),0.05);
    var cx=orbit.target.x+orbit.dist*Math.sin(orbit.phi)*Math.sin(orbit.theta);
    var cy=orbit.dist*Math.cos(orbit.phi)+2;
    var cz=orbit.target.z+orbit.dist*Math.sin(orbit.phi)*Math.cos(orbit.theta);
    camera.position.lerp(new THREE.Vector3(cx,cy,cz),0.15);
    camera.lookAt(orbit.target.x,2,orbit.target.z);
  }
}
export function initResize(renderer,camera,topCamera){
  window.addEventListener('resize',function(){
    camera.aspect=window.innerWidth/window.innerHeight;
    camera.updateProjectionMatrix();
    if(topCamera&&(topCamera===topCam))fitTopCamera();
    renderer.setSize(window.innerWidth,window.innerHeight);
  });
}
