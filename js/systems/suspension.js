/* js/systems/suspension.js — per-wheel ground contact + body pose
   that keeps the tyres ON the surface on inclines, declines,
   crests, camber and kerbs. Replaces vehiclePhysics' old
   wheelGround() averaging + soft pitch/roll springs + exponential
   bodyY smoothing, which together guaranteed visible float:
   - bodyY lagged the deck by (vertical speed)/14 — ~14 cm at
     20 m/s up a 10% ramp;
   - pitch/roll springs (wn~6.5 rad/s) took ~0.6 s to match a
     ramp, a 5 deg pitch error = ~10 cm gap at the axle;
   - wheels were rigid in the body group, so on any non-planar
     contact (crest, camber, one wheel on a kerb) at least one
     tyre had to float or sink.
   Model here:
   - each wheel samples the ground (raycast exact on the model,
     terrain fallback off it) at its own XZ, with its OWN previous
     contact height as refY (multi-level safe per wheel);
   - body height/pitch/roll = least-squares plane through the four
     contact points (exact for the rectangle: means + atan2), so
     on any planar slope the pose is correct THIS substep;
   - soft springs with target-velocity FEEDFORWARD track the
     plane: ramps/crests (sustained target motion) are followed
     with near-zero lag, while step features (pad/kerb edges,
     seams) are spread over ~0.3 s instead of snapping the body
     (Rev 14 chassis softening — the old stiff spring + 3 cm /
     0.008 rad hard clamp TELEPORTED the pose across step edges,
     which is the jolt the user felt on every bump). A wide
     safety clamp (8 cm / 0.05 rad) only bounds pathological
     error; per-wheel offsets absorb the transient residual so
     tyres stay planted while the body catches up;
   - each wheel mesh gets an individual visual offset
     (compression/droop) absorbing the non-planar residual, so
     all four tyres touch even when the contacts aren't coplanar.
   Weight-transfer pitch/roll and roughness bump are NOT applied
   here — they belong on the body-shell subgroup in vehicle.js so
   they can never lift a tyre. Pure math, no THREE, imports
   nothing; ground sampler and dimensions are injected.
   INTERFACE (task 20 / boat-suspension sibling): this module owns
   the GROUND-ALIGNMENT pose only — state.bodyY/pitch/roll is the
   contact-plane pose, correct the same substep at any grade,
   with info.{y,pitch,roll} the exact target, info.wheelY the raw
   per-wheel ground heights, info.expectedY the body-plane height
   at each wheel, info.contacts/wheelOffsets per wheel. Visual
   body dynamics (floaty pitch/roll/heave lag) must compose ON
   TOP of this pose in the shell subgroup (shellPitch/shellRoll/
   bump), never write state.pitch/roll/bodyY: the support-band
   test reads state.pitch/roll to locate the expected plane, so
   feeding lagged angles back in would reintroduce contact
   rejection on steep grades. */
import { SUSPENSION_DEFAULTS, DEFAULT_DIMENSIONS } from './suspensionDefaults.js';
export { SUSPENSION_DEFAULTS, DEFAULT_DIMENSIONS } from './suspensionDefaults.js';


/* Wheel order everywhere (physics, vehicle.js wheel meshes):
   0:(+x,+z) 1:(-x,+z) 2:(+x,-z) 3:(-x,-z) in car local space,
   +z = nose. Local +x maps to world (cos h, -sin h) via
   lx=fz, lz=-fx with forward f=(sin h, cos h) — same convention
   as vehiclePhysics.wheelGround(). */

function clamp(v,a,b){return v<a?a:(v>b?b:v);}

export function createSuspension(opts){
  opts=opts||{};
  if(!opts.ground)throw new Error('suspension: ground sampler required');
  var cfg={},k;
  for(k in SUSPENSION_DEFAULTS)cfg[k]=SUSPENSION_DEFAULTS[k];
  if(opts.config)for(k in opts.config)cfg[k]=opts.config[k];
  var dims={};
  for(k in DEFAULT_DIMENSIONS)dims[k]=DEFAULT_DIMENSIONS[k];
  if(opts.dimensions)for(k in opts.dimensions)dims[k]=opts.dimensions[k];
  var ground=opts.ground;

  var prevH=[null,null,null,null];   /* per-wheel previous contact y */
  var prevTarget=null;               /* Rev14 feedforward tracking */
  var targetVel={y:0,pitch:0,roll:0};
  var samples=[{},{},{},{}];
  var info={y:0,pitch:0,roll:0,supportY:0,contactCount:0,
    contacts:[0,0,0,0],wheelOffsets:[0,0,0,0],wheelY:[0,0,0,0],
    expectedY:[0,0,0,0],
    maxResidual:0,grip:1,drag:0,rough:0,surface:'road',rayHits:0};

  function reset(state){
    for(var i=0;i<4;i++)prevH[i]=null;
    prevTarget=null;targetVel.y=targetVel.pitch=targetVel.roll=0;
    if(state)update(state,0,true);
  }

  /* state: {x,z,y,heading,pitch,roll,pitchVel,rollVel,bodyY,grounded}
     Mutates state.bodyY/pitch/roll (+velocities) and returns info.
     state.y itself stays owned by vehiclePhysics' vertical logic;
     when grounded it should set state.y = info.supportY. */
  function update(state,dt,snap,airborne){
    var fx=Math.sin(state.heading),fz=Math.cos(state.heading);
    var lx=fz,lz=-fx;
    var hw=dims.track/2,hl=dims.wheelbase/2;
    var offs=[[hw,hl],[-hw,hl],[hw,-hl],[-hw,-hl]];
    var refBase=(state.bodyY!==undefined?state.bodyY:state.y);
    var grip=0,drag=0,rough=0,rayHits=0;
    var h=[0,0,0,0],support=[false,false,false,false],supportCount=0;

    for(var i=0;i<4;i++){
      var wx=state.x+lx*offs[i][0]+fx*offs[i][1];
      var wz=state.z+lz*offs[i][0]+fz*offs[i][1];
      var refY=prevH[i]!==null?prevH[i]:refBase;
      if(snap)refY=null;                 /* spawn/teleport: trust deck */
      var s=ground.sample(wx,wz,refY,samples[i]);
      h[i]=s.y;info.wheelY[i]=s.y;
      grip+=s.grip;drag+=s.drag;rough+=s.rough;
      if(s.rayHit)rayHits++;
      /* Expected contact height = current body PLANE at this wheel,
         not the body centre. The band used to be measured from the
         centre, so on any grade steeper than atan(0.45/1.125)=21.8
         deg the downhill axle sat >contactBandDown below centre and
         was rejected as "no support" every substep; its prevH then
         froze, the raycast stepUp rule rejected the real deck as
         overhead once the car climbed 0.55 m past the stale ref,
         and the axle never recovered — body latched at exactly
         atan(0.9/wheelbase)=21.8 deg nose-up on the flat top
         (user photo, 2026-12-08). Against the plane, a steep-ramp
         contact is ~0 from expected at any grade. */
      var expected=refBase+offs[i][0]*Math.sin(state.roll||0)
                          -offs[i][1]*Math.sin(state.pitch||0);
      info.expectedY[i]=expected;
      /* A contact far above the plane is a wall face the ray found
         (deck side, barrier top) — not support. Far below = the
         wheel is over an edge/drop — no support, droop handles it. */
      support[i]=snap||(s.y<=expected+cfg.contactBandUp&&
                        s.y>=expected-cfg.contactBandDown);
      if(support[i]){supportCount++;prevH[i]=s.y;}
      else prevH[i]=expected; /* anti-latch: never let the raycast
         refY go stale — re-anchor it to the body plane so the next
         sample can find the deck again. A deck genuinely overhead
         (under-bridge) is still >stepUp above the plane and stays
         rejected, so the multi-level rule is preserved. */
      info.contacts[i]=support[i]?1:0;
    }
    info.grip=grip/4;info.drag=drag/4;info.rough=rough/4;
    info.surface=samples[0].surface;info.rayHits=rayHits;
    info.contactCount=supportCount;

    /* Plane fit. Unsupported wheels contribute EXACTLY the body
       plane height at that wheel — fully pitch/roll-neutral.
       Clamping their sample into a band instead manufactures a
       phantom contact offset from the plane: centre-clamped at
       centre-0.45 it was the other half of the 21.8 deg latch
       (fixed-point pitch atan(0.9/wheelbase)); plane-clamped at
       plane-0.45 it runs away in roll when one side hangs over a
       drop (phantom follows the plane down). Neutral contribution
       + droop travel is the correct edge behaviour; any visual
       tip toward a drop belongs to the shell dynamics layer. */
    var hc=[0,0,0,0];
    for(var j=0;j<4;j++)
      hc[j]=support[j]?h[j]:info.expectedY[j];
    var mean=(hc[0]+hc[1]+hc[2]+hc[3])/4;
    var front=(hc[0]+hc[1])/2,rear=(hc[2]+hc[3])/2;
    var sideP=(hc[0]+hc[2])/2,sideM=(hc[1]+hc[3])/2;
    /* Sign conventions match vehiclePhysics/applyPose rotation
       order YXZ: rotation.x=pitch (nose up = negative),
       rotation.z=roll (+x side up = positive). */
    var targetY=mean+cfg.rideHeight;
    var targetPitch=Math.atan2(rear-front,dims.wheelbase);
    var targetRoll=Math.atan2(sideP-sideM,dims.track);
    info.supportY=mean;info.y=targetY;
    info.pitch=targetPitch;info.roll=targetRoll;

    if(airborne&&!snap&&dt>0){
      /* AIRTIME: ballistic pose owned by vehiclePhysics (state.y/vy).
         Do NOT spring bodyY/pitch/roll toward the ground plane far
         below — that was the glue that made drops impossible.
         Pitch/roll keep their launch rates, damped, clamped sane;
         wheels droop (offsets below). prevTarget re-anchored every
         substep so landing gets no stale feedforward kick. */
      state.bodyY=state.y;
      state.bodyYVel=state.vy||0;
      var dampF=Math.exp(-0.7*dt);
      state.pitchVel=(state.pitchVel||0)*dampF;
      state.rollVel=(state.rollVel||0)*dampF;
      state.pitch=clamp(state.pitch+state.pitchVel*dt,-0.65,0.65);
      state.roll=clamp(state.roll+state.rollVel*dt,-0.65,0.65);
      prevTarget={y:targetY,pitch:targetPitch,roll:targetRoll};
      targetVel.y=targetVel.pitch=targetVel.roll=0;
    }else if(snap||dt<=0||state.bodyY===undefined){
      state.bodyY=targetY;state.pitch=targetPitch;state.roll=targetRoll;
      state.pitchVel=0;state.rollVel=0;state.bodyYVel=0;
      prevTarget={y:targetY,pitch:targetPitch,roll:targetRoll};
      targetVel.y=targetVel.pitch=targetVel.roll=0;
    }else{
      /* Rev14 soft chassis: spring + damping RELATIVE TO TARGET
         VELOCITY (feedforward). Without it a soft spring lags a
         ramp by (2*zeta/wn)*verticalSpeed — metres on the bridge
         ramp — which the old tight clamp hid by snapping. With
         it, sustained target motion (ramp, crest, camber) is
         tracked with ~zero steady error at any grade, while a
         step target (pad edge, kerb, seam) still gets the soft
         ~0.3 s spring response because the filtered feedforward
         only delivers the step's integral, spread by targetVelTau.
         Support-band test above reads state.pitch/roll: worst
         transient pitch error is bounded by maxAngleError
         (0.05 rad = 5.6 cm at the axle), far inside the
         0.45/0.65 m band — the 21.8 deg latch cannot return. */
      if(state.bodyYVel===undefined)state.bodyYVel=0;
      if(!prevTarget)prevTarget={y:targetY,pitch:targetPitch,roll:targetRoll};
      var fa=1-Math.exp(-dt/cfg.targetVelTau);
      targetVel.y+=(clamp((targetY-prevTarget.y)/dt,
        -cfg.maxTargetVelY,cfg.maxTargetVelY)-targetVel.y)*fa;
      targetVel.pitch+=(clamp((targetPitch-prevTarget.pitch)/dt,
        -cfg.maxTargetVelAngle,cfg.maxTargetVelAngle)-targetVel.pitch)*fa;
      targetVel.roll+=(clamp((targetRoll-prevTarget.roll)/dt,
        -cfg.maxTargetVelAngle,cfg.maxTargetVelAngle)-targetVel.roll)*fa;
      prevTarget.y=targetY;prevTarget.pitch=targetPitch;
      prevTarget.roll=targetRoll;
      var ffY=cfg.feedforwardGain*Math.min(1,
        Math.abs(targetVel.y)/cfg.ffVelRefY);
      var ffP=cfg.feedforwardGain*Math.min(1,
        Math.abs(targetVel.pitch)/cfg.ffVelRefAngle);
      var ffR=cfg.feedforwardGain*Math.min(1,
        Math.abs(targetVel.roll)/cfg.ffVelRefAngle);
      state.bodyYVel+=((targetY-state.bodyY)*cfg.springK+
        (ffY*targetVel.y-state.bodyYVel)*cfg.springDamp)*dt;
      state.bodyY+=state.bodyYVel*dt;
      state.pitchVel+=((targetPitch-state.pitch)*cfg.springK+
        (ffP*targetVel.pitch-state.pitchVel)*cfg.springDamp)*dt;
      state.pitch+=state.pitchVel*dt;
      state.rollVel+=((targetRoll-state.roll)*cfg.springK+
        (ffR*targetVel.roll-state.rollVel)*cfg.springDamp)*dt;
      state.roll+=state.rollVel*dt;
      if(state.grounded){
        /* Landing blend: justLanded (set by physics, decays here)
           widens the angle clamp so a nose-up landing attitude
           springs level over ~0.25 s instead of snapping 0.05 rad
           in one substep. Height clamp stays tight (tyres). */
        var jl=state.justLanded||0;
        if(jl>0)state.justLanded=Math.max(0,jl-dt);
        var angErr=cfg.maxAngleError+0.55*(jl/0.25);
        state.bodyY=clamp(state.bodyY,targetY-cfg.maxHeightError,
                                     targetY+cfg.maxHeightError);
        state.pitch=clamp(state.pitch,targetPitch-angErr,
                                     targetPitch+angErr);
        state.roll=clamp(state.roll,targetRoll-angErr,
                                   targetRoll+angErr);
      }
    }

    /* Per-wheel visual offsets: absorb the non-planar residual.
       Plane height at a wheel (small-angle, exact enough at car
       scale): bodyY + x*sin(roll) - z*sin(pitch). The integrator
       sets wheel.position.y = wheelRadius + wheelOffsets[i]. */
    var maxRes=0;
    for(var m=0;m<4;m++){
      var planeY=state.bodyY+offs[m][0]*Math.sin(state.roll)
                            -offs[m][1]*Math.sin(state.pitch);
      var want=h[m]-planeY;
      var off=airborne?-cfg.travelDown
                      :clamp(want,-cfg.travelDown,cfg.travelUp);
      info.wheelOffsets[m]=off;
      if(support[m])maxRes=Math.max(maxRes,Math.abs(want-off));
    }
    info.maxResidual=airborne?0:maxRes; /* airborne: gap is real air */
    return info;
  }

  return {update:update,reset:reset,info:info,config:cfg,
    dimensions:dims,
    setGround:function(g){ground=g;},
    setDimensions:function(d){for(var k2 in d)dims[k2]=d[k2];}};
}
