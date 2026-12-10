/* js/systems/driveForces.js — steering, burnout state, gear
   selection, longitudinal forces (engine/brake/handbrake/drag),
   lateral grip and yaw for one physics substep (split from
   vehiclePhysics.js Rev 18). Mutates state; returns {vf,vl}
   in the OLD car frame for the caller's velocity update. */
import { clamp, approach } from './physicsDefaults.js';
import { selectGear, engineForceAt } from './gearing.js';
export function applyDriveForces(ctx){
var state=ctx.state,cfg=ctx.cfg,dims=ctx.dims,input=ctx.input,h=ctx.h;
var wg=ctx.wg,fx=ctx.fx,fz=ctx.fz,vf=ctx.vf,vl=ctx.vl;
/* --- steering: speed-sensitive lock, smoothed angle --- */
var lock=cfg.steerLockHigh+(cfg.steerLockLow-cfg.steerLockHigh)*Math.exp(-Math.abs(vf)/9);
/* Rev30: boat lock/rate for normal driving, but handbrake drift
   initiation keeps Rev18 front-tyre authority (lock x1.3, rate
   x1.7 while held) so a tap still breaks the tail loose. */
if(input.handbrake)lock*=1.3;
var targetSteer=input.steer*lock;
var rate=(Math.abs(targetSteer)>Math.abs(state.steer)?cfg.steerRate:cfg.steerReturn)
  *(input.handbrake?1.7:1);
state.steer=approach(state.steer,targetSteer,rate*h);

/* --- longitudinal forces --- */
/* incline: slope component along heading for hill torque */
var slopeF=cfg.gravity*(fx*state.gradX+fz*state.gradZ)/(1+state.gradX*state.gradX+state.gradZ*state.gradZ);
/* Heavy-car throttle tip-in (Rev 22): engine torque ramps in
   at throttleRampUp/s (mass + torque converter), lifts off
   faster. Burnout charges it fully (launch is not laggy);
   raw input still drives burnout entry, gear shift cuts and
   audio. state.throttleSmooth reset in vehiclePhysics. */
var thrRate=input.throttle>(state.throttleSmooth||0)
  ?cfg.throttleRampUp:cfg.throttleRampDown;
state.throttleSmooth=approach(state.throttleSmooth||0,
  input.throttle,thrRate*h);
/* --- burnout state (Rev 16) ---
   Enter: grounded, gas AND brake held, near standstill
   (vf > -1 so a reversing car keeps reversing; braking from
   speed with gas held falls into a burnout as it stops,
   GTA-style, instead of reversing). Exit: either pedal
   released — brake-first launches, gas-first just stops. */
var wantBurnout=state.grounded&&input.throttle>0.5&&input.brake>0.5&&
  vf>-1&&vf<cfg.burnoutEnterSpeed&&Math.abs(vl)<2.5;
if(wantBurnout&&!state.burnout){state.burnout=true;state.burnoutTime=0;}
if(state.burnout&&!wantBurnout){
  if(input.brake<=0.5&&input.throttle>0.5&&state.burnoutTime>0.35&&state.grounded)
    vf+=cfg.burnoutLaunch; /* brake release: launch */
  state.burnout=false;state.burnoutTime=0;
}
if(state.burnout){
  state.burnoutTime+=h;
  /* rear tyres spin up to slip speed; fronts stay planted */
  var slipTarget=cfg.burnoutSlipSpeed*input.throttle;
  state.rearSlip+=(slipTarget-state.rearSlip)*(1-Math.exp(-5*h));
}else{
  state.rearSlip*=Math.exp(-8*h);
  if(state.rearSlip<0.01)state.rearSlip=0;
}

/* --- GTA gear selection (shared with engineAudio/HUD) ---
   Upshift under power starts the torque-cut timer. Airborne
   keeps the gear; burnout reads neutral in audio/HUD. */
if(state.grounded&&!state.burnout&&vf>-0.3){
  var newGear=selectGear(state.gear,Math.max(0,vf),cfg);
  if(newGear>state.gear&&input.throttle>0.3&&vf>1)
    state.shiftTimer=cfg.shiftCutS;
  state.gear=newGear;
}
if(state.shiftTimer>0)state.shiftTimer=Math.max(0,state.shiftTimer-h);

if(state.grounded||state.airTime<0.25){ /* engine grace on crest flicker */
  if(state.burnout){
    state.throttleSmooth=input.throttle; /* charged for launch */
    /* Front brakes hold the car: kill planar velocity hard,
       no engine/reverse/slope creep. Yaw pivot below. */
    vf=approach(vf,0,10*h);vl=approach(vl,0,10*h);
  }else if(input.throttle>0){
    /* GTA gearing (Rev 17, gearing.js; Rev 22 heavy curve):
       asymptotic power toward 54.1 mph; ~50 mph reached
       slowly, then +1 mph creeps. No rev-limiter wall.
       Upshift = brief torque cut (shiftTimer). Downhill:
       engine force tapers to zero above vInf. */
    var cut=state.shiftTimer>0?cfg.shiftCutFactor:1;
    /* smoothed torque forward; raw when throttle is braking a
       reverse roll (vf<0) so stopping backwards stays prompt */
    var thr=vf<0?input.throttle:state.throttleSmooth;
    vf+=engineForceAt(vf,cfg)*cut*thr*h*(vf<0?1.8:1);
    /* hill torque: full below 8 m/s, tapering to 14 so the
       heavy car retains speed up steep ramps/crests instead
       of falling off a torque cliff at 8 m/s (Rev 22) */
    var hillF=clamp((14-vf)/6,0,1);
    vf+=clamp(slopeF,0,7)*cfg.hillTorque*thr*hillF*h;
    if(state.stuckTime>1.2)vf+=6*h;                       /* anti-stuck creep */
  }
  if(input.brake>0&&!state.burnout){
    /* Rev 22 heavy brakes (5.4 m/s^2) are weaker than slope
       gravity on a steep downhill (20 deg = 7.1 m/s^2), so the
       pedal first cancels the downhill slope component, then
       decelerates at brakeAccel — stops/holds on inclines at
       the same rate as flat. Flat/uphill: unchanged. */
    var brakeDecel=(cfg.brakeAccel+clamp(-slopeF,0,10))*input.brake;
    if(input.handbrake&&vf<=0.5){
      /* Rev 21: brake+handbrake at standstill is a HOLD, not
         reverse — brake the residual roll to a stop and never
         enter reverse/anti-stuck creep (staticFriction.js then
         holds the car on the slope). Brake alone still reverses. */
      vf=approach(vf,0,brakeDecel*h);
    }else if(vf>0.5)vf-=brakeDecel*h;
    else{vf=Math.max(-cfg.maxReverse,vf-cfg.reverseAccel*input.brake*h);
      vf-=clamp(-slopeF,0,7)*cfg.hillTorque*clamp((14+vf)/6,0,1)*h;
      if(state.stuckTime>1.2)vf-=6*h;}
  }
  /* Rev 31 slide-not-stop: handbrake decel is slip-aware.
     Straight (no slip) it is the full handbrakeDecel, so a
     straight pull still slows the car and the parked hold is
     untouched; as slip angle builds past ~6 deg the decel
     fades (smoothstep, full fade by ~26 deg) to
     handbrakeDriftDecel, and rolling drag lets go with it —
     holding the handbrake through a drift now sustains the
     slide instead of braking the car down. hbDrift is also
     read by the rolling-drag line below. */
  var hbDrift=0;
  if(input.handbrake){
    var slipAbs=Math.abs(Math.atan2(vl,Math.max(1,Math.abs(vf))));
    var ds=clamp((slipAbs-0.10)/0.35,0,1);
    hbDrift=ds*ds*(3-2*ds);
    var hbDecel=cfg.handbrakeDecel+
      ((cfg.handbrakeDriftDecel!=null?cfg.handbrakeDriftDecel:cfg.handbrakeDecel)
        -cfg.handbrakeDecel)*hbDrift;
    vf=approach(vf,0,hbDecel*h);
  }
  vf-=vf*Math.abs(vf)*cfg.dragCoef*h;
  var roll=cfg.rollingDrag+wg.drag*1.5;
  if(!input.throttle&&!input.brake)
    vf=approach(vf,0,roll*(input.handbrake?1-0.7*hbDrift:1)*h);
  else vf-=Math.sign(vf)*Math.min(Math.abs(vf),wg.drag*1.5*h);
  if(wg.surface==='water')vf=clamp(vf,-3,6);
}

/* --- lateral grip / drift --- */
var gripRate=(input.handbrake?cfg.handbrakeGripRate:cfg.gripRate)*wg.grip;
if(!state.grounded)gripRate=0.4;
vl*=Math.exp(-gripRate*h);

/* --- yaw: bicycle model + inertia --- */
if(state.burnout){
  /* Pivot around the FRONT axle (planted front tyres), rear
     swinging — GTA burnout turn. Rate scales with actual
     steer angle so partial lock = slow rotation. */
  var lockNow=cfg.steerLockLow;
  var targetBurnYaw=clamp(state.steer/lockNow,-1,1)*cfg.burnoutYawRate;
  state.yawRate+=(targetBurnYaw-state.yawRate)*(1-Math.exp(-6*h));
  var dHeading=state.yawRate*h;
  var pivX=state.x+fx*dims.wheelbase/2,pivZ=state.z+fz*dims.wheelbase/2;
  state.heading+=dHeading;
  state.x=pivX-Math.sin(state.heading)*dims.wheelbase/2;
  state.z=pivZ-Math.cos(state.heading)*dims.wheelbase/2;
}else{
  var targetYaw=state.grounded
    ?clamp(vf/dims.wheelbase*Math.tan(state.steer),-1.7,1.7):state.yawRate;
  if(input.handbrake&&state.grounded){
    /* Slip-damped boost (Rev 31: boost 1.15 -> 0.95, damping
       starts at ~22 deg instead of ~26): enough rotation to
       break the tail loose, easing earlier so a held
       handbrake sustains a ~35-45 deg slide at speed instead
       of winding into a big-angle spin that scrubs speed. */
    var slipNow=Math.abs(Math.atan2(vl,Math.max(1,Math.abs(vf))));
    targetYaw*=cfg.handbrakeYawBoost*
      clamp(1-Math.max(0,slipNow-0.38)*1.3,0.30,1);
  }
  /* Rev30 boat steering: normal yaw response 8 -> cfg.yawResponse
     (5); handbrake drift response stays 5 so slides still break
     loose and sustain exactly as Rev18 tuned. */
  var yawResponse=state.grounded?(input.handbrake?5:(cfg.yawResponse||8))*Math.max(0.35,wg.grip):0.6;
  state.yawRate+=(targetYaw-state.yawRate)*(1-Math.exp(-yawResponse*h));
  state.heading+=state.yawRate*h;
}

return {vf:vf,vl:vl};
}
