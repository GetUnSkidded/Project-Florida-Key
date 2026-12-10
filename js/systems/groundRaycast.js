/* js/systems/groundRaycast.js — exact ground height/normal by
   downward raycasting the imported model's own drivable triangles
   (asphalt, lane markings, pavement tops, upward-facing
   concrete deck/slab faces). Crosswalk paint is EXCLUDED (see
   classifyDrivablePart): it is lifted +0.16 m in geometry space
   for z-fighting, and as ground it was a 6-16 cm step the car
   bumped over at every crossing. Railings, bridge supports, poles,
   lamp arms, signs and other furniture are excluded at build time,
   so a ray can never land on an overhead or vertical part.
   Why: the baked 5 m deck grid (groundSampler.js) is a smoothed
   approximation — bilinear interpolation between cell centres is
   centimetres-to-decimetres off the true mesh on ramps/crests,
   which is exactly where the tyres visibly float. A ray against
   the real triangles has zero height error by construction.
   Structure: uniform XZ grid over world-space triangles + a small
   overflow list for huge deck slabs. Pure math, no THREE; input
   is modelLoader parts [{name,geometry}] in MODEL space, opts
   scale/lift map to world (same convention as colliderBuilder).
   createRaycastGround() wraps an index + the existing
   groundSampler fallback behind the SAME {sample,heightAt}
   interface vehiclePhysics already consumes, so physics code
   does not change shape: ray hit = exact deck, ray miss =
   terrain/grass/sand/water fallback. */

export var RAYCAST_DEFAULTS={
  scale:1.25, lift:1.6,       /* config MODEL_SCALE / MODEL_LIFT */
  cell:4.0,                   /* world m, XZ grid cell */
  minNormalY:0.30,            /* |ny|/len: reject near-vertical faces */
  stepUp:0.55,                /* hit this far above refY is overhead, not ground */
  maxDrop:60,                 /* ignore hits further below refY than this */
  paintEpsilon:0.015,         /* hits within this of the top: lowest wins
                                 (lane paint sits ~mm proud of asphalt;
                                 the tyre should rest on the asphalt) */
  maxCellsPerTri:256          /* bigger triangles go to overflow list */
};

/* Which parts are drivable surface? Returns a surface tag or null.
   Order matters: TrafficLights contains "light", BridgeSupport
   must not match "bridge deck" style names, etc. */
export function classifyDrivablePart(name){
  var n=String(name||'').toLowerCase().replace(/[^a-z]/g,'');
  if(/trafficlight|streetlight|lamp|lightpole|signal|railing|rail|fence|guard|bridgesupport|support|pier|pillar|column|detail|furniture|bench|sign|hydrant|bollard|tree|vegetation/.test(n))return null;
  /* Crosswalk paint is not ground. The Crossing part is lifted
     +0.16 m world in geometry space (partMaterials liftWorld, so
     the white stripes clear the +0.10 m intersection pads without
     z-fighting); indexed as ground, the ray rested the tyre on
     the paint — a 0.06 m step over pads, 0.16 m over plain
     asphalt, far outside paintEpsilon — felt as colliding with
     every crosswalk. Excluded, the tyre rests on the pad/asphalt
     beneath and crossings drive as flat paint. NOTE: LaneMarking
     is NOT paint (it is the intersection pads) and stays 'road'
     via the lane rule below; only crossing/zebra names drop out.
     Colliders never included Crossing (colliderBuilder 'ground'
     class) — this raycast step was the whole bug. */
  if(/crossing|zebra/.test(n))return null;
  if(/pavement|sidewalk|footpath/.test(n))return 'pavement';
  if(/asphalt|lane|road|marking|bridge|deck/.test(n))return 'road';
  if(/concrete|slab/.test(n))return 'concrete';
  return null; /* unknown parts are NOT ground until classified */
}
var TAG_ID={road:0,pavement:1,concrete:2};
var TAG_NAME=['road','pavement','concrete'];
var TAG_GRIP=[1.0,0.92,0.95];

function gridKey(ix,iz){return (ix+4096)*8192+(iz+4096);}

/* Generator so the async wrapper can yield to the loading overlay
   (same pattern as colliderBuilder). Yields {frac,phase}; returns
   the index object. */
function* buildSteps(parts,o,stats){
  var tris=[],norms=[],tags=[];         /* flat JS arrays, converted at end */
  var grid=new Map(),overflow=[];
  var totalTris=0,pi;
  for(pi=0;pi<parts.length;pi++){
    var g0=parts[pi].geometry||parts[pi];
    totalTris+=Math.floor((g0.index?g0.index.count:g0.attributes.position.count)/3);
  }
  var doneTris=0;
  for(pi=0;pi<parts.length;pi++){
    var part=parts[pi],tag=classifyDrivablePart(part.name);
    var geo=part.geometry||part;
    var pos=geo.attributes.position.array;
    var idx=geo.index?geo.index.array:null;
    var triCount=Math.floor((idx?idx.length:pos.length/3)/3);
    stats.parts.push({name:part.name,tag:tag,triangles:triCount});
    if(!tag){doneTris+=triCount;continue;}
    for(var t=0;t<triCount;t++){
      var a=idx?idx[t*3]:t*3,b=idx?idx[t*3+1]:t*3+1,c=idx?idx[t*3+2]:t*3+2;
      var ax=pos[a*3]*o.scale,ay=pos[a*3+1]*o.scale+o.lift,az=pos[a*3+2]*o.scale;
      var bx=pos[b*3]*o.scale,by=pos[b*3+1]*o.scale+o.lift,bz=pos[b*3+2]*o.scale;
      var cx=pos[c*3]*o.scale,cy=pos[c*3+1]*o.scale+o.lift,cz=pos[c*3+2]*o.scale;
      var ux=bx-ax,uy=by-ay,uz=bz-az,vx=cx-ax,vy=cy-ay,vz=cz-az;
      var nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      var len=Math.sqrt(nx*nx+ny*ny+nz*nz);
      if(len>1e-9&&Math.abs(ny)/len>=o.minNormalY){
        if(ny<0){nx=-nx;ny=-ny;nz=-nz;}   /* orient normal upward */
        var ti=tags.length;
        tris.push(ax,ay,az,bx,by,bz,cx,cy,cz);
        norms.push(nx/len,ny/len,nz/len);
        tags.push(TAG_ID[tag]);
        var ix0=Math.floor(Math.min(ax,bx,cx)/o.cell),ix1=Math.floor(Math.max(ax,bx,cx)/o.cell);
        var iz0=Math.floor(Math.min(az,bz,cz)/o.cell),iz1=Math.floor(Math.max(az,bz,cz)/o.cell);
        if((ix1-ix0+1)*(iz1-iz0+1)>o.maxCellsPerTri){overflow.push(ti);stats.overflow++;}
        else for(var ix=ix0;ix<=ix1;ix++)for(var iz=iz0;iz<=iz1;iz++){
          var k=gridKey(ix,iz),cellArr=grid.get(k);
          if(!cellArr){cellArr=[];grid.set(k,cellArr);}
          cellArr.push(ti);
        }
        stats.kept++;
      }else stats.rejected++;
      doneTris++;
      if((t&16383)===16383)yield {frac:totalTris?doneTris/totalTris:1,phase:'ground index '+part.name};
    }
    yield {frac:totalTris?doneTris/totalTris:1,phase:'ground index '+part.name};
  }
  var triArr=new Float32Array(tris),normArr=new Float32Array(norms),tagArr=new Uint8Array(tags);
  stats.cells=grid.size;
  stats.bytes=triArr.byteLength+normArr.byteLength+tagArr.byteLength;

  /* Downward ray at world (x,z). refY = the height the querier is
     currently at (per-wheel previous contact, or body y; null at
     spawn/teleport = trust the highest surface). Multi-level rule:
     the ground is the HIGHEST hit at or below refY+stepUp — on the
     bridge that is the deck, under the bridge the deck is above
     refY+stepUp and is skipped, so the road/terrain below wins;
     falling beside the bridge never snaps up onto it. */
  function raycastDown(x,z,refY,out){
    out=out||{};out.hit=false;
    var bestY=-Infinity,bestTi=-1;
    var cellArr=grid.get(gridKey(Math.floor(x/o.cell),Math.floor(z/o.cell)));
    for(var pass=0;pass<2;pass++){
      var list=pass===0?cellArr:overflow;
      if(!list)continue;
      for(var i=0;i<list.length;i++){
        var ti=list[i],p=ti*9;
        var ax=triArr[p],ay=triArr[p+1],az=triArr[p+2];
        var bx=triArr[p+3],by=triArr[p+4],bz=triArr[p+5];
        var cx=triArr[p+6],cy=triArr[p+7],cz=triArr[p+8];
        var den=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
        if(Math.abs(den)<1e-12)continue;
        var w0=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/den;
        var w1=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/den;
        var w2=1-w0-w1;
        if(w0<-1e-6||w1<-1e-6||w2<-1e-6)continue;
        var y=ay*w0+by*w1+cy*w2;
        if(refY!==null&&refY!==undefined){
          if(y>refY+o.stepUp)continue;          /* overhead deck */
          if(y<refY-o.maxDrop)continue;
        }
        if(y>bestY){bestY=y;bestTi=ti;}
      }
    }
    if(bestTi<0)return out;
    /* Paint rule: among hits within paintEpsilon of the topmost,
       rest on the LOWEST (asphalt under the marking). A kerb top
       is ~0.19 m above asphalt, far outside the epsilon, so kerb
       mounting is unaffected. Second pass only over the winner's
       neighbourhood lists — same candidate set, still cheap. */
    var floorY=bestY-o.paintEpsilon,chosenY=bestY,chosenTi=bestTi;
    for(var pass2=0;pass2<2;pass2++){
      var list2=pass2===0?cellArr:overflow;
      if(!list2)continue;
      for(var j=0;j<list2.length;j++){
        var tj=list2[j],q=tj*9;
        var ax2=triArr[q],ay2=triArr[q+1],az2=triArr[q+2];
        var bx2=triArr[q+3],by2=triArr[q+4],bz2=triArr[q+5];
        var cx2=triArr[q+6],cy2=triArr[q+7],cz2=triArr[q+8];
        var den2=(bz2-cz2)*(ax2-cx2)+(cx2-bx2)*(az2-cz2);
        if(Math.abs(den2)<1e-12)continue;
        var u0=((bz2-cz2)*(x-cx2)+(cx2-bx2)*(z-cz2))/den2;
        var u1=((cz2-az2)*(x-cx2)+(ax2-cx2)*(z-cz2))/den2;
        var u2=1-u0-u1;
        if(u0<-1e-6||u1<-1e-6||u2<-1e-6)continue;
        var y2=ay2*u0+by2*u1+cy2*u2;
        if(y2>=floorY&&y2<chosenY){chosenY=y2;chosenTi=tj;}
      }
    }
    var np=chosenTi*3;
    out.hit=true;out.y=chosenY;out.triIndex=chosenTi;
    out.normalX=normArr[np];out.normalY=normArr[np+1];out.normalZ=normArr[np+2];
    out.tag=TAG_NAME[tagArr[chosenTi]];
    out.grip=TAG_GRIP[tagArr[chosenTi]];
    return out;
  }
  return {raycastDown:raycastDown,stats:stats,options:o,
          triangleCount:tags.length};
}

function makeStats(){return {parts:[],kept:0,rejected:0,overflow:0,cells:0,bytes:0};}
function mergeOpts(opts){var o={},k;for(k in RAYCAST_DEFAULTS)o[k]=RAYCAST_DEFAULTS[k];
  if(opts)for(k in opts)o[k]=opts[k];return o;}

export function buildGroundIndex(parts,opts){
  var gen=buildSteps(parts,mergeOpts(opts),makeStats()),r;
  do{r=gen.next();}while(!r.done);
  return r.value;
}
export async function buildGroundIndexAsync(parts,opts,onProgress){
  var gen=buildSteps(parts,mergeOpts(opts),makeStats()),r;
  while(!(r=gen.next()).done){
    if(onProgress)onProgress(r.value);
    await new Promise(function(res){setTimeout(res,0);});
  }
  return r.value;
}

/* Same {sample,heightAt} interface as groundSampler.js, so
   vehiclePhysics/suspension consume it unchanged. Ray hit fills
   exact height + gradient from the triangle normal; ray miss
   delegates to the fallback sampler (terrain/grass/sand/water). */
export function createRaycastGround(deps){
  if(!deps||!deps.index||!deps.fallback)
    throw new Error('groundRaycast: deps {index,fallback} required');
  var index=deps.index,fallback=deps.fallback;
  var hit={};
  function sample(x,z,refY,out){
    out=out||{};
    index.raycastDown(x,z,refY,hit);
    if(hit.hit){
      out.y=hit.y;out.deckY=hit.y;out.terrainY=null;
      out.distToRoad=0;out.deckWeight=1;
      out.gradX=-hit.normalX/hit.normalY;
      out.gradZ=-hit.normalZ/hit.normalY;
      out.normalX=hit.normalX;out.normalY=hit.normalY;out.normalZ=hit.normalZ;
      out.surface=hit.tag==='pavement'?'pavement':'road';
      out.grip=hit.grip;out.drag=0;out.rough=0.01;
      out.rayHit=true;out.tag=hit.tag;
      return out;
    }
    fallback.sample(x,z,refY,out);
    out.rayHit=false;
    /* Just off the deck edge the fallback's deck->terrain blend
       would float the tyre on an invisible ramp beside the road.
       If the ray missed and we are not right at the road edge,
       the terrain is the ground. (distToRoad is metres.) */
    if(out.deckWeight>0&&out.deckWeight<1&&out.distToRoad>1.0&&
       out.terrainY!==null&&out.terrainY!==undefined){
      out.y=out.terrainY;out.deckWeight=0;
      if(out.surface==='road'){out.surface=out.y<0.05?'water':(out.terrainY<0.9?'sand':'grass');
        out.grip=out.surface==='water'?0.35:(out.surface==='sand'?0.55:0.74);}
    }
    return out;
  }
  return {sample:sample,
    heightAt:function(x,z,refY){return sample(x,z,refY,{}).y;},
    index:index};
}
