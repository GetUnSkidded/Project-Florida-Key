/* js/systems/bodyDynamics.js — heavy floaty "boat" body motion
   (visual only). A sprung-mass layer composed ON TOP of the
   ground-alignment pose owned by suspension.js:

     final shell pose = alignment pose + dynamics offsets
     (heave m, pitch rad, roll rad — all decaying to 0)

   The alignment pose (suspension info.y / .pitch / .roll, the
   least-squares plane through the four tyre contacts) is an
   INPUT, never written back. Physics, collision, raycast contact
   and the wheel meshes never see these offsets, so tyres stay
   planted exactly as in v1.0 and no stuck spot can be created.
   The shell (body + cabin / El Camino costume) floats above the
   wheels, so suspension travel is visible as body-vs-wheel gap.

   Model, per channel (heave / pitch / roll), a classic
   second-order spring-damper for the offset x from alignment:

     x'' = -w^2 (x - xEq) - 2*zeta*w x' - gain * aBase

   - w = 2*pi*f, f ~1.0-1.15 Hz: still land-yacht soft.
   - zeta ~0.6 (Rev14, was ~0.3): user feedback was the shell
     "moving around everywhere and takes a while to calm down" —
     now it floats/rolls/dives once and settles in ~1
     oscillation instead of wallowing. Excitation gains and
     roughness shake reduced to match.
   - aBase = acceleration of the alignment pose itself (2nd
     derivative of alignment y/pitch/roll, low-pass filtered).
     This is the road excitation: entering a ramp, cresting,
     camber changes throw the body relative to the deck, then it
     settles back onto the (possibly still sloped) alignment.
     On a constant slope aBase = 0 and offsets decay to the
     accel equilibria below — this layer can NEVER hold a stale
     ramp angle, because it only ever offsets the CURRENT
     alignment pose and its own state relaxes to ~0.
   - xEq from weight transfer: pitch squat under acceleration /
     dive under braking, roll leaning OUT of corners, slight
     heave compression under hard accel/brake.
   - Roughness feeds a small deterministic heave excitation;
     kerb strikes / landings enter via addImpulse().

   Sign conventions match suspension.js / applyPose (YXZ):
   pitch rotation.x, nose up = negative; roll rotation.z,
   +x side up = positive. So acceleration squat (nose up) is
   negative pitch, brake dive positive; roll equilibrium keeps
   the sign of the old shellRoll (yawRate*speed), which leaned
   the shell out of corners.

   Pure math, no THREE, imports nothing. Frame-rate independent:
   update() substeps internally at <= 1/480 s and clamps dt, so
   30/60/144 Hz callers (or the 240 Hz physics substep) agree. */

export var BODY_DYNAMICS_DEFAULTS={
  /* --- spring rates: frequency Hz + damping ratio per channel.
     Lower f = floatier/heavier; lower zeta = more wallow. --- */
  heaveHz:1.15, heaveZeta:0.62,
  pitchHz:1.05, pitchZeta:0.60,
  rollHz:1.00,  rollZeta:0.58,

  /* --- road excitation gains: how strongly alignment-pose
     acceleration (crest, ramp entry, camber) throws the body.
     1.0 = true base-excited sprung mass. --- */
  heaveExcitation:0.20,
  pitchExcitation:0.30,
  rollExcitation:0.55,
  /* low-pass (Hz) on the estimated alignment acceleration;
     kills raycast jitter while passing real crest/ramp motion */
  baseAccelFilterHz:6,
  /* clamps on estimated base acceleration (units/s^2, rad/s^2) */
  maxBaseHeaveAccel:9, maxBaseAngleAccel:9,

  /* --- weight-transfer equilibria --- */
  pitchPerAccel:0.0085,   /* rad per m/s^2 long. accel (Rev 22
                             heavy pedals: engine ~7, brake 5.4
                             m/s^2 — gain raised from 0.0038 so
                             dive/squat stay boat-like despite the
                             weaker forces: brake eq ~2.6 deg,
                             squat eq ~3.4 deg, peaks ~1.35x) */
  rollPerLatAccel:0.0120, /* rad per m/s^2 lateral accel:
                             hard corner ~7 m/s^2 -> 5.2 deg eq, ~7 deg peak lean-out */
  heavePerAccel:0.007,  /* Rev 22: was 0.0035, same reason */   /* m compression per m/s^2 |long. accel| */
  maxPitchEq:0.07,        /* rad equilibrium clamps */
  maxRollEq:0.09,
  maxHeaveEq:0.055,       /* m */

  /* --- travel limits (soft stops): beyond these an extra stiff
     spring pushes back, so the shell can never bury a wheel arch
     or clip the deck, however hard the excitation. --- */
  heaveLimit:0.13,        /* m up/down vs alignment plane */
  pitchLimit:0.13,        /* rad ~7.4 deg */
  rollLimit:0.14,         /* rad ~8.0 deg */
  softStopStiffness:1600,  /* extra 1/s^2 per unit beyond limit */

  /* --- roughness: deterministic heave shake scaled by the
     suspension rough factor and speed (replaces the old bump
     spring; amplitude in m/s^2 of excitation). --- */
  roughGain:1.4,

  /* --- integration --- */
  maxDt:0.1,              /* s; tab-switch spikes are clamped */
  substep:1/480           /* s; internal fixed step ceiling */
};

/* Wheel order matches suspension.js: 0:(+x,+z) 1:(-x,+z)
   2:(+x,-z) 3:(-x,-z), +z = nose. Used only to report per-wheel
   suspension compression for strut/arch visuals. */
var WHEEL_SIGNS=[[1,1],[-1,1],[1,-1],[-1,-1]];

function clamp(v,a,b){return v<a?a:(v>b?b:v);}
function finite(v,d){return (typeof v==='number'&&isFinite(v))?v:d;}

export function createBodyDynamics(opts){
  opts=opts||{};
  var cfg={},k;
  for(k in BODY_DYNAMICS_DEFAULTS)cfg[k]=BODY_DYNAMICS_DEFAULTS[k];
  if(opts.config)for(k in opts.config)cfg[k]=opts.config[k];
  var dims=opts.dimensions||{};
  var halfTrack=(dims.track||1.29)/2;
  var halfBase=(dims.wheelbase||2.25)/2;

  var wH=2*Math.PI*cfg.heaveHz, wP=2*Math.PI*cfg.pitchHz,
      wR=2*Math.PI*cfg.rollHz;

  /* offset state (the whole point: these relax to ~0) */
  var heave=0,heaveVel=0,pitch=0,pitchVel=0,roll=0,rollVel=0;
  /* alignment-pose tracking for base acceleration */
  var prevAlign=null;             /* {y,pitch,roll} */
  var alignVel={y:0,pitch:0,roll:0};
  var baseAccel={y:0,pitch:0,roll:0};   /* filtered */
  /* longitudinal accel estimation from speed */
  var prevSpeed=null,longAccel=0;
  var time=0;

  var out={
    heave:0,pitch:0,roll:0,
    heaveVel:0,pitchVel:0,rollVel:0,
    /* final shell pose = alignment + offsets (convenience) */
    shellY:0,shellPitch:0,shellRoll:0,
    /* per-wheel suspension compression (m, + = compressed)
       caused by the shell offset at that corner. Wheels
       themselves stay planted; use this only for struts,
       arch gap, or if a wheel mesh is parented to the shell
       (then its local y offset is -compression). */
    wheelCompression:[0,0,0,0],
    longAccel:0,latAccel:0
  };

  function reset(){
    heave=heaveVel=pitch=pitchVel=roll=rollVel=0;
    prevAlign=null;prevSpeed=null;longAccel=0;
    alignVel.y=alignVel.pitch=alignVel.roll=0;
    baseAccel.y=baseAccel.pitch=baseAccel.roll=0;
    publish(0,0,0);
  }

  /* External thumps: kerb mount, landing, collision. Velocities
     are added to the offset state (m/s, rad/s). Landing example:
     addImpulse(-fall*0.10, 0, 0) compresses then rebounds. */
  function addImpulse(hv,pv,rv){
    heaveVel+=finite(hv,0);pitchVel+=finite(pv,0);rollVel+=finite(rv,0);
  }

  function softStop(x,limit){
    var over=Math.abs(x)-limit;
    return over>0?-Math.sign(x)*over*cfg.softStopStiffness:0;
  }

  function publish(alignY,alignPitch,alignRoll){
    out.heave=heave;out.pitch=pitch;out.roll=roll;
    out.heaveVel=heaveVel;out.pitchVel=pitchVel;out.rollVel=rollVel;
    out.shellY=alignY+heave;
    out.shellPitch=alignPitch+pitch;
    out.shellRoll=alignRoll+roll;
    for(var i=0;i<4;i++){
      /* shell-plane displacement at this corner (small angle,
         same form suspension.js uses for its plane height):
         dy = heave + x*sin(roll) - z*sin(pitch) */
      var dy=heave+WHEEL_SIGNS[i][0]*halfTrack*Math.sin(roll)
                  -WHEEL_SIGNS[i][1]*halfBase*Math.sin(pitch);
      out.wheelCompression[i]=-dy;
    }
    out.longAccel=longAccel;
  }

  /* input: {
       alignmentY, alignmentPitch, alignmentRoll  (suspension info)
       speed        forward speed m/s (signed)
       yawRate      rad/s            } or latAccel directly
       latAccel     m/s^2 (optional; default yawRate*speed)
       longAccel    m/s^2 (optional; default d(speed)/dt filtered)
       rough        0..1 suspension roughness (optional)
       grounded     bool (default true); airborne kills road
                    excitation + weight transfer, offsets relax
       snap         true on spawn/teleport/landing-snap: zero
                    the offsets and re-seed alignment tracking
     } */
  function update(dt,input){
    input=input||{};
    var aY=finite(input.alignmentY,0);
    var aP=finite(input.alignmentPitch,0);
    var aR=finite(input.alignmentRoll,0);
    var speed=finite(input.speed,0);
    var grounded=input.grounded!==false;
    dt=clamp(finite(dt,0),0,cfg.maxDt);

    if(input.snap||!prevAlign){
      heave=heaveVel=pitch=pitchVel=roll=rollVel=0;
      prevAlign={y:aY,pitch:aP,roll:aR};
      alignVel.y=alignVel.pitch=alignVel.roll=0;
      baseAccel.y=baseAccel.pitch=baseAccel.roll=0;
      prevSpeed=speed;longAccel=0;
      publish(aY,aP,aR);
      return out;
    }
    if(dt<=0){publish(aY,aP,aR);return out;}
    time+=dt;

    /* --- alignment base acceleration (road excitation) ---
       Finite-difference the alignment pose, low-pass both the
       velocity and the resulting acceleration. A constant slope
       or steady camber gives exactly 0 -> no stale angle. */
    var rawVelY=(aY-prevAlign.y)/dt;
    var rawVelP=(aP-prevAlign.pitch)/dt;
    var rawVelR=(aR-prevAlign.roll)/dt;
    var fA=1-Math.exp(-2*Math.PI*cfg.baseAccelFilterHz*dt);
    var accY=(rawVelY-alignVel.y)/dt;
    var accP=(rawVelP-alignVel.pitch)/dt;
    var accR=(rawVelR-alignVel.roll)/dt;
    alignVel.y+=(rawVelY-alignVel.y)*fA;
    alignVel.pitch+=(rawVelP-alignVel.pitch)*fA;
    alignVel.roll+=(rawVelR-alignVel.roll)*fA;
    if(grounded){
      baseAccel.y+=(clamp(accY,-cfg.maxBaseHeaveAccel,
                              cfg.maxBaseHeaveAccel)-baseAccel.y)*fA;
      baseAccel.pitch+=(clamp(accP,-cfg.maxBaseAngleAccel,
                                  cfg.maxBaseAngleAccel)-baseAccel.pitch)*fA;
      baseAccel.roll+=(clamp(accR,-cfg.maxBaseAngleAccel,
                                 cfg.maxBaseAngleAccel)-baseAccel.roll)*fA;
    }else{
      baseAccel.y=baseAccel.pitch=baseAccel.roll=0;
    }
    prevAlign.y=aY;prevAlign.pitch=aP;prevAlign.roll=aR;

    /* --- weight-transfer equilibria --- */
    if(input.longAccel!==undefined){
      longAccel=finite(input.longAccel,0);
    }else if(prevSpeed!==null){
      var rawAcc=(speed-prevSpeed)/dt;
      /* filter: throttle/brake steps become a smooth load-up,
         collision speed scrubs don't slam the nose */
      longAccel+=(clamp(rawAcc,-22,22)-longAccel)*
                 (1-Math.exp(-dt/0.09));
    }
    prevSpeed=speed;
    var latAccel=input.latAccel!==undefined?finite(input.latAccel,0)
                 :finite(input.yawRate,0)*speed;
    out.latAccel=latAccel;

    var eqHeave=0,eqPitch=0,eqRoll=0,roughAcc=0;
    if(grounded){
      /* squat: nose up = negative pitch under +accel;
         dive: nose down = positive pitch under braking */
      eqPitch=clamp(-longAccel*cfg.pitchPerAccel,
                    -cfg.maxPitchEq,cfg.maxPitchEq);
      eqRoll=clamp(latAccel*cfg.rollPerLatAccel,
                   -cfg.maxRollEq,cfg.maxRollEq);
      eqHeave=clamp(-Math.abs(longAccel)*cfg.heavePerAccel,
                    -cfg.maxHeaveEq,0);
      var rough=clamp(finite(input.rough,0),0,1);
      if(rough>0){
        var spdF=Math.min(1,Math.abs(speed)/14);
        roughAcc=Math.sin(time*23+speed*1.7)*rough*spdF*cfg.roughGain;
      }
    }

    /* --- integrate offsets (semi-implicit Euler, substepped) --- */
    var n=Math.max(1,Math.ceil(dt/cfg.substep));
    var h=dt/n;
    for(var s=0;s<n;s++){
      heaveVel+=(-wH*wH*(heave-eqHeave)-2*cfg.heaveZeta*wH*heaveVel
                 -cfg.heaveExcitation*baseAccel.y+roughAcc
                 +softStop(heave,cfg.heaveLimit))*h;
      heave+=heaveVel*h;
      pitchVel+=(-wP*wP*(pitch-eqPitch)-2*cfg.pitchZeta*wP*pitchVel
                 -cfg.pitchExcitation*baseAccel.pitch
                 +softStop(pitch,cfg.pitchLimit))*h;
      pitch+=pitchVel*h;
      rollVel+=(-wR*wR*(roll-eqRoll)-2*cfg.rollZeta*wR*rollVel
                -cfg.rollExcitation*baseAccel.roll
                +softStop(roll,cfg.rollLimit))*h;
      roll+=rollVel*h;
    }

    publish(aY,aP,aR);
    return out;
  }

  return {update:update,reset:reset,addImpulse:addImpulse,
          out:out,config:cfg};
}
