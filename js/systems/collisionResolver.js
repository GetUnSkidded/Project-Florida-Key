/* js/systems/collisionResolver.js — positional collision
   response: push-out, slide scrub, impact torque, kerb mounting
   (split from vehiclePhysics.js Rev 18). Factory closes over the
   physics state/config/dimensions; world is read via getWorld
   so setWorld() swaps keep working. */
import { clamp } from './physicsDefaults.js';
export function createCollisionResolver(deps){
var state=deps.state,cfg=deps.cfg,dims=deps.dims,onImpact=deps.onImpact;
var ignoreUntil=new Map(); /* collider id -> sim time (kerb mount) */
var lastEmitTime=-1e9,lastEmitPeak=0; /* crash FX feed coalescing */
function halfDims(){return {halfWidth:dims.width/2,halfLength:dims.length/2,height:dims.height};}
function resolve(h){
  var world=deps.getWorld();if(!world)return;
  var ignore=new Set();
  ignoreUntil.forEach(function(until,id){
    if(until>state.time)ignore.add(id);else ignoreUntil.delete(id);
  });
  for(var iter=0;iter<3;iter++){
    var contacts=world.collideCar(state,halfDims(),{ignore:ignore});
    if(!contacts.length)return;
    var moved=false;
    for(var i=0;i<contacts.length;i++){
      var ct=contacts[i],c=ct.collider;
      if(c.step>0&&state.time<state.kerbMountUntil)continue; /* incline: one mount per kerb row */
      var vn=state.vx*ct.nx+state.vz*ct.nz; /* <0 = into surface */
      if(c.step>0&&state.grounded&&(vn>-cfg.kerbMountSpeed||state.stuckTime>0.8)){
        /* mount the kerb: ignore it briefly, bump, scrub a little */
        ignoreUntil.set(c.id,state.time+0.7);ignore.add(c.id);state.kerbMountUntil=state.time+0.7;
        state.bumpVel+=1.0; /* Rev14: softer kerb thump (was 1.5) */state.vx*=0.94;state.vz*=0.94;
        continue;
      }
      state.x+=ct.nx*(ct.depth+0.001);
      state.z+=ct.nz*(ct.depth+0.001);
      moved=true;
      if(vn<0){
        var impact=-vn;
        var rest=impact>2?cfg.restitution:0;
        state.vx-=(1+rest)*vn*ct.nx;
        state.vz-=(1+rest)*vn*ct.nz;
        /* tangential scrub: walls steal speed, kerbs steal more */
        var tx=-ct.nz,tz=ct.nx,vt=state.vx*tx+state.vz*tz;
        /* incline: RATE-based scrub — a fixed fraction per 240 Hz
           substep grounded tangential speed to zero in ~10 ms. */
        var scrub=1-Math.exp(-(c.step>0?18:6)*(h||cfg.substep));
        state.vx-=tx*vt*scrub;state.vz-=tz*vt*scrub;
        /* impact torque from contact offset (glancing hits spin) */
        var rx=ct.px-state.x,rz=ct.pz-state.z;
        var inertia=(Math.pow(dims.width/2,2)+Math.pow(dims.length/2,2))/3;
        state.yawRate+=clamp((rz*ct.nx-rx*ct.nz)*impact/inertia*0.35,-1.2,1.2);
        state.lastImpact=impact;
        /* Crash FX feed (Rev 19): coalesce the 240 Hz contact
           stream into one event per hit — a new seq only when
           the previous hit is >0.12 s old or this one is
           materially bigger; fields always track the peak.
           Read-only for FX (crashFx.js), never physics. */
        if(impact>0.7&&!(c.step>0)){
          if(state.time-lastEmitTime>0.12||impact>lastEmitPeak*1.3){
            state.impactSeq=(state.impactSeq||0)+1;
            lastEmitTime=state.time;lastEmitPeak=impact;
          }else if(impact>lastEmitPeak)lastEmitPeak=impact;
          if(impact>=lastEmitPeak-1e-9){
            state.impactSpeed=impact;state.impactVT=Math.abs(vt);
            state.impactTag=c.tag;state.impactStep=c.step||0;
            state.impactX=ct.px;state.impactZ=ct.pz;
            state.impactNX=ct.nx;state.impactNZ=ct.nz;
            state.impactY=state.y;
          }
        }
        if(impact>2.5&&onImpact)onImpact({speed:impact,tag:c.tag,x:ct.px,z:ct.pz,
          nx:ct.nx,nz:ct.nz,vt:vt,step:c.step||0});
      }
      /* Grinding scrape feed: solid contact with tangential
         slide (vn may be ~0 once pushed out). Refreshed every
         substep while grinding; crashFx ages it out. */
      if(!(c.step>0)){
        var tx2=-ct.nz,tz2=ct.nx;
        var vt2=state.vx*tx2+state.vz*tz2;
        if(Math.abs(vt2)>2.5){
          state.scrapeVT=vt2;state.scrapeTag=c.tag;
          state.scrapeX=ct.px;state.scrapeZ=ct.pz;
          state.scrapeNX=ct.nx;state.scrapeNZ=ct.nz;
          state.scrapeY=state.y;state.scrapeTime=state.time;
        }
      }
    }
    if(!moved)return;
  }
}

return {resolve:resolve,resetIgnore:function(){ignoreUntil.clear();}};
}
