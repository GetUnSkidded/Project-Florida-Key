/* Rev 16: top speed ~50 mph, lower camera, dramatic FOV,
   wind shake, burnout. Run: node tests/speedCameraBurnout.test.mjs */
import assert from 'node:assert';
import { createGroundSampler } from '../js/systems/groundSampler.js';
import { createVehiclePhysics, PHYSICS_DEFAULTS } from '../js/systems/vehiclePhysics.js';
import { CHASE_CAMERA_DEFAULTS as C, chaseFovForSpeed, windShakeOffset, createChaseCamera } from '../js/systems/chaseCamera.js';
import { blurPxForSpeed, MOTION_BLUR_DEFAULTS as B } from '../js/systems/motionBlur.js';
import { createEngineDriveModel, ENGINE_AUDIO_CONFIG } from '../js/systems/engineAudio.js';

let pass=0; function ok(c,m){assert.ok(c,m);pass++;console.log('ok -',m);}
const flat=()=>createGroundSampler({deckAt:()=>1.73,distToRoad:()=>0,terrainHeight:()=>1.43});
const drive=(p,i,s)=>{for(let t=0;t<s;t+=1/60)p.step(1/60,i);};
const MPH=2.23694;

/* GTA gearing: asymptotic ~50 mph creep, strong low end (Rev 17) */
{
  const p=createVehiclePhysics({ground:flat(),spawn:{x:0,z:0,heading:Math.PI/2}});
  drive(p,{throttle:1,brake:0,steer:0,handbrake:false},3);
  const v3=p.state.speed;
  drive(p,{throttle:1,brake:0,steer:0,handbrake:false},17);
  console.log('  v@3s',v3.toFixed(2),'plateau',p.state.speed.toFixed(2),'mph',(p.state.speed*MPH).toFixed(1));
  ok(v3>12&&v3<15,'heavy low-end: ~13.9 m/s by 3s ('+v3.toFixed(1)+')');
  ok(p.state.speed>22.35&&p.state.speed<23.2,'creeping past 50mph at 20s, no limiter wall: '+(p.state.speed*MPH).toFixed(1)+' mph');
  ok(PHYSICS_DEFAULTS.topSpeed===22.35,'topSpeed const 22.35');
}
/* downhill may exceed slightly, engine adds nothing past top */
{
  const hill=createGroundSampler({deckAt:(x)=>1.73-x*0.12,distToRoad:()=>0,terrainHeight:()=>-50});
  const p=createVehiclePhysics({ground:hill,spawn:{x:0,z:0,heading:Math.PI/2}});
  drive(p,{throttle:1,brake:0,steer:0,handbrake:false},15);
  console.log('  downhill speed',p.state.speed.toFixed(2));
  ok(p.state.speed>22.35&&p.state.speed<30,'downhill exceeds top modestly: '+p.state.speed.toFixed(1));
}
/* camera lower + FOV dramatic + blur rescale */
ok(C.baseHeight>1.1&&C.baseHeight<=1.25&&C.speedHeight>1.2&&C.speedHeight<=1.4,'camera raised a little: '+C.baseHeight+'/'+C.speedHeight);
ok(Math.abs(chaseFovForSpeed(22.35)-70)<0.01,'FOV 70 at 50mph top');
ok(chaseFovForSpeed(11)>50&&chaseFovForSpeed(11)<62,'FOV mid dramatic: '+chaseFovForSpeed(11).toFixed(1));
ok(Math.abs(chaseFovForSpeed(4)-42)<0.01,'FOV deadzone 42');
ok(Math.abs(blurPxForSpeed(22.35)-B.maxBlurPx)<0.01&&blurPxForSpeed(6)===0,'blur rescaled to new top');
/* wind shake bounds */
{
  let maxA=0; for(let t=0;t<3;t+=1/240){const s=windShakeOffset(t,22.35);maxA=Math.max(maxA,Math.abs(s.x),Math.abs(s.y));}
  ok(maxA<=C.windShakeAmp+1e-9&&maxA>0.003,'shake peak mm-scale: '+(maxA*1000).toFixed(1)+'mm');
  ok(windShakeOffset(1,5).amount===0&&windShakeOffset(1,0).x===0,'shake zero low speed/rest');
  const a=windShakeOffset(1.0,22.35),b=windShakeOffset(1.0+1/240,22.35);
  ok(Math.abs(b.x-a.x)<0.004,'shake smooth per-substep (no jitter step)');
}
/* camera clamp with low height on crest-ish ground hook */
{
  const cam={fov:55,aspect:16/9,near:0.5,position:{x:0,y:0,z:0,set(x,y,z){this.x=x;this.y=y;this.z=z;}},lookAt(){},updateProjectionMatrix(){}};
  const cc=createChaseCamera(cam,{groundHeightAt:(x,z)=>1.73+Math.max(0,2-Math.abs(x))*0.4});
  let minClear=1e9;
  for(let i=0;i<240;i++){const t=i/60;const x=t*10;
    const out=cc.update(1/60,{x,y:1.73,z:0,heading:Math.PI/2,vx:10,vz:0,speed:10,grounded:true});
    const g=1.73+Math.max(0,2-Math.abs(out.position.x))*0.4;
    minClear=Math.min(minClear,out.position.y-g);}
  ok(minClear>=0.44,'low camera never clips rising deck, minClear '+minClear.toFixed(2));
}
/* burnout: enter, hold, pivot, launch */
{
  const p=createVehiclePhysics({ground:flat(),spawn:{x:0,z:0,heading:0}});
  drive(p,{throttle:1,brake:1,steer:0,handbrake:false},1.5);
  ok(p.state.burnout===true,'burnout entered gas+brake standstill');
  ok(p.state.rearSlip>12,'rear slip spun up: '+p.state.rearSlip.toFixed(1)+' m/s');
  ok(Math.abs(p.state.speed)<0.3&&Math.hypot(p.state.x,p.state.z)<0.5,'holds station');
  const spin0=p.state.rearWheelSpin, front0=p.state.wheelSpin;
  drive(p,{throttle:1,brake:1,steer:1,handbrake:false},2);
  console.log('  heading after 2s steer',p.state.heading.toFixed(2),'pos',p.state.x.toFixed(2),p.state.z.toFixed(2));
  ok(p.state.heading>0.6,'steering pivots car (heading +'+p.state.heading.toFixed(2)+' rad)');
  ok(p.state.rearWheelSpin-spin0>40,'rear wheels spinning fast');
  ok(Math.abs(p.state.wheelSpin-front0)<3,'front wheels ~planted');
  /* front axle roughly fixed: pivot point drift small vs rear swing */
  drive(p,{throttle:1,brake:0,steer:0,handbrake:false},1);
  ok(p.state.burnout===false&&p.state.speed>4,'brake release launches: '+p.state.speed.toFixed(1)+' m/s');
  ok(p.state.rearSlip<2,'slip decays after launch');
}
/* no burnout while reversing / normal brake-reverse intact */
{
  const p=createVehiclePhysics({ground:flat(),spawn:{x:0,z:0,heading:0}});
  drive(p,{throttle:0,brake:1,steer:0,handbrake:false},2);
  ok(p.state.speed<-3&&!p.state.burnout,'brake alone reverses');
  drive(p,{throttle:1,brake:1,steer:0,handbrake:false},0.5);
  ok(!p.state.burnout,'gas+brake while reversing fast: no burnout entry');
  const p2=createVehiclePhysics({ground:flat(),spawn:{x:0,z:0,heading:Math.PI/2}});
  drive(p2,{throttle:1,brake:0,steer:0,handbrake:false},3);
  drive(p2,{throttle:0,brake:1,steer:0,handbrake:false},2.6); /* Rev22 heavy brakes */
  ok(p2.state.speed<2,'normal braking from speed works (heavy, longer)');
}
/* engine: gears rescaled, burnout neutral rev */
{
  ok(ENGINE_AUDIO_CONFIG.gearTopSpeeds===undefined,'endless gears: no fixed gearTopSpeeds table');
  const m=createEngineDriveModel(); let o;
  for(let t=0;t<2;t+=1/60)o=m.update(1/60,{speedMs:0,throttle:1,brake:1});
  ok(o.gear===0&&o.rpm>4500,'burnout neutral rev rpm '+Math.round(o.rpm));
  const m2=createEngineDriveModel();
  for(let t=0;t<4;t+=1/60)o=m2.update(1/60,{speedMs:22.3,throttle:1,brake:0});
  console.log('  top-speed gear/rpm',o.gear,Math.round(o.rpm));
  ok(o.gear===8&&o.rpm>4300,'50 mph in 8th, rpm mid-sawtooth');
}
console.log('\n'+pass+' passed');
