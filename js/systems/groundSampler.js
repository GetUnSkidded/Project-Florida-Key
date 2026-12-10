/* js/systems/groundSampler.js — precise drivable-surface sampling
   for the imported-map island. Replaces the coarse "one grid cell
   + 3-12 m blend" grounding with:
   - validity-aware BILINEAR interpolation of the baked deck grid
     (cell centres sampled through terrain.js deckAt()), so deck
     height/slope vary smoothly inside a 5 m world cell instead of
     stepping cell to cell;
   - step preservation: if the four corner decks span > stepSpan
     (bridge edge, kerb, deck joint) the NEAREST corner wins, so
     real steps stay steps instead of becoming ramps;
   - a tight deck->terrain blend (full deck within blendIn metres
     of a road, terrain by blendOut) instead of the old 3-12 m
     glide that floated the car beside/under roads;
   - multi-level awareness via refY (the car's current height):
     a deck more than stepUp above the car is NOT ground for it,
     so driving under the bridge stays on terrain, and driving
     off the bridge edge falls instead of gliding down a blend;
   - surface classification (road / grass / sand / water) with
     grip + drag factors for the physics, and a finite-difference
     gradient/normal for slope gravity and body pitch/roll.
   Pure math, no THREE. Dependencies are INJECTED by the caller
   (terrain.js deckAt/distToRoad/terrainHeight, data GRID, config
   MODEL_SCALE) so this module imports nothing and cannot cycle.
   Defaults below match the current build if options are omitted. */

export var GROUND_DEFAULTS={
  grid:{cell:4.0,x0:-520.0,z0:-780.0,nx:260,nz:390}, /* js/data/roadGrid.js GRID */
  modelScale:1.25,        /* js/core/config.js MODEL_SCALE */
  blendIn:2.5,            /* m from road: still 100% deck */
  blendOut:7.0,           /* m from road: 100% terrain */
  stepSpan:1.0,           /* corner-deck span (m) treated as a step */
  stepUp:0.55,            /* deck this far above refY is not ground */
  bridgeDrop:2.5,         /* deck-terrain gap treated as elevated */
  gradEps:0.75            /* m, gradient finite-difference step */
};

function clamp(v,a,b){return v<a?a:(v>b?b:v);}
function ss(a,b,x){var t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);}

export function createGroundSampler(deps,opts){
  if(!deps||!deps.deckAt||!deps.distToRoad||!deps.terrainHeight)
    throw new Error('groundSampler: deps {deckAt,distToRoad,terrainHeight} required');
  var o={},k;
  for(k in GROUND_DEFAULTS)o[k]=GROUND_DEFAULTS[k];
  if(opts)for(k in opts)o[k]=opts[k];
  var cellW=o.grid.cell*o.modelScale;
  var orgX=o.grid.x0*o.modelScale, orgZ=o.grid.z0*o.modelScale;

  /* Bilinear deck height at world (x,z), or null off-network.
     Samples the four surrounding cell CENTRES through deckAt();
     missing corners are dropped and weights renormalised, so the
     road edge fades by coverage instead of cliffing to terrain. */
  function deckBilinear(x,z){
    var fx=(x-orgX)/cellW-0.5, fz=(z-orgZ)/cellW-0.5;
    var x0=Math.floor(fx), z0=Math.floor(fz), tx=fx-x0, tz=fz-z0;
    var sum=0,wsum=0,lo=Infinity,hi=-Infinity,near=null,nearW=-1;
    for(var dz=0;dz<=1;dz++)for(var dx=0;dx<=1;dx++){
      var cx=orgX+(x0+dx+0.5)*cellW, cz=orgZ+(z0+dz+0.5)*cellW;
      var d=deps.deckAt(cx,cz); if(d===null||d===undefined)continue;
      var w=(dx?tx:1-tx)*(dz?tz:1-tz);
      sum+=d*w; wsum+=w;
      if(d<lo)lo=d; if(d>hi)hi=d;
      if(w>nearW){nearW=w;near=d;}
    }
    if(wsum<=0)return null;
    if(hi-lo>o.stepSpan)return near;          /* preserve the step */
    return sum/wsum;
  }

  /* Height only (no gradient) — the inner function sample() and
     the gradient differences share, so they can never disagree. */
  function heightAt(x,z,refY){
    var terrain=deps.terrainHeight(x,z);
    var dist=deps.distToRoad(x,z);
    if(dist>=o.blendOut)return {y:terrain,terrain:terrain,deck:null,dist:dist,w:0};
    var deck=deckBilinear(x,z);
    if(deck===null)return {y:terrain,terrain:terrain,deck:null,dist:dist,w:0};
    /* Multi-level: a deck well above the car (bridge overhead) is
       not its ground. refY==null (spawn/teleport) trusts deck. */
    if(refY!==null&&refY!==undefined&&deck>refY+o.stepUp)
      return {y:terrain,terrain:terrain,deck:deck,dist:dist,w:0};
    var w;
    if(deck-terrain>o.bridgeDrop){
      /* Elevated deck: hard edge. On it or falling off it — no
         7 m invisible ramp down the side of the bridge. */
      w=dist<=o.blendIn?1:0;
    }else{
      w=1-ss(o.blendIn,o.blendOut,dist);
    }
    return {y:deck*w+terrain*(1-w),terrain:terrain,deck:deck,dist:dist,w:w};
  }

  function classify(h){
    if(h.w>0.5)return {surface:'road',grip:1.0,drag:0.0,rough:0.02};
    if(h.y<0.05)return {surface:'water',grip:0.35,drag:2.6,rough:0.05};
    if(h.terrain<0.9)return {surface:'sand',grip:0.55,drag:1.15,rough:0.16};
    return {surface:'grass',grip:0.74,drag:0.55,rough:0.11};
  }

  /* Full sample: height, gradient, normal, surface factors.
     Pass a reusable `out` object to avoid allocation in the loop. */
  function sample(x,z,refY,out){
    var h=heightAt(x,z,refY), e=o.gradEps;
    var gx=(heightAt(x+e,z,refY).y-heightAt(x-e,z,refY).y)/(2*e);
    var gz=(heightAt(x,z+e,refY).y-heightAt(x,z-e,refY).y)/(2*e);
    var c=classify(h), inv=1/Math.sqrt(gx*gx+1+gz*gz);
    out=out||{};
    out.y=h.y; out.terrainY=h.terrain; out.deckY=h.deck;
    out.distToRoad=h.dist; out.deckWeight=h.w;
    out.gradX=gx; out.gradZ=gz;
    out.normalX=-gx*inv; out.normalY=inv; out.normalZ=-gz*inv;
    out.surface=c.surface; out.grip=c.grip; out.drag=c.drag; out.rough=c.rough;
    return out;
  }

  return {sample:sample,heightAt:function(x,z,refY){return heightAt(x,z,refY).y;},
          deckBilinear:deckBilinear,options:o};
}
