/* js/systems/vehiclePhysics.js — velocity-vector car physics at
   240 Hz substeps: drive forces (driveForces.js), collision
   response (collisionResolver.js), per-wheel raycast suspension
   (suspension.js), ballistic-shadow airtime, boat shell visuals
   (bodyDynamics.js, visual only). Tuning/dimensions/input adapter
   in physicsDefaults.js (re-exported). State keeps legacy fields
   x/z/heading/speed/pitch for camera/HUD. Pure math, no THREE.
   Full history: ARCHITECTURE.md Revisions 10-18. */

import { createSuspension } from './suspension.js';
import { createBodyDynamics } from './bodyDynamics.js';
import { PHYSICS_DEFAULTS, DEFAULT_DIMENSIONS, clamp, approach } from './physicsDefaults.js';
import { createCollisionResolver } from './collisionResolver.js';
import { applyDriveForces } from './driveForces.js';
import { applySlopeGravity } from './staticFriction.js';
export { PHYSICS_DEFAULTS, DEFAULT_DIMENSIONS, inputFromKeys } from './physicsDefaults.js';

export function createVehiclePhysics(opts){
  opts=opts||{};
  var cfg={},k;
  for(k in PHYSICS_DEFAULTS)cfg[k]=PHYSICS_DEFAULTS[k];
  if(opts.config)for(k in opts.config)cfg[k]=opts.config[k];
  var dims={};
  for(k in DEFAULT_DIMENSIONS)dims[k]=DEFAULT_DIMENSIONS[k];
  if(opts.dimensions)for(k in opts.dimensions)dims[k]=opts.dimensions[k];
  var ground=opts.ground, world=opts.world||null;
  var onImpact=opts.onImpact||null;
  var spawn=opts.spawn||{x:-262.5,z:632.5,heading:Math.PI/2};
  var suspension=createSuspension({ground:ground,dimensions:dims});
  /* Boat suspension: visual shell offsets only (bodyDynamics.js).
     Never feeds physics/collision/wheels. */
  var bodyDyn=createBodyDynamics({dimensions:dims});
  var lastInfo=null; /* previous substep's suspension info (forces) */
  /* Ballistic shadow: a point that only gravity + ground pushes
     act on. While grounded it resets up to the support plane;
     when the ground falls away faster than gravity (sharp crest,
     drop-off) the shadow separates and the car launches with the
     shadow's vy — preserving ramp-exit upward velocity instead
     of the old vy=0 glue. */
  var ballY=0,ballVy=0,prevSupportY=null,shadowSync=0,gvyF=0;

  var state={x:spawn.x,z:spawn.z,y:0,bodyY:0,heading:spawn.heading,
    vx:0,vz:0,vy:0,speed:0,lateralSpeed:0,yawRate:0,steer:0,
    pitch:0,roll:0,pitchVel:0,rollVel:0,bump:0,bumpVel:0,
    shellPitch:0,shellRoll:0,
    /* suspension-audio feed (Rev15): shell offset velocities +
       touchdown event; read-only for audio, never physics */
    shellHeaveVel:0,shellPitchVel:0,shellRollVel:0,
    wheelCompression:[0,0,0,0],landingSeq:0,landingFall:0,
    grounded:true,surface:'road',grip:1,slipAngle:0,
    /* Burnout interface (Rev 16, for smoke/trails sibling):
       burnout bool, burnoutTime s held, rearSlip m/s rear-tyre
       slip speed (0 = hooked up), rearWheelSpin rad accumulated
       (rear wheels; wheelSpin stays the front/rolling value). */
    burnout:false,burnoutTime:0,rearSlip:0,rearWheelSpin:0,
    /* GTA gearing: forward gear (unbounded, HUD/audio share the
       gearing.js selection), shift torque-cut timer. */
    gear:1,shiftTimer:0,staticHold:false,throttleSmooth:0,
    /* Crash FX feed (Rev 19, crashFx.js): coalesced impact
       event + grinding scrape contact; read-only for FX. */
    impactSeq:0,impactSpeed:0,impactVT:0,impactTag:'',impactStep:0,
    impactX:0,impactZ:0,impactNX:0,impactNZ:0,impactY:0,
    scrapeVT:0,scrapeTag:'',scrapeX:0,scrapeZ:0,
    scrapeNX:0,scrapeNZ:0,scrapeY:0,scrapeTime:-1e9,
    lastImpact:0,wheelSpin:0,time:0,gradX:0,gradZ:0,airTime:0,stuckTime:0,kerbMountUntil:0};
  var centreOut={};

  var collisions=createCollisionResolver({state:state,cfg:cfg,dims:dims,
    getWorld:function(){return world;},onImpact:onImpact});
  function reset(s){
    s=s||spawn;
    state.x=s.x;state.z=s.z;state.heading=s.heading;
    state.vx=state.vz=state.vy=state.speed=state.lateralSpeed=0;
    state.yawRate=state.steer=state.pitch=state.roll=0;
    state.pitchVel=state.rollVel=state.bump=state.bumpVel=0;
    state.shellPitch=state.shellRoll=0;bodyDyn.reset();
    state.shellHeaveVel=state.shellPitchVel=state.shellRollVel=0;
    state.wheelCompression=[0,0,0,0];state.landingFall=0;
    state.gradX=state.gradZ=0;state.airTime=0;state.stuckTime=0;state.kerbMountUntil=0;
    state.burnout=false;state.burnoutTime=0;state.rearSlip=0;state.rearWheelSpin=0;
    state.gear=1;state.shiftTimer=0;state.staticHold=false;state.throttleSmooth=0;
    state.impactSpeed=0;state.impactVT=0;state.impactTag='';
    state.scrapeVT=0;state.scrapeTag='';state.scrapeTime=-1e9;
    state.grounded=true;state.justLanded=0;collisions.resetIgnore();
    if(ground){
      suspension.reset(state); /* snap pose to the contact plane */
      state.y=state.bodyY;ballY=state.y;ballVy=0;prevSupportY=state.y;shadowSync=0.12;
      lastInfo=suspension.info;
    }
  }

  function substep(h,input){
    state.time+=h;
    var fx=Math.sin(state.heading),fz=Math.cos(state.heading);
    var lx=fz,lz=-fx;
    var vf=state.vx*fx+state.vz*fz, vl=state.vx*lx+state.vz*lz;
    var vf0=vf, vl0=vl;
    /* Surface factors for this substep's forces come from the
       PREVIOUS substep's suspension info (never sample twice). */
    var wg=lastInfo||{grip:1,drag:0,rough:0,surface:state.surface};
    state.surface=wg.surface;state.grip=wg.grip;

    var _df=applyDriveForces({state:state,cfg:cfg,dims:dims,input:input,h:h,
      wg:wg,fx:fx,fz:fz,vf:vf,vl:vl});
    vf=_df.vf;vl=_df.vl;

    /* Apply force deltas in the OLD car frame. Velocity itself
       stays in world space while the heading rotates under it —
       that mismatch is exactly what lateral grip then eats, and
       what becomes drift when grip is low (handbrake/grass). */
    state.vx+=fx*(vf-vf0)+lx*(vl-vl0);
    state.vz+=fz*(vf-vf0)+lz*(vl-vl0);

    /* --- slope gravity + static-friction hold (staticFriction.js;
       front brakes hold during burnout) --- */
    if(state.grounded&&!state.burnout){
      var c=ground.sample(state.x,state.z,state.y,centreOut);
      state.gradX=c.gradX||0;state.gradZ=c.gradZ||0; /* incline: feeds collision.js local-ground band */
      applySlopeGravity(state,cfg,input,wg,h,state.gradX,state.gradZ);
    }else state.staticHold=false;

    var prevX=state.x,prevZ=state.z,prevY=state.y;
    state.x+=state.vx*h;state.z+=state.vz*h;
    state.x=clamp(state.x,cfg.bounds.minX,cfg.bounds.maxX);
    state.z=clamp(state.z,cfg.bounds.minZ,cfg.bounds.maxZ);

    collisions.resolve(h);

    /* --- suspension: per-wheel raycast contacts -> body pose ---
       Runs ONCE per substep, after position + collisions.
       Suspension owns state.bodyY/pitch/roll from here. */
    var info=suspension.update(state,h,false,!state.grounded);
    lastInfo=info;
    state.surface=info.surface;state.grip=info.grip;

    /* --- vertical: grounded follow / launch / airborne / landing ---
       AIRTIME (user: "catch air on steep drop offs"): the old code
       glued y to supportY and zeroed vy, so the car vacuumed itself
       down every crest/drop. Now a ballistic shadow (ballY/ballVy)
       integrates gravity while grounded and is only pushed UP by
       the ground; separation > launchGap = launch with real vy.
       Gentle crests (ground downward accel < gravity) never
       separate; sharp crests/ledges do. Planar steep descents never
       separate either (shadow falls faster than the linear support
       and resets every substep) — no false air downhill. */
    var planarSpd=Math.sqrt(state.vx*state.vx+state.vz*state.vz);
    if(state.grounded){
      if(info.contactCount>0&&info.supportY>prevY+0.85){
        /* sudden step up with no collider (cliff, deck side): wall.
           incline: cancel motion, never reverse it (reversal +
           engine = oscillation trap against lips/steps). */
        state.x=prevX;state.z=prevZ;
        state.vx*=0.1;state.vz*=0.1;
        info=suspension.update(state,h,false,false);lastInfo=info;
        ballY=info.supportY;ballVy=0;prevSupportY=info.supportY;
      }
      var gvy=prevSupportY===null?0
        :clamp((info.supportY-prevSupportY)/h,-22,14);
      prevSupportY=info.supportY;
      /* Filtered support vy: raw derivative spikes on step edges
         (kerb/pad lips) would kick the shadow into false launches;
         sustained ramp vy passes the 40 ms filter. */
      gvyF+=(gvy-gvyF)*(1-Math.exp(-h/0.04));
      if(shadowSync>0){
        /* Spawn/landing sync: shadow vy starts unknown (0) while a
           slope's support vy may be -7 — without sync the shadow
           falsely separates downhill. Brief grounded sync, then
           pure ballistic-shadow rules take over. */
        shadowSync-=h;ballY=info.supportY;ballVy=gvy;gvyF=gvy;
      }else{
        ballVy-=cfg.gravity*h;ballY+=ballVy*h;
      }
      if(ballY<=info.supportY){
        ballY=info.supportY;
        if(gvyF>ballVy)ballVy=gvyF; /* ground can only push shadow up */
      }
      /* Ledge: a whole axle unsupported over a real drop. supportY
         is neutral-contaminated there (unsupported wheels contribute
         plane height), so the shadow alone would launch late. */
      /* Absolute drop below support, not below extrapolated plane:
         a crest kink also puts front wheels below the uphill plane
         extrapolation, and must launch via the shadow (with vy),
         not the ledge path. */
      var frontOff=!info.contacts[0]&&!info.contacts[1]&&
        info.wheelY[0]<info.supportY-cfg.ledgeDrop;
      var rearOff=!info.contacts[2]&&!info.contacts[3]&&
        info.wheelY[2]<info.supportY-cfg.ledgeDrop;
      var launch=info.contactCount===0||info.supportY<state.y-0.38||
        (shadowSync<=0&&planarSpd>cfg.launchMinSpeed&&
         (ballY>info.supportY+cfg.launchGap||frontOff||rearOff));
      if(launch){
        state.grounded=false;
        state.vy=ballVy;               /* preserve ramp-exit vy */
        state.y=Math.max(state.y,ballY);
        state.bodyY=state.y;
      }else{
        state.y=info.supportY;state.vy=gvyF;
      }
    }
    if(!state.grounded){
      state.vy-=cfg.gravity*h;
      state.y+=state.vy*h;
      state.bodyY=state.y; /* pose follows arc, not ground below */
      /* Landing plane: highest wheel ground not overhead (a deck
         above the car — under-bridge jump — is never landed on).
         240 Hz + vy cap by gravity: <=~0.11 m/substep even falling
         the full bridge height, so no deck tunnelling. */
      var landY=-Infinity;
      for(var wi=0;wi<4;wi++)
        if(info.wheelY[wi]<=state.y+0.35&&info.wheelY[wi]>landY)
          landY=info.wheelY[wi];
      if(landY>-Infinity&&state.vy<1&&state.y<=landY+0.02){
        var fall=Math.max(0,-state.vy);
        state.y=landY;state.vy=0;state.grounded=true;
        state.justLanded=0.25;
        ballY=landY;ballVy=0;prevSupportY=landY;shadowSync=0.08;
        /* Re-sample grounded (not snap): pitch/roll spring level
           over the landing blend instead of teleporting. */
        info=suspension.update(state,h,false,false);lastInfo=info;
        state.y=info.supportY;
        if(fall>=1.2){state.landingSeq++;state.landingFall=fall;} /* creak hook */
        if(fall>2){
          var keep=clamp(1-Math.max(0,fall-3.5)*0.045,0.55,1);
          state.vx*=keep;state.vz*=keep;
          state.bumpVel-=fall*0.15; /* landing thump -> boat layer */
          state.lastImpact=fall;
          state.impactSeq++;state.impactSpeed=fall;state.impactVT=0;
          state.impactTag='landing';state.impactStep=0;
          state.impactX=state.x;state.impactZ=state.z;
          state.impactNX=0;state.impactNZ=0;state.impactY=state.y;
          if(onImpact)onImpact({speed:fall,tag:'landing',x:state.x,z:state.z});
        }
      }
    }

    state.airTime=state.grounded?0:state.airTime+h;
    var _driving=input.throttle>0||input.brake>0;
    var _spd0=Math.sqrt(state.vx*state.vx+state.vz*state.vz);
    state.stuckTime=(_driving&&state.grounded&&!state.burnout&&_spd0<0.4)?state.stuckTime+h:0;

    /* --- shell-only visuals: weight transfer + bump ---
       Applied to the body subgroup in vehicle.js; the group pose
       (bodyY/pitch/roll from suspension) never sees these, so a
       kerb bump or accel squat cannot lift a tyre. */
    fx=Math.sin(state.heading);fz=Math.cos(state.heading);lx=fz;lz=-fx;
    vf=state.vx*fx+state.vz*fz;vl=state.vx*lx+state.vz*lz;
    state.speed=vf;state.lateralSpeed=vl;
    state.slipAngle=Math.atan2(vl,Math.max(1,Math.abs(vf)));
    /* Boat layer: offsets around the CURRENT alignment pose
       (state.bodyY/pitch/roll). bumpVel is now an impulse queue:
       kerb mounts and landings elsewhere add to it, we consume
       it here as a heave thump. */
    if(state.bumpVel!==0){bodyDyn.addImpulse(state.bumpVel*0.18,0,0); /* Rev14: was 0.3 */state.bumpVel=0;}
    var dyn=bodyDyn.update(h,{
      alignmentY:state.bodyY,alignmentPitch:state.pitch,
      alignmentRoll:state.roll,speed:vf,yawRate:state.yawRate,
      rough:info.rough,grounded:state.grounded});
    state.shellPitch=dyn.pitch;state.shellRoll=dyn.roll;
    state.bump=dyn.heave;
    state.shellHeaveVel=dyn.heaveVel;state.shellPitchVel=dyn.pitchVel;
    state.shellRollVel=dyn.rollVel;
    state.wheelCompression=dyn.wheelCompression;
    state.wheelSpin+=vf/dims.wheelRadius*h;
    state.rearWheelSpin+=(vf+state.rearSlip)/dims.wheelRadius*h;
  }

  function step(dt,input){
    if(!ground)throw new Error('vehiclePhysics: ground sampler required');
    dt=clamp(dt,0,0.05);
    var n=Math.min(cfg.maxSubsteps,Math.max(1,Math.ceil(dt/cfg.substep)));
    var h=dt/n;
    for(var i=0;i<n;i++)substep(h,input);
    return state;
  }

  reset(spawn);
  return {
    state:state,step:step,reset:reset,
    setWorld:function(w){world=w;},
    /* REVISION 11: swap the ground under both physics (centre
       slope sample) and suspension (wheel contacts) — main.js
       calls this with the raycast ground once the model index
       is built. */
    setGround:function(g){ground=g;suspension.setGround(g);},
    getSuspensionInfo:function(){return suspension.info;},
    getBodyDynamics:function(){return bodyDyn.out;},
    suspension:suspension,
    setDimensions:function(d){for(var k2 in d)dims[k2]=d[k2];suspension.setDimensions(d);},
    dimensions:dims,config:cfg,
    applyPose:function(group){
      /* bodyY ONLY — bump is shell-visual now (vehicle.js). */
      group.position.set(state.x,state.bodyY,state.z);
      group.rotation.order='YXZ';
      group.rotation.y=state.heading;
      group.rotation.x=state.pitch;
      group.rotation.z=state.roll;
    }
  };
}
