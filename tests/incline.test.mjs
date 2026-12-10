/* Incline anti-stuck suite. Run: node tests/incline.test.mjs */
import { createVehiclePhysics } from '../js/systems/vehiclePhysics.js';
import { createCollisionWorld } from '../js/systems/collision.js';
import { buildColliders } from '../js/systems/colliderBuilder.js';
/* Old (pre-fix) modules for the bug repro live in the staging tree;
   loaded dynamically so the shipped suite still runs without them. */
let oldPhysics=null, oldWorld=null;
try{
  oldPhysics=(await import('../../../florida-key-staging/01-physics-collision/js/systems/vehiclePhysics.js')).createVehiclePhysics;
  oldWorld=(await import('../../../florida-key-staging/01-physics-collision/js/systems/collision.js')).createCollisionWorld;
}catch(e){ console.log('note: pre-fix modules unavailable, repro check skipped'); }
let pass=0,fail=0;
function ok(name,cond,extra=''){cond?pass++:fail++;console.log((cond?'PASS ':'FAIL ')+name+' '+extra);}
const FWD={throttle:1,brake:0,steer:0,handbrake:false};
const REV={throttle:0,brake:1,steer:0,handbrake:false};
function ramp(g,drag=0,surf='road'){return{sample(x,z,r,out){out=out||{};out.y=g*z;out.gradX=0;out.gradZ=g;
  out.surface=surf;out.grip=surf==='grass'?0.74:1;out.drag=drag;out.rough=0;return out;}};}
function slabWorld(World,g,topOff=0,tag='concrete',step=0){const w=World();
  for(let z=2;z<80;z+=0.9)w.add({kind:'box',tag,x:0,z,ha:3,hb:0.45,ax:1,az:0,bx:0,bz:1,
    y0:g*z+topOff-1.2,y1:g*z+topOff,step});return w;}
function drive(Phys,g,world,input=FWD,secs=6,z0=0,heading=0,ground){
  const p=Phys({ground:ground||ramp(g),spawn:{x:0,z:z0,heading}});
  p.state.y=g*z0;p.state.bodyY=g*z0;if(world)p.setWorld(world);
  let stuckRun=0,maxStuck=0;
  for(let t=0;t<secs;t+=1/60){p.step(1/60,input);
    const sp=Math.hypot(p.state.vx,p.state.vz);
    stuckRun=(sp<0.4&&t>0.5)?stuckRun+1/60:0;maxStuck=Math.max(maxStuck,stuckRun);}
  return {s:p.state,maxStuck};}

/* regression evidence: old code stuck */
let r;
if(oldPhysics){ r=drive(oldPhysics,0.15,slabWorld(oldWorld,0.15));
ok('OLD code stuck on 15% + deck concrete (bug repro)',Math.abs(r.s.z)<2&&Math.abs(r.s.speed)<0.1,'z='+r.s.z.toFixed(2)); }

/* pure grades from dead stop */
for(const g of [0.1,0.2,0.3,0.45]){r=drive(createVehiclePhysics,g,null);
  ok(`climb ${(g*100)}% from stop`,r.s.z>25&&r.maxStuck<2,'z='+r.s.z.toFixed(1)+' v='+r.s.speed.toFixed(1));}
/* the bug: deck-level concrete slab colliders on grade */
for(const g of [0.1,0.15,0.25,0.35]){r=drive(createVehiclePhysics,g,slabWorld(createCollisionWorld,g));
  ok(`climb ${(g*100)}% over deck-level concrete`,r.s.z>25&&r.maxStuck<2,'z='+r.s.z.toFixed(1));}
/* real barrier (0.8m proud) still blocks */
r=drive(createVehiclePhysics,0.15,slabWorld(createCollisionWorld,0.15,0.8));
ok('0.8m barrier on grade still blocks',r.s.z<4,'z='+r.s.z.toFixed(2));
/* kerb step across lane: slow mount */
r=drive(createVehiclePhysics,0.12,slabWorld(createCollisionWorld,0.12,0.19,'kerb',0.19));
ok('kerb lip on grade mounts, no stuck (heavy Rev22)',r.s.z>12&&r.maxStuck<2,'z='+r.s.z.toFixed(1));
/* intersection pad lip +0.10 in ground height */
const pad={sample(x,z,rr,out){out=out||{};out.y=0.12*z+(z>10?0.10:0);out.gradX=0;out.gradZ=0.12;
  out.surface='road';out.grip=1;out.drag=0;out.rough=0;return out;}};
r=drive(createVehiclePhysics,0.12,null,FWD,5,0,0,pad);
ok('crosses +0.10 pad lip uphill',r.s.z>20,'z='+r.s.z.toFixed(1));
/* crest: up then down */
const crest={sample(x,z,rr,out){out=out||{};out.y=z<30?0.25*z:7.5-0.25*(z-30);out.gradX=0;
  out.gradZ=z<30?0.25:-0.25;out.surface='road';out.grip=1;out.drag=0;out.rough=0;return out;}};
r=drive(createVehiclePhysics,0,null,FWD,7,0,0,crest);
ok('crest without beaching/stuck',r.s.z>45&&r.maxStuck<2,'z='+r.s.z.toFixed(1));
/* reverse up grade from stop (heading downhill, brake=reverse uphill) */
for(const g of [0.15,0.3,0.45]){r=drive(createVehiclePhysics,g,null,REV,5,20,Math.PI);
  ok(`reverse up ${(g*100)}%`,r.s.z>32,'z='+r.s.z.toFixed(1));}
/* grass slope with drag */
r=drive(createVehiclePhysics,0.2,null,FWD,6,0,0,ramp(0.2,0.35,'grass'));
ok('grass 20% slope climbs',r.s.z>18,'z='+r.s.z.toFixed(1));
/* wall slide: angled wall, tangential speed not ground to zero per-substep */
const wall=createCollisionWorld();
wall.add({kind:'box',tag:'concrete',x:2.2,z:30,ha:0.4,hb:40,ax:1,az:0,bx:0,bz:1,y0:-2,y1:3,step:0});
{const p=createVehiclePhysics({ground:ramp(0),spawn:{x:1.2,z:0,heading:0.12}});
 p.setWorld(wall);for(let t=0;t<4;t+=1/60)p.step(1/60,FWD);
 ok('slides along wall, keeps moving (heavy Rev22)',p.state.z>12&&p.state.speed>3,'z='+p.state.z.toFixed(1)+' v='+p.state.speed.toFixed(1));}
/* builder: deck slab concrete -> no solid; barrier -> solid */
function boxPart(name,topY,botY){const v=[-2,topY,-2, 2,topY,-2, 2,topY,2, -2,topY,-2, 2,topY,2, -2,topY,2,
  -2,botY,-2, 2,botY,2, 2,botY,-2, -2,botY,-2, -2,botY,2, 2,botY,2];
  return {name,geometry:{attributes:{position:{array:new Float32Array(v),count:v.length/3}},index:null}};}
let built=buildColliders([boxPart('Concrete',0,-1)],{deckHeightAtModel:()=>0});
ok('builder: deck-level concrete slab = no collider',built.colliders.length===0,'n='+built.colliders.length);
built=buildColliders([boxPart('Concrete',0.8,-0.5)],{deckHeightAtModel:()=>0});
ok('builder: 0.8m-proud concrete barrier = solid',built.colliders.some(c=>c.tag==='concrete'),'n='+built.colliders.length);
built=buildColliders([boxPart('Concrete',0.25,-0.5)],{deckHeightAtModel:()=>0});
ok('builder: 0.25m lip = kerb step only',built.colliders.length>0&&built.colliders.every(c=>c.step>0),
   JSON.stringify(built.stats.byTag));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
