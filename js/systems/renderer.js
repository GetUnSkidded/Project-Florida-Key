/* js/systems/renderer.js — renderer + scene setup (Step 4).
   Moved verbatim from the inline script in index.html: WebGPURenderer
   construction + await init(), WebGL2 fallback handling, backend
   detection and the truthful HUD badge reporting, pixel-ratio / size /
   shadow / tone-mapping setup, and scene creation with sky, fog and
   lights exactly as they existed inline.
   Camera object creation moves with this block: in the inline script it
   was created between scene creation and the lights, inseparable from
   renderer setup. Camera MODES and controls (drive chase, M top-down,
   C orbit, drag / wheel) are Step 10 and stay inline.
   THREE is the global from assets/three-webgpu.js (loaded first); this
   module does not import Three.js and does not change how it is loaded.
   Async boot ordering is preserved exactly: the inline script awaits
   initRenderer(errBox) before building or animating anything, just as
   it awaited renderer.init() inline. On total init failure this sets
   the error box with the verbatim message and returns null, and the
   caller aborts — the same effect as the inline `return`.
   Depends on: js/core/state.js (state.rendererInfo), global THREE. */

import { state } from '../core/state.js';
import { configureShadowRenderer, createSunShadows } from './shadows.js';

export async function initRenderer(errBox){
/* ---------- renderer: Three.js WebGPURenderer (bundled three/webgpu r186 IIFE) ----------
   Genuine WebGPU first: await renderer.init() BEFORE building/animating.
   three r186 WebGPURenderer auto-falls back to its WebGL2 backend inside init()
   when no WebGPU adapter exists; if even construction/init throws, we retry once
   with forceWebGL:true. The badge reports the backend that ACTUALLY initialized,
   read back from renderer.backend after init — never assumed. */
var container=document.getElementById('scene');
var renderer=null, rendererKind='none', backendName='';
var rbEl=document.getElementById('rendererBadge'), gbEl=document.getElementById('gpuBadge');
try{
  if(typeof THREE==='undefined'||!THREE.WebGPURenderer)throw new Error('WebGPURenderer missing from three-webgpu bundle');
  renderer=new THREE.WebGPURenderer({antialias:true,powerPreference:'high-performance'});
  await renderer.init();
  if(renderer.backend&&renderer.backend.isWebGPUBackend){rendererKind='webgpu';backendName='WebGPU';}
  else if(renderer.backend&&renderer.backend.isWebGLBackend){rendererKind='webgl2-fallback';backendName='WebGL2 backend (auto-fallback)';}
  else{rendererKind='webgpu';backendName='WebGPU';}
}catch(e){
  try{
    renderer=new THREE.WebGPURenderer({antialias:true,forceWebGL:true});
    await renderer.init();
    rendererKind='webgl2-forced';backendName='WebGL2 backend (forced fallback)';
  }catch(e2){
    errBox.style.display='block';errBox.textContent='Renderer init failed (WebGPU + WebGL2 fallback): '+(e2&&e2.message||e2);return null;
  }
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5)); /* capped for frame cost */
if(rendererKind!=='webgpu')renderer.setPixelRatio(1); /* software-rendered fallback: fewer fragments per frame */
renderer.setSize(window.innerWidth,window.innerHeight);
configureShadowRenderer(renderer); /* PCFSoft, Rev 10 shadows.js */
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;
container.appendChild(renderer.domElement);
window.__rendererInfo={kind:rendererKind,backend:backendName,revision:THREE.REVISION,webgpuActive:rendererKind==='webgpu'};state.rendererInfo=window.__rendererInfo;
/* Rev 12: the GTA HUD has no badge elements — report to console +
   window.__rendererInfo only (elements guarded if present). */
console.log('[renderer]',backendName,'Three r'+THREE.REVISION);
if(rbEl&&gbEl){
if(rendererKind==='webgpu'){
  rbEl.textContent='Renderer: WebGPU ✓ (Three.js r'+THREE.REVISION+' WebGPURenderer)';rbEl.className='badge';
  gbEl.textContent='WebGPU: ACTIVE — GPU accelerated';gbEl.className='badge';
}else{
  rbEl.textContent='Renderer: WebGPURenderer · '+backendName+' (Three.js r'+THREE.REVISION+')';rbEl.className='badge warn';
  gbEl.textContent='WebGPU not available on this device/browser — WebGL2 fallback active';gbEl.className='badge warn';
}
}

var scene=new THREE.Scene();
scene.background=new THREE.Color(0x87b8d9);
scene.fog=new THREE.Fog(0x87b8d9,2600,7000);
var camera=new THREE.PerspectiveCamera(58,window.innerWidth/window.innerHeight,0.5,8000);
camera.position.set(-262,8,596); /* near the Rev 9 spawn (-262.5, 632.5); the drive cam takes over on frame 1 */

/* REVISION 10 lighting: the HDRI sky (js/systems/sky.js) supplies
   the ambient fill via IBL (environmentIntensity 0.55), so hemi /
   ambient are cut right back to avoid double-lighting the sunset;
   the directional sun + shadow rig live in js/systems/shadows.js
   (low warm WNW sun aligned to the HDRI glow, 4096 car-following
   shadow map). main.js calls shadows.update() every frame. */
var hemi=new THREE.HemisphereLight(0xcfeaff,0x8a9a6a,0.3);scene.add(hemi);
var amb=new THREE.AmbientLight(0xffffff,0.05);scene.add(amb);
/* Shadow quality follows the backend that ACTUALLY initialized:
   WebGPU (the gaming-PC path) gets the full 4096 'high' rig; the
   WebGL2 fallback — which in practice means software rendering on
   weak hardware — gets 'low' (1024 over a 320 m car-following box,
   ~31 cm texels, still ~6x finer than the old island-wide 1024
   map's ~2 m texels), because PCFSoft sampling of a 4096 map in a
   software rasterizer costs seconds per frame and starves
   everything else on the main thread. */
var shadows=createSunShadows(scene,renderer,rendererKind==='webgpu'?'high':'low');

/* REVISION 11: hemisphere + ambient are returned so the time cycle /
   lighting keyframes (single lighting owner, main.js) can drive them. */
return {renderer:renderer,rendererKind:rendererKind,backendName:backendName,scene:scene,camera:camera,shadows:shadows,hemisphere:hemi,ambient:amb};
}
