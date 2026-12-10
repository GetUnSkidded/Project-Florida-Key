/* Handbrake = slide, not a brake (Rev 18; Rev 31 slide-not-stop retune).
   Run: node tests/handbrake.test.mjs */
import assert from 'node:assert';
import { createGroundSampler } from '../js/systems/groundSampler.js';
import { createVehiclePhysics, PHYSICS_DEFAULTS } from '../js/systems/vehiclePhysics.js';
import { computeWheelSlip } from '../js/systems/tyreSlip.js';
let passed=0;const ok=(c,m)=>{assert.ok(c,m);passed++;console.log('ok -',m);};
const MPH=2.23694;
const flat=()=>createGroundSampler({deckAt:()=>1.73,distToRoad:()=>0,terrainHeight:()=>1.43});
const mk=v=>{const p=createVehiclePhysics({ground:flat(),spawn:{x:0,z:0,heading:0}});
  p.state.vz=v;p.state.speed=v;return p;};
const spd=p=>Math.hypot(p.state.vx,p.state.vz);

ok(PHYSICS_DEFAULTS.handbrakeDecel<=2.5,'handbrake decel is drift-scale: '+PHYSICS_DEFAULTS.handbrakeDecel);
ok(PHYSICS_DEFAULTS.handbrakeDriftDecel<0.6&&PHYSICS_DEFAULTS.handbrakeDriftDecel>=0,
  'Rev31 drift decel fades near zero while sliding: '+PHYSICS_DEFAULTS.handbrakeDriftDecel);
ok(PHYSICS_DEFAULTS.handbrakeGripRate<=0.85,
  'Rev31 rear grip loose enough not to scrub speed: '+PHYSICS_DEFAULTS.handbrakeGripRate);
/* straight handbrake stop from 40 mph must be LONG (was 11.3 m) */
{const p=mk(40/MPH);let t=0;
 while(spd(p)>0.5&&t<30){p.step(1/60,{throttle:0,brake:0,steer:0,handbrake:true});t+=1/60;}
 ok(Math.abs(p.state.z)>35&&Math.abs(p.state.z)<60,
   '40mph straight handbrake stop long but real (~53m): '+Math.abs(p.state.z).toFixed(1)+'m in '+t.toFixed(1)+'s');}
/* straight pull still slows meaningfully in 2 s (not zero decel) */
{const p=mk(15);
 for(let i=0;i<120;i++)p.step(1/60,{throttle:0,brake:0,steer:0,handbrake:true});
 ok(spd(p)>7&&spd(p)<10.5,'straight handbrake 15->'+spd(p).toFixed(1)+'m/s in 2s (still slows)');}
/* brake pedal: Rev22 heavy stop, still ~half handbrake distance */
{const p=mk(40/MPH);let t=0;
 while(p.state.speed>0.5&&t<30){p.step(1/60,{throttle:0,brake:1,steer:0,handbrake:false});t+=1/60;}
 ok(Math.abs(p.state.z)>20&&Math.abs(p.state.z)<32,'brake pedal heavy stop 40-0 ~27m: '+Math.abs(p.state.z).toFixed(1)+'m');}
/* tap at 30 mph + steer: breaks loose, retains most speed */
{const p=mk(30/MPH);let maxSlip=0,min=99;
 for(let i=0;i<24;i++){p.step(1/60,{throttle:0,brake:0,steer:1,handbrake:true});
   maxSlip=Math.max(maxSlip,Math.abs(p.state.slipAngle));min=Math.min(min,spd(p));}
 ok(maxSlip>0.25,'tap initiates drift, slip '+(maxSlip*180/Math.PI).toFixed(0)+'deg');
 ok(min*MPH>23,'tap retains speed, min '+(min*MPH).toFixed(1)+'mph (was 16.7)');
 /* smoke/trail slip signal fires during the drift */
 const slip=computeWheelSlip({speed:p.state.speed,lateralSpeed:p.state.lateralSpeed,
   yawRate:p.state.yawRate,steer:p.state.steer,throttle:0,brake:0,handbrake:true,
   grounded:true,surface:'road',burnout:false,rearSlip:0});
 ok(Math.max(slip.wheels[2].intensity,slip.wheels[3].intensity)>0.4,'rear smoke/trail slip fires: '+slip.max.toFixed(2));}
/* hold + gas + steer: sustained slide, speed retained, no spin-to-stop */
{const p=mk(30/MPH);let maxSlip=0;
 for(let i=0;i<150;i++){p.step(1/60,{throttle:1,brake:0,steer:0.6,handbrake:true});
   maxSlip=Math.max(maxSlip,Math.abs(p.state.slipAngle));}
 ok(maxSlip>0.5,'held handbrake sustains big slip '+(maxSlip*180/Math.PI).toFixed(0)+'deg');
 ok(spd(p)*MPH>15,'held drift retains speed '+(spd(p)*MPH).toFixed(1)+'mph');}
/* release regains grip: slip decays under power */
{const p=mk(30/MPH);
 for(let i=0;i<24;i++)p.step(1/60,{throttle:0,brake:0,steer:1,handbrake:true});
 for(let i=0;i<120;i++)p.step(1/60,{throttle:1,brake:0,steer:0,handbrake:false});
 ok(Math.abs(p.state.slipAngle)<0.15,'release regains grip, slip '+(p.state.slipAngle*180/Math.PI).toFixed(1)+'deg');}
/* Rev 31: 2 s HELD drift speed retention (steer 0.6). Rev 30
   retained 28/69% at 15 m/s and 27/47% at 25 m/s (thr 0/1) —
   the user complaint. Slide must sustain (avg slip 2nd second
   25-55 deg) without winding into a spin (max slip < 55 deg). */
for(const [v,thr,minPct] of [[15,0,50],[15,1,88],[25,0,45],[25,1,62]]){
  const p=mk(v);let maxSlip=0,slip2=0;
  for(let i=0;i<120;i++){p.step(1/60,{throttle:thr,brake:0,steer:0.6,handbrake:true});
    const sl=Math.abs(p.state.slipAngle);maxSlip=Math.max(maxSlip,sl);
    if(i>=60)slip2+=sl;}
  const pct=100*spd(p)/v,avgSlip=slip2/60*180/Math.PI;
  ok(pct>=minPct,'held drift 2s v='+v+' thr='+thr+' retains '+pct.toFixed(0)+'% speed (>='+minPct+'%)');
  ok(avgSlip>25&&avgSlip<55&&maxSlip*180/Math.PI<55,
    '  slide sustained, avg slip '+avgSlip.toFixed(0)+'deg max '+(maxSlip*180/Math.PI).toFixed(0)+'deg');
}
/* release after a fast held drift: no snap-spin, grip returns */
{const p=mk(25);
 for(let i=0;i<120;i++)p.step(1/60,{throttle:1,brake:0,steer:0.6,handbrake:true});
 const head0=p.state.heading;let maxYaw=0;
 for(let i=0;i<120;i++){p.step(1/60,{throttle:1,brake:0,steer:0,handbrake:false});
   maxYaw=Math.max(maxYaw,Math.abs(p.state.yawRate));}
 ok(maxYaw<0.65,'release yaw decays, no snap-spin: max '+maxYaw.toFixed(2)+' rad/s');
 ok(Math.abs(p.state.heading-head0)<0.35,
   'release heading settles, delta '+(Math.abs(p.state.heading-head0)*180/Math.PI).toFixed(0)+'deg');
 ok(Math.abs(p.state.slipAngle)<0.15,'release slip -> ~0');}
console.log('\nhandbrake: '+passed+' checks passed');
