/* Node tests for staged bodyDynamics.js — run:
   node tests/bodyDynamics.test.mjs */
import { createBodyDynamics, BODY_DYNAMICS_DEFAULTS }
  from '../js/systems/bodyDynamics.js';

let pass=0, fail=0;
function ok(cond,name,extra=''){
  if(cond){pass++;console.log('  ok  '+name);}
  else{fail++;console.log('FAIL  '+name+' '+extra);}
}
const DEG=180/Math.PI;
function run(dyn,seconds,dt,fn){
  let o=null;const n=Math.round(seconds/dt);
  for(let i=0;i<n;i++)o=dyn.update(dt,fn(i*dt));
  return o;
}
const flat={alignmentY:1.73,alignmentPitch:0,alignmentRoll:0,speed:0,yawRate:0,grounded:true};

/* 1. defaults in the requested tuning band */
console.log('defaults');
ok(BODY_DYNAMICS_DEFAULTS.heaveHz>=0.8&&BODY_DYNAMICS_DEFAULTS.heaveHz<=1.2,'heave Hz 0.8-1.2');
ok(BODY_DYNAMICS_DEFAULTS.heaveZeta>=0.5&&BODY_DYNAMICS_DEFAULTS.heaveZeta<=0.7,'heave zeta 0.5-0.7 (Rev14 stiffer/more damped)');
ok(BODY_DYNAMICS_DEFAULTS.pitchZeta>=0.5&&BODY_DYNAMICS_DEFAULTS.rollZeta>=0.5,'pitch/roll zeta >=0.5');

/* 2. crest: alignment rises 0.8 m over 1.2 s then falls back
      (smooth bump in supportY at constant speed). Body must
      float UP relative to alignment near/after the crest,
      then settle to ~0. */
console.log('crest heave');
{
  const dyn=createBodyDynamics({});
  let peakHeave=-9,peakT=0;
  const dt=1/240;
  for(let i=0;i<240*6;i++){
    const t=i*dt;
    const y=1.73+0.8*Math.exp(-Math.pow((t-1.6)/0.55,2));
    const o=dyn.update(dt,{...flat,alignmentY:y,speed:14});
    if(o.heave>peakHeave){peakHeave=o.heave;peakT=t;}
  }
  const end=dyn.update(dt,{...flat,speed:14});
  console.log(`  peak heave ${(peakHeave*100).toFixed(1)} cm at t=${peakT.toFixed(2)}s`);
  ok(peakHeave>0.03,'body floats up over crest (>3 cm)',peakHeave);
  ok(peakHeave<0.16,'heave within travel limit',peakHeave);
  ok(Math.abs(end.heave)<0.01,'settles to ~0 after crest',end.heave);
}

/* 3. ramp: alignment pitch steps smoothly to -8 deg (uphill)
      and STAYS. Offset must transiently lag then decay to ~0 —
      never hold a stale angle (sibling-fix coordination). */
console.log('ramp entry, no stale angle');
{
  const dyn=createBodyDynamics({});
  const dt=1/240;let maxOff=0;
  for(let i=0;i<240*8;i++){
    const t=i*dt;
    const ramp=-0.14/(1+Math.exp(-(t-1)/0.18)); /* smooth -8 deg */
    const o=dyn.update(dt,{...flat,alignmentPitch:ramp,
      alignmentY:1.73+Math.max(0,t-1)*1.4,speed:10});
    maxOff=Math.max(maxOff,Math.abs(o.pitch));
    if(i===240*8-1){
      console.log(`  max pitch offset ${(maxOff*DEG).toFixed(2)} deg, final offset ${(o.pitch*DEG).toFixed(3)} deg, shell ${(o.shellPitch*DEG).toFixed(2)} deg`);
      ok(maxOff>0.01,'body lags ramp entry (visible pitch offset)',maxOff);
      ok(Math.abs(o.pitch)<0.004,'offset decays to ~0 on steady slope',o.pitch);
      ok(Math.abs(o.shellPitch-(-0.14))<0.004,'shell ends ON the slope alignment',o.shellPitch);
    }
  }
}

/* 4. brake dive + accel squat (signs: dive = +pitch nose down,
      squat = -pitch nose up) */
console.log('brake dive / accel squat');
{
  const dyn=createBodyDynamics({});
  run(dyn,0.5,1/240,()=>({...flat,speed:20}));
  let peakDive=0;
  for(let i=0;i<240*2;i++){
    const o=dyn.update(1/240,{...flat,speed:20,longAccel:-5.4}); /* Rev22 brake */
    peakDive=Math.max(peakDive,o.pitch);
  }
  console.log(`  brake dive peak ${(peakDive*DEG).toFixed(2)} deg`);
  ok(peakDive>0.05&&peakDive<0.13,'dive a few degrees, nose down (+)',peakDive);

  const dyn2=createBodyDynamics({});
  run(dyn2,0.5,1/240,()=>({...flat,speed:5}));
  let peakSquat=0;
  for(let i=0;i<240*2;i++){
    const o=dyn2.update(1/240,{...flat,speed:5,longAccel:6}); /* Rev22 launch */
    peakSquat=Math.min(peakSquat,o.pitch);
  }
  console.log(`  accel squat peak ${(peakSquat*DEG).toFixed(2)} deg`);
  ok(peakSquat<-0.035&&peakSquat>-0.11,'squat a few degrees, nose up (-)',peakSquat);
}

/* 5. corner roll: latAccel 7 m/s^2 -> several degrees lean,
      settles when straightening, wallows (overshoots back) */
console.log('corner roll');
{
  const dyn=createBodyDynamics({});
  run(dyn,0.5,1/240,()=>({...flat,speed:16}));
  let peak=0;
  for(let i=0;i<240*2.5;i++){
    const o=dyn.update(1/240,{...flat,speed:16,latAccel:7});
    peak=Math.max(peak,o.roll);
  }
  console.log(`  roll peak ${(peak*DEG).toFixed(2)} deg`);
  ok(peak>0.07&&peak<0.15,'hard corner rolls several degrees',peak);
  let minAfter=0,end=null;
  for(let i=0;i<240*4;i++){
    end=dyn.update(1/240,{...flat,speed:16,latAccel:0});
    minAfter=Math.min(minAfter,end.roll);
  }
  console.log(`  wallow overshoot ${(minAfter*DEG).toFixed(2)} deg, settled ${(end.roll*DEG).toFixed(3)} deg`);
  ok(minAfter<-0.008,'wallows past level on exit (under-damped)',minAfter);
  ok(Math.abs(end.roll)<0.004,'roll settles to ~0',end.roll);
}

/* 6. settle time: impulse heave, count zero crossings + time
      to stay under 5 mm — floaty but not forever */
console.log('settle / wallow');
{
  const dyn=createBodyDynamics({});
  dyn.update(1/240,{...flat});
  dyn.addImpulse(-0.55,0,0); /* landing thump */
  let crossings=0,prev=0,settleT=null,minH=0;
  for(let i=0;i<240*6;i++){
    const t=i/240,o=dyn.update(1/240,{...flat});
    minH=Math.min(minH,o.heave);
    if(prev!==0&&Math.sign(o.heave)!==Math.sign(prev))crossings++;
    prev=o.heave;
    if(settleT===null&&t>0.5&&Math.abs(o.heave)<0.005&&Math.abs(o.heaveVel)<0.01)settleT=t;
  }
  console.log(`  compression ${(minH*100).toFixed(1)} cm, crossings ${crossings}, settled by ${settleT&&settleT.toFixed(2)}s`);
  ok(minH<-0.03&&minH>-0.16,'landing compresses visibly, within travel (Rev14: -3.7cm, was ~-6)',minH);
  ok(crossings>=2,'oscillates a couple of times',crossings);
  ok(settleT!==null&&settleT<1.5,'settles within 1.5 s (Rev14 damping; was ~1.78 s)',settleT);
}

/* 7. frame-rate independence: same scenario at 30/60/240 Hz */
console.log('frame-rate independence');
{
  function scenario(dt){
    const dyn=createBodyDynamics({});
    let o=null;
    for(let i=0;i<Math.round(4/dt);i++){
      const t=i*dt;
      o=dyn.update(dt,{alignmentY:1.73+0.5*Math.exp(-Math.pow((t-1.2)/0.4,2)),
        alignmentPitch:-0.08/(1+Math.exp(-(t-2)/0.2)),alignmentRoll:0.03*Math.sin(t*1.3),
        speed:15,latAccel:t>2.5?5:0,longAccel:t>3?-8:2,grounded:true});
    }
    return o;
  }
  const a=scenario(1/30),b=scenario(1/60),c=scenario(1/240);
  console.log(`  heave 30/60/240: ${a.heave.toFixed(4)} ${b.heave.toFixed(4)} ${c.heave.toFixed(4)}`);
  console.log(`  pitch 30/60/240: ${a.pitch.toFixed(4)} ${b.pitch.toFixed(4)} ${c.pitch.toFixed(4)}`);
  ok(Math.abs(a.heave-c.heave)<0.01&&Math.abs(b.heave-c.heave)<0.01,'heave agrees across rates');
  ok(Math.abs(a.pitch-c.pitch)<0.01&&Math.abs(a.roll-c.roll)<0.01,'pitch/roll agree across rates');
}

/* 8. dt spikes / garbage input: no NaN, bounded */
console.log('robustness');
{
  const dyn=createBodyDynamics({});
  dyn.update(1/60,{...flat,speed:10});
  let o=dyn.update(5,{...flat,alignmentY:9,speed:10});       /* tab switch + teleport-ish */
  o=dyn.update(0,{...flat});
  o=dyn.update(NaN,{alignmentY:NaN,alignmentPitch:undefined,speed:Infinity});
  o=dyn.update(1/60,{...flat,speed:10,latAccel:1e6,longAccel:-1e6,rough:5});
  for(let i=0;i<600;i++)o=dyn.update(1/60,{...flat,speed:10});
  ok(isFinite(o.heave)&&isFinite(o.pitch)&&isFinite(o.roll),'no NaN after spikes/garbage');
  ok(Math.abs(o.heave)<0.2&&Math.abs(o.pitch)<0.2&&Math.abs(o.roll)<0.2,'bounded after garbage');
  dyn.reset();
  o=dyn.update(1/60,{...flat,speed:0});
  ok(o.heave===0&&o.pitch===0&&o.roll===0,'reset/snap zeroes offsets');
}

/* 9. airborne: offsets relax, no road excitation; wheel
      compression mirrors shell displacement, wheels untouched */
console.log('airborne + wheel compression');
{
  const dyn=createBodyDynamics({dimensions:{track:1.29,wheelbase:2.25}});
  run(dyn,0.5,1/240,()=>({...flat,speed:16}));
  run(dyn,1.5,1/240,()=>({...flat,speed:16,latAccel:7}));
  const end=run(dyn,3,1/240,()=>({alignmentY:5,alignmentPitch:-0.2,alignmentRoll:0.1,
    speed:16,grounded:false}));
  ok(Math.abs(end.roll)<0.01,'roll relaxes airborne',end.roll);
  const dyn2=createBodyDynamics({dimensions:{track:1.29,wheelbase:2.25}});
  dyn2.update(1/240,{...flat});
  dyn2.addImpulse(0,0.5,0); /* pitch kick */
  let o=null;for(let i=0;i<60;i++)o=dyn2.update(1/240,{...flat});
  const front=(o.wheelCompression[0]+o.wheelCompression[1])/2;
  const rear=(o.wheelCompression[2]+o.wheelCompression[3])/2;
  console.log(`  pitch ${(o.pitch*DEG).toFixed(2)} deg, front compression ${(front*100).toFixed(1)} cm, rear ${(rear*100).toFixed(1)} cm`);
  ok(Math.sign(front)!==Math.sign(rear)||Math.abs(front-rear)>0.01,
     'front/rear compression oppose under pitch (travel visible)');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
