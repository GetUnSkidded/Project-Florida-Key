/* Static-friction standstill hold suite (Rev 21).
   Run: node tests/standstillHold.test.mjs
   User bug: car parked sideways on an incline slid downhill;
   facing up/down it rolled away; brake+handbrake reversed. */
import { createVehiclePhysics } from '../js/systems/vehiclePhysics.js';
let pass=0,fail=0;
function ok(name,cond,extra=''){cond?pass++:fail++;
  console.log((cond?'PASS ':'FAIL ')+name+' '+extra);}
const SURF={road:{grip:1,drag:0},grass:{grip:0.74,drag:0.55},
  sand:{grip:0.55,drag:1.15}};
function ground(deg,surf){const g=Math.tan(deg*Math.PI/180),s=SURF[surf];
  return{sample(x,z,r,out){out=out||{};out.y=g*z;out.gradX=0;out.gradZ=g;
    out.surface=surf;out.grip=s.grip;out.drag=s.drag;out.rough=0;return out;}};}
const NONE={throttle:0,brake:0,steer:0,handbrake:false};
function parked(deg,surf,heading,input=NONE,secs=10,init){
  const p=createVehiclePhysics({ground:ground(deg,surf),
    spawn:{x:0,z:0,heading}});
  if(init)init(p.state);
  let maxDisp=0;
  for(let t=0;t<secs;t+=1/60){p.step(1/60,input);
    maxDisp=Math.max(maxDisp,Math.hypot(p.state.x,p.state.z));}
  return{p,disp:Math.hypot(p.state.x,p.state.z),maxDisp,
    spd:Math.hypot(p.state.vx,p.state.vz)};}
const SIDE=Math.PI/2,UP=0,DOWN=Math.PI;

/* --- primary case: parked sideways / up / down, no pedals, 10 s --- */
for(const[deg,surf]of[[10,'road'],[15,'road'],[20,'road'],[25,'road'],
    [15,'grass'],[20,'grass'],[10,'sand'],[15,'sand']]){
  for(const[h,label]of[[SIDE,'sideways'],[UP,'facing up'],[DOWN,'facing down']]){
    const r=parked(deg,surf,h);
    ok(`parked ${label} ${deg}deg ${surf} holds 10s`,
      r.disp<0.01&&r.spd<0.01&&r.p.state.staticHold,
      'disp='+r.disp.toFixed(3)+'m');
  }
}
/* bridge-ramp-like grade (~12%) sideways, the user's scenario */
{const r=parked(7,'road',SIDE);ok('parked sideways 7deg ramp holds',
  r.disp<0.01,'disp='+r.disp.toFixed(3));}

/* --- beyond static threshold: breaks loose, gently at first --- */
{const r=parked(30,'road',SIDE);
 ok('30deg asphalt sideways breaks loose slowly',
   r.disp>0.05&&r.disp<1&&!r.p.state.staticHold,'disp='+r.disp.toFixed(2));}
{const r=parked(35,'road',SIDE);
 ok('35deg asphalt sideways slides',r.disp>0.5,'disp='+r.disp.toFixed(2));}
{const r=parked(25,'grass',SIDE);
 ok('25deg grass sideways breaks loose (grass < asphalt)',
   r.disp>0.3,'disp='+r.disp.toFixed(2));}
{const r=parked(20,'sand',SIDE);
 ok('20deg sand sideways breaks loose (sand < grass)',
   r.disp>0.5,'disp='+r.disp.toFixed(2));}

/* --- pedal semantics --- */
{const r=parked(20,'road',UP,{throttle:0,brake:1,steer:0,handbrake:true},3);
 ok('brake+handbrake facing up 20deg HOLDS (was 27m reverse)',
   r.disp<0.01&&r.p.state.staticHold,'disp='+r.disp.toFixed(3));}
{const r=parked(20,'road',SIDE,{throttle:0,brake:1,steer:0,handbrake:true},3);
 ok('brake+handbrake sideways 20deg holds',r.disp<0.01,
   'disp='+r.disp.toFixed(3));}
{const r=parked(20,'road',SIDE,{throttle:0,brake:0,steer:0,handbrake:true});
 ok('handbrake alone sideways 20deg holds 10s',r.disp<0.01,
   'disp='+r.disp.toFixed(3));}
{const r=parked(20,'road',UP,{throttle:0,brake:1,steer:0,handbrake:false},3);
 ok('brake ALONE still reverses (reverse pedal unchanged)',
   r.p.state.z<-10,'z='+r.p.state.z.toFixed(1));}
{const r=parked(20,'road',SIDE,{throttle:0,brake:0,steer:1,handbrake:false});
 ok('steer alone parked sideways does not break hold',r.disp<0.01,
   'disp='+r.disp.toFixed(3));}

/* --- hill start / drive off: throttle breaks the hold --- */
for(const deg of[20,25]){
  const r=parked(deg,'road',UP,{throttle:1,brake:0,steer:0,handbrake:false},3);
  ok(`hill start facing up ${deg}deg climbs (heavy, Rev22)`,r.p.state.z>10&&r.p.state.speed>5,
    'z='+r.p.state.z.toFixed(1)+' v='+r.p.state.speed.toFixed(1));}
{const r=parked(20,'road',SIDE,{throttle:1,brake:0,steer:0,handbrake:false},3);
 ok('throttle drives off from sideways park',r.p.state.x>10,
   'x='+r.p.state.x.toFixed(1));}
/* mid-ramp stop -> restart: hold 3 s brake+handbrake, then throttle */
{const p=createVehiclePhysics({ground:ground(11,'road'),
   spawn:{x:0,z:0,heading:UP}});
 for(let t=0;t<3;t+=1/60)
   p.step(1/60,{throttle:0,brake:1,steer:0,handbrake:true});
 const heldZ=p.state.z;
 for(let t=0;t<4;t+=1/60)
   p.step(1/60,{throttle:1,brake:0,steer:0,handbrake:false});
 ok('mid-ramp brake+hb hold then restart uphill',
   Math.abs(heldZ)<0.01&&p.state.z>20,
   'heldZ='+heldZ.toFixed(3)+' z='+p.state.z.toFixed(1));}

/* --- rolling behaviour untouched --- */
{/* coasting downhill at speed, no pedals: slope gravity full */
 const r=parked(12,'road',DOWN,NONE,2,s=>{s.vz=-8;});
 ok('coast downhill at speed still accelerates',
   r.spd>9&&!r.p.state.staticHold,'v='+r.spd.toFixed(1));}
{/* slow roll uphill, no pedals: stops and holds, no rollback */
 const p=createVehiclePhysics({ground:ground(20,'road'),
   spawn:{x:0,z:0,heading:UP}});
 p.state.vz=2;let peakZ=0;
 for(let t=0;t<5;t+=1/60){p.step(1/60,NONE);peakZ=Math.max(peakZ,p.state.z);}
 ok('slow uphill roll captures, no rollback',
   p.state.staticHold&&Math.hypot(p.state.vx,p.state.vz)<0.01&&
   peakZ-p.state.z<0.05,'peakZ='+peakZ.toFixed(2)+' z='+p.state.z.toFixed(2));}
{/* flat ground parked: unchanged, no drift */
 const r=parked(0,'road',SIDE);ok('flat parked still',r.disp<0.01,
   'disp='+r.disp.toFixed(3));}
/* burnout on an incline still enters and holds station */
{const p=createVehiclePhysics({ground:ground(15,'road'),
   spawn:{x:0,z:0,heading:SIDE}});
 for(let t=0;t<2;t+=1/60)
   p.step(1/60,{throttle:1,brake:1,steer:0,handbrake:false});
 ok('burnout on 15deg sideways incline holds station',
   p.state.burnout&&Math.hypot(p.state.x,p.state.z)<0.5,
   'disp='+Math.hypot(p.state.x,p.state.z).toFixed(2));}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
