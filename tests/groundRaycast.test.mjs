/* Synthetic tests: ramp, crest, valley, bridge-over-road, kerb,
   paint layer, overhead exclusion, fallback, suspension contact. */
import { buildGroundIndex, createRaycastGround, classifyDrivablePart }
  from '../js/systems/groundRaycast.js';
import { createSuspension } from '../js/systems/suspension.js';

let pass=0, fail=0;
function ok(cond,label,extra){
  if(cond){pass++;console.log('  ok  '+label);}
  else{fail++;console.log('FAIL  '+label+(extra?'  '+extra:''));}
}
function near(a,b,eps,label){ok(Math.abs(a-b)<=eps,label,a+' vs '+b);}

/* Quad part from 4 corners [x,y,z] (a,b,c,d around), model space. */
function quad(name,a,b,c,d){
  const pos=new Float32Array([...a,...b,...c, ...a,...c,...d]);
  return {name,geometry:{attributes:{position:{array:pos,count:6}},index:null}};
}
const OPTS={scale:1,lift:0};

/* --- classification --- */
ok(classifyDrivablePart('Asphalt_Middle')==='road','asphalt is road');
ok(classifyDrivablePart('Pavement_Side')==='pavement','pavement drivable');
ok(classifyDrivablePart('Crossing')===null,'crossing paint excluded');
ok(classifyDrivablePart('Railing')===null,'railing excluded');
ok(classifyDrivablePart('TrafficLights_White')===null,'street lights excluded');
ok(classifyDrivablePart('BridgeSupport')===null,'bridge support excluded');
ok(classifyDrivablePart('Concrete')==='concrete','concrete slab drivable');
ok(classifyDrivablePart('MysteryPart')===null,'unknown excluded');

/* --- ramp: y = 0.1*z, exact height + normal --- */
{
  const idx=buildGroundIndex([quad('Asphalt',
    [-10,-1,-10],[10,-1,-10],[10,1,10],[-10,1,10])],OPTS);
  const hit=idx.raycastDown(0,5,0.5,{});
  ok(hit.hit,'ramp hit');
  near(hit.y,0.5,1e-6,'ramp exact height at z=5');
  near(-hit.normalZ/hit.normalY,0.1,1e-6,'ramp gradient from normal');
  near(idx.raycastDown(3,-7,-0.7,{}).y,-0.7,1e-6,'ramp exact height downhill');
  ok(!idx.raycastDown(50,50,0,{}).hit,'off-model ray misses');
}

/* --- bridge over road: multi-level by refY --- */
{
  const idx=buildGroundIndex([
    quad('Asphalt',[-20,0,-20],[20,0,-20],[20,0,20],[-20,0,20]),
    quad('Asphalt',[-5,6,-20],[5,6,-20],[5,6,20],[-5,6,20]),   /* deck */
    quad('Railing',[-5,7,-20],[5,7,-20],[5,7,20],[-5,7,20]),   /* overhead, excluded */
  ],OPTS);
  near(idx.raycastDown(0,0,6.2,{}).y,6,1e-6,'on bridge: deck wins');
  near(idx.raycastDown(0,0,0.2,{}).y,0,1e-6,'under bridge: road below wins, deck ignored');
  near(idx.raycastDown(0,0,null,{}).y,6,1e-6,'spawn (refY null): highest surface');
  near(idx.raycastDown(10,0,6.2,{}).y,0,1e-6,'beside bridge at deck height: falls to road');
}

/* --- paint layer + kerb + vertical wall --- */
{
  const idx=buildGroundIndex([
    quad('Asphalt',[-10,0,-10],[10,0,-10],[10,0,10],[-10,0,10]),
    quad('Lane',[-1,0.01,-10],[1,0.01,-10],[1,0.01,10],[-1,0.01,10]),
    quad('Pavement',[2,0.19,-10],[6,0.19,-10],[6,0.19,10],[2,0.19,10]),
    quad('Concrete',[8,0,-10],[8,3,-10],[8,3,10],[8,0,10]), /* vertical */
  ],OPTS);
  near(idx.raycastDown(0,0,0.2,{}).y,0,1e-6,'tyre rests on asphalt, not paint');
  near(idx.raycastDown(4,0,0.2,{}).y,0.19,1e-6,'kerb top exact');
  const wall=idx.raycastDown(8,0,0.2,{});
  ok(!wall.hit||wall.y<0.1,'vertical concrete wall is not ground',JSON.stringify(wall));
}

/* --- fallback wrapper --- */
{
  const idx=buildGroundIndex([quad('Asphalt',
    [-5,2,-5],[5,2,-5],[5,2,5],[-5,2,5])],OPTS);
  const fallback={sample(x,z,refY,out){out=out||{};
    out.y=0.4;out.terrainY=0.4;out.deckY=2;out.distToRoad=9;out.deckWeight=0.5;
    out.gradX=0;out.gradZ=0;out.surface='road';out.grip=1;out.drag=0;out.rough=0.1;
    return out;}};
  const g=createRaycastGround({index:idx,fallback});
  const on=g.sample(0,0,2.2,{});
  ok(on.rayHit&&Math.abs(on.y-2)<1e-6&&on.surface==='road','wrapper: ray hit exact');
  const off=g.sample(30,30,0.4,{});
  ok(!off.rayHit&&Math.abs(off.y-0.4)<1e-6,'wrapper: miss falls back to terrain');
  ok(off.surface!=='road','wrapper: off-edge blend does not claim road');
}

/* --- suspension: planar incline, tyres exactly on plane --- */
function groundFrom(parts){
  const idx=buildGroundIndex(parts,OPTS);
  const fallback={sample(x,z,r,out){out=out||{};out.y=-50;out.terrainY=-50;
    out.deckWeight=0;out.distToRoad=99;out.gradX=0;out.gradZ=0;
    out.surface='grass';out.grip=0.74;out.drag=0.5;out.rough=0.1;return out;}};
  return createRaycastGround({index:idx,fallback});
}
function freshState(x,z,heading){return {x,z,y:0,bodyY:0,heading:heading||0,
  pitch:0,roll:0,pitchVel:0,rollVel:0,grounded:true};}
{
  const g=groundFrom([quad('Asphalt',[-10,-1,-10],[10,-1,-10],[10,1,10],[-10,1,10])]);
  const sus=createSuspension({ground:g});
  const st=freshState(0,0);
  const info=sus.update(st,0,true);
  near(info.wheelY[0],0.1125,1e-6,'incline front wheel height exact');
  near(info.wheelY[2],-0.1125,1e-6,'incline rear wheel height exact');
  near(st.pitch,Math.atan2(-0.225,2.25),1e-9,'incline pitch matches slope (nose up)');
  ok(info.maxResidual<0.001,'incline: zero tyre gap',info.maxResidual);
  ok(info.rayHits===4,'incline: all wheels raycast');
  /* decline: heading reversed */
  const st2=freshState(0,0,Math.PI); sus.reset(st2);
  ok(st2.pitch>0.09,'decline pitch nose down',st2.pitch);
}

/* --- crest + valley: non-planar contacts absorbed by travel --- */
for(const [label,peak] of [['crest',1],['valley',-1]]){
  const g=groundFrom([
    quad('Asphalt',[-10,0,-10],[10,0,-10],[10,peak,0],[-10,peak,0]),
    quad('Asphalt',[-10,peak,0],[10,peak,0],[10,0,10],[-10,0,10])]);
  const sus=createSuspension({ground:g});
  const st=freshState(0,0); st.y=peak*0.9; st.bodyY=peak*0.9;
  const info=sus.update(st,0,true);
  ok(info.maxResidual<0.02,label+': tyre gap <2cm after wheel offsets',
     'residual '+info.maxResidual+' offsets '+info.wheelOffsets);
}

/* --- one side on kerb: roll + offsets, no float --- */
{
  const g=groundFrom([
    quad('Asphalt',[-10,0,-10],[10,0,-10],[10,0,10],[-10,0,10]),
    quad('Pavement',[0.3,0.19,-10],[6,0.19,-10],[6,0.19,10],[0.3,0.19,10])]);
  const sus=createSuspension({ground:g});
  const st=freshState(0,0);
  const info=sus.update(st,0,true);
  ok(st.roll>0.05,'kerb: body rolls toward road',st.roll);
  ok(info.maxResidual<0.02,'kerb: all tyres touch',info.maxResidual);
}

/* --- driving flat -> ramp at speed: pose never lags the deck --- */
{
  const g=groundFrom([
    quad('Asphalt',[-10,0,-30],[10,0,-30],[10,0,0],[-10,0,0]),
    quad('Asphalt',[-10,0,0],[10,0,0],[10,2,20],[-10,2,20])]); /* 10% ramp */
  const sus=createSuspension({ground:g});
  const st=freshState(0,-15);
  sus.update(st,0,true); st.y=st.bodyY;
  let worst=0,worstGap=0;
  const dt=1/240,speed=20;
  for(let i=0;i<240*1.5;i++){ /* z: -15 -> +15, ends mid-ramp */
    st.z+=speed*dt;
    const info=sus.update(st,dt,false);
    st.y=info.supportY;
    worst=Math.max(worst,info.maxResidual);
    /* tyre gap = contact - (plane at wheel + offset), recomputed */
    for(let w=0;w<4;w++){
      const offs=[[0.645,1.125],[-0.645,1.125],[0.645,-1.125],[-0.645,-1.125]][w];
      const planeY=st.bodyY+offs[0]*Math.sin(st.roll)-offs[1]*Math.sin(st.pitch);
      if(info.contacts[w])
        worstGap=Math.max(worstGap,Math.abs(info.wheelY[w]-(planeY+info.wheelOffsets[w])));
    }
  }
  ok(worst<0.02,'ramp entry at 20m/s: residual <2cm throughout',worst);
  ok(worstGap<0.035,'ramp entry at 20m/s: visual tyre gap <3.5cm',worstGap);
  ok(st.pitch<-0.09,'settled on ramp pitch',st.pitch);
}

/* --- perf smoke: 60k triangles, 10k queries --- */
{
  const parts=[];
  for(let i=0;i<200;i++)for(let j=0;j<150;j++){
    const x=-400+i*4,z=-300+j*4;
    parts.push(quad('Asphalt',[x,0,z],[x+4,0,z],[x+4,0,z+4],[x,0,z+4]));
  }
  const t0=Date.now();
  const idx=buildGroundIndex(parts,OPTS);
  const buildMs=Date.now()-t0;
  const t1=Date.now(); let hits=0; const out={};
  for(let i=0;i<10000;i++)
    if(idx.raycastDown(-390+(i%780),-290+(i%580),0.2,out).hit)hits++;
  const queryMs=Date.now()-t1;
  ok(hits>9000,'perf scene hits',hits);
  ok(queryMs<500,'10k raycasts <500ms (4 wheels/frame is noise)',queryMs+'ms');
  console.log('  info build '+buildMs+'ms for '+idx.stats.kept+
    ' tris, 10k queries '+queryMs+'ms, index '+
    Math.round(idx.stats.bytes/1024)+' KiB');
}

console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
