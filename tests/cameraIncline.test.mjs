import { createChaseCamera, chaseInclineAngle, CHASE_CAMERA_DEFAULTS as C }
  from '../js/systems/chaseCamera.js';
let n=0,f=0; const ok=(c,m)=>{n++; if(!c){f++; console.log('FAIL',m);}};
const DEG=Math.PI/180;
function cam(){return {fov:42,aspect:16/9,near:0.5,position:{set(x,y,z){this.x=x;this.y=y;this.z=z;}},lookAt(x,y,z){this.lx=x;this.ly=y;this.lz=z;},updateProjectionMatrix(){}};}
function target(slopeDeg,speed=10){return {x:0,y:0,z:0,heading:0,vx:0,vz:speed,speed,pitch:-slopeDeg*DEG,grounded:true};}
function settle(slopeDeg,ground=null){
  const c=cam(); const ch=createChaseCamera(c, ground?{groundHeightAt:ground}:{});
  let r; ch.snap(target(slopeDeg));
  for(let i=0;i<240;i++) r=ch.update(1/60,target(slopeDeg));
  return {c,r};
}
// pure helper
ok(Math.abs(chaseInclineAngle(-20*DEG)-17*DEG)<1e-9,'factor 0.85 uphill');
ok(Math.abs(chaseInclineAngle(20*DEG)+17*DEG)<1e-9,'downhill negative');
ok(chaseInclineAngle(-90*DEG)<=C.maxInclinePitch+1e-9,'cap');
// flat identical framing
let flat=settle(0);
ok(Math.abs(flat.r.inclineDeg)<0.01,'flat no tilt');
ok(flat.c.position.y>1.15 && flat.c.position.y<1.30,'flat height preserved at Rev 20 raised cam (1.18 rest) '+flat.c.position.y);
// ramps up/down: axis pitch = flat pitch - 0.85*slope
for(const s of [10,20,30,-10,-20,-30]){
  const {r,c}=settle(s);
  ok(Math.abs(r.inclineDeg-0.85*s)<0.6,`incline ${s}: ${r.inclineDeg.toFixed(1)}`);
  ok(Math.abs(r.pitchDeg-(flat.r.pitchDeg-0.85*s))<0.8,`axis pitch ${s}: ${r.pitchDeg.toFixed(1)} vs flat ${flat.r.pitchDeg.toFixed(1)}`);
  console.log(`slope ${s}deg incline ${r.inclineDeg.toFixed(1)} axisPitchDown ${r.pitchDeg.toFixed(1)} camY ${c.position.y.toFixed(2)} lookY ${c.ly.toFixed(2)}`);
}
// uphill camera below car height (down-slope), look above; downhill inverse
ok(settle(20).c.position.y<0,'uphill cam below car y');
ok(settle(20).c.ly>1,'uphill look raised');
ok(settle(-20).c.position.y>1.5,'downhill cam raised');
// ground clamp on real slope: ground plane y = tan(slope)*z (heading +Z uphill)
for(const s of [20,30,-20]){
  const g=(x,z)=>Math.tan(s*DEG)*z;
  const {c}=settle(s,g);
  const clear=c.position.y-g(c.position.x,c.position.z);
  ok(clear>=C.minGroundClearance-0.02,`clamp clearance ${s}: ${clear.toFixed(2)}`);
  console.log(`ground slope ${s} clearance ${clear.toFixed(2)} camY ${c.position.y.toFixed(2)}`);
}
// crest transition smoothness: slope 25 -> -15 over 2s, per-frame incline step bounded, no oscillation sign flips after settle
{
  const c=cam(),ch=createChaseCamera(c,{}); ch.snap(target(25));
  let prev=25*0.85,maxStep=0,last=null,flips=0,prevDir=0;
  for(let i=0;i<360;i++){
    const s=i<120?25:25-40*Math.min(1,(i-120)/120);
    const r=ch.update(1/60,target(s));
    maxStep=Math.max(maxStep,Math.abs(r.inclineDeg-prev)); prev=r.inclineDeg;
    if(i>240){const d=Math.sign(r.inclineDeg-(last??r.inclineDeg)); if(d&&prevDir&&d!==prevDir)flips++; if(d)prevDir=d;}
    last=r.inclineDeg;
  }
  ok(maxStep<1.2,'crest max incline step/frame '+maxStep.toFixed(2));
  ok(Math.abs(last-0.85*-15)<0.5,'crest settles downhill '+last.toFixed(1));
  ok(flips===0,'no oscillation flips');
  console.log('crest maxStep',maxStep.toFixed(2),'final',last.toFixed(1));
}
// reverse unwinds to level
{
  const c=cam(),ch=createChaseCamera(c,{}); ch.snap(target(20));
  let r; for(let i=0;i<300;i++) r=ch.update(1/60,{...target(20,-6),vz:-6});
  ok(r.reversing && Math.abs(r.inclineDeg)<1,'reverse level '+r.inclineDeg.toFixed(2));
}
console.log(`${n-f}/${n} pass`); process.exit(f?1:0);
