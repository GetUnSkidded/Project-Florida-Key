/* js/systems/input.js — keyboard, touch drive-pad and orbit drag
   (REVISION 12: the mouse wheel is NO LONGER zoom — the car radio
   owns wheel station changes; camera zoom is +/- via
   chaseCamera's bindZoomKeys. M top-down and C orbit remain.
   Drive-pad bindings are guarded: pads exist only in the touch
   control row of index.html.)
   Depends on: js/core/state.js (keys), js/systems/camera.js. */

import { state } from '../core/state.js';
import { getMode, setMode, orbit } from './camera.js';

export function initInput(renderer){
  var keys=state.keys;
  window.addEventListener('keydown',function(e){
    keys[e.key.toLowerCase()]=true;
    if(e.key.toLowerCase()==='m')setMode(getMode()==='top'?'drive':'top');
    if(e.key.toLowerCase()==='c')setMode(getMode()==='orbit'?'drive':'orbit');
    if(['arrowup','arrowdown','arrowleft','arrowright',' '].indexOf(e.key.toLowerCase())>=0)e.preventDefault();
  });
  window.addEventListener('keyup',function(e){keys[e.key.toLowerCase()]=false;});
  function bindPad(id,key){
    var el=document.getElementById(id);
    if(!el)return;
    var on=function(e){e.preventDefault();keys[key]=true;};
    var off=function(e){e.preventDefault();keys[key]=false;};
    el.addEventListener('pointerdown',on);el.addEventListener('pointerup',off);
    el.addEventListener('pointerleave',off);el.addEventListener('pointercancel',off);
  }
  bindPad('padU','w');bindPad('padD','s');bindPad('padL','a');bindPad('padR','d');
  var dragging=false,lx=0,ly=0;
  renderer.domElement.addEventListener('pointerdown',function(e){dragging=true;lx=e.clientX;ly=e.clientY;});
  window.addEventListener('pointerup',function(){dragging=false;});
  window.addEventListener('pointermove',function(e){
    if(!dragging)return;
    var dx=e.clientX-lx, dy=e.clientY-ly;lx=e.clientX;ly=e.clientY;
    if(getMode()!=='top'){orbit.theta-=dx*0.005;orbit.phi=Math.max(0.15,Math.min(1.45,orbit.phi-dy*0.005));}
  });
  /* No wheel listener here any more — carRadio.attachWheel owns it. */
}
