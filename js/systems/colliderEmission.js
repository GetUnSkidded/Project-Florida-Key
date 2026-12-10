/* js/systems/colliderEmission.js — occupancy grids -> colliders
   (poles, merged boxes, kerbs; split from colliderBuilder.js
   Rev 18). Generator: yields phase progress, returns colliders. */
import { colliderKey } from './colliderClassify.js';
export function* emitColliders(grids,o,stats){
var poleGrid=grids.poleGrid,paveGrid=grids.paveGrid,solidGrids=grids.solidGrids;
yield {frac:1,phase:'filling sampling holes'};
/* Fill small enclosed sampling holes (<=3 cells) in solid and
   pavement grids so big faces merge into few boxes and slab
   interiors don't read as boundaries. Real openings (gates,
   driveway notches) are wider and stay open. */
function fillHoles(grid,makeCell){
  var rows=new Map();
  grid.forEach(function(c){
    if(!rows.has(c.iz))rows.set(c.iz,[]);
    rows.get(c.iz).push(c);
  });
  rows.forEach(function(row,iz){
    row.sort(function(p,q){return p.ix-q.ix;});
    for(var i=0;i+1<row.length;i++){
      var gap=row[i+1].ix-row[i].ix-1;
      if(gap>0&&gap<=3)for(var g=1;g<=gap;g++){
        var ix=row[i].ix+g;
        if(!grid.has(colliderKey(ix,iz)))grid.set(colliderKey(ix,iz),makeCell(ix,iz,row[i],row[i+1]));
      }
    }
  });
}
fillHoles(paveGrid,function(ix,iz,a,b){
  return {ix:ix,iz:iz,top:(a.top+b.top)/2,minY:Math.min(a.minY,b.minY)};});
['support','concrete'].forEach(function(tag){
  fillHoles(solidGrids[tag],function(ix,iz,a,b){
    return {ix:ix,iz:iz,minY:Math.min(a.minY,b.minY),
            maxY:Math.max(a.maxY,b.maxY),count:1};});
});
yield {frac:1,phase:'extracting poles'};
var colliders=[];
function wy(modelY){return modelY*o.scale+o.lift;}
/* ---- poles from furniture columns ---- */
var poleCells=new Map();
poleGrid.forEach(function(c){
  var extent=c.maxY-c.minY;
  if(extent<o.poleMinExtent||c.bins.size<3)return;
  var spanBins=Math.floor(c.maxY/0.5)-Math.floor(c.minY/0.5)+1;
  if(c.bins.size<spanBins*0.55)return;              /* gaps = arm/board */
  var mx=c.sx/c.count,mz=c.sz/c.count,baseOk;
  if(o.deckHeightAtModel){
    var deck=o.deckHeightAtModel(mx,mz);
    baseOk=deck===null||deck===undefined?c.minY<=1.25:c.minY<=deck+0.6;
  }else baseOk=c.minY<=1.25||extent>=2.2;           /* tall = bridge pole */
  if(baseOk)poleCells.set(colliderKey(c.ix,c.iz),c);
});
poleCells.forEach(function(c){
  if(c._used)return;
  var cluster=[c],stack=[c];c._used=true;
  while(stack.length){
    var cur=stack.pop();
    for(var dx=-1;dx<=1;dx++)for(var dz=-1;dz<=1;dz++){
      var nb=poleCells.get(colliderKey(cur.ix+dx,cur.iz+dz));
      if(nb&&!nb._used){nb._used=true;cluster.push(nb);stack.push(nb);}
    }
  }
  var minIx=1e9,maxIx=-1e9,minIz=1e9,maxIz=-1e9,sx=0,sz=0,sxx=0,szz=0,n=0,lo=1e9,hi=-1e9;
  cluster.forEach(function(cc){
    minIx=Math.min(minIx,cc.ix);maxIx=Math.max(maxIx,cc.ix);
    minIz=Math.min(minIz,cc.iz);maxIz=Math.max(maxIz,cc.iz);
    sx+=cc.sx;sz+=cc.sz;sxx+=cc.sxx;szz+=cc.szz;n+=cc.count;
    lo=Math.min(lo,cc.minY);hi=Math.max(hi,cc.maxY);
  });
  var w=(maxIx-minIx+1)*o.poleCell,d=(maxIz-minIz+1)*o.poleCell;
  if(w<=1.7&&d<=1.7){
    /* radius from sample spread (surface ring: var sum = r^2),
       tighter than the occupied-cell footprint */
    var varSum=Math.max(0,sxx/n-Math.pow(sx/n,2))+Math.max(0,szz/n-Math.pow(sz/n,2));
    colliders.push({kind:'circle',tag:'pole',
      x:(sx/n)*o.scale,z:(sz/n)*o.scale,
      r:Math.max(0.16,Math.min(0.5,Math.sqrt(varSum)*o.scale+0.05)),
      y0:wy(lo),y1:wy(hi),step:0});
  }else{ /* long furniture run (fence/hedge): per-column circles */
    cluster.forEach(function(cc){
      colliders.push({kind:'circle',tag:'furniture',
        x:(cc.sx/cc.count)*o.scale,z:(cc.sz/cc.count)*o.scale,
        r:o.poleCell*o.scale*0.8,y0:wy(cc.minY),y1:wy(cc.maxY),step:0});
    });
  }
});
/* ---- greedy rectangle merge of grid cells -> box colliders ---- */
function mergeCells(cells,tag,step){
  var byKey=new Map(),sorted=cells.slice().sort(function(p,q){return p.iz-q.iz||p.ix-q.ix;});
  sorted.forEach(function(c){byKey.set(colliderKey(c.ix,c.iz),c);});
  sorted.forEach(function(c){
    if(c._used)return;
    var w=1,d=1;
    while(true){var nx=byKey.get(colliderKey(c.ix+w,c.iz));
      if(!nx||nx._used||Math.abs(nx.y0-c.y0)>0.4||Math.abs(nx.y1-c.y1)>0.4)break;w++;}
    outer:while(true){
      for(var i=0;i<w;i++){var nz=byKey.get(colliderKey(c.ix+i,c.iz+d));
        if(!nz||nz._used||Math.abs(nz.y0-c.y0)>0.4||Math.abs(nz.y1-c.y1)>0.4)break outer;}
      d++;
    }
    for(var iz=0;iz<d;iz++)for(var ix=0;ix<w;ix++)byKey.get(colliderKey(c.ix+ix,c.iz+iz))._used=true;
    var cs=o.cell*o.scale;
    colliders.push({kind:'box',tag:tag,
      x:(c.ix+w/2)*cs,z:(c.iz+d/2)*cs,ha:w*cs/2,hb:d*cs/2,
      ax:1,az:0,bx:0,bz:1,y0:c.y0,y1:c.y1,step:step||0});
  });
}
yield {frac:1,phase:'merging solid colliders'};
/* ---- solid occupancy (railings, supports, concrete, detail) ---- */
var minExtent={railing:0.4,support:0.32,concrete:0.32,detail:0.32};
Object.keys(solidGrids).forEach(function(tag){
  var cells=[],kerbs=[];
  solidGrids[tag].forEach(function(c){
    var extent=c.maxY-c.minY;
    /* Deck-relative filter (concrete/detail, incline fix): a slab
       whose top is at local deck level is road structure, not a
       wall — as a solid box it walled off every ramp >=~10%.
       Protrusion <=0.10 model m: no collider; 0.10-0.44: kerb
       step; above: real barrier. Needs deckHeightAtModel. */
    if((tag==='concrete'||tag==='detail')&&o.deckHeightAtModel){
      var dmx=(c.ix+0.5)*o.cell,dmz=(c.iz+0.5)*o.cell;
      var ddeck=o.deckHeightAtModel(dmx,dmz);
      if(ddeck!==null&&ddeck!==undefined){
        var protrude=c.maxY-ddeck;
        if(protrude<=0.10)return;
        if(protrude<0.44){kerbs.push({ix:c.ix,iz:c.iz,y0:wy(c.maxY)-o.kerbStep,y1:wy(c.maxY)+0.02});return;}
      }
    }
    if(extent>=minExtent[tag]){
      cells.push({ix:c.ix,iz:c.iz,y0:wy(c.minY),y1:wy(c.maxY)});
    }else if((tag==='concrete'||tag==='detail')&&extent>=0.14){
      /* low solid lip = kerb/barrier toe: step collider if it
         sits just above the local deck (or street level) */
      var mx=(c.ix+0.5)*o.cell,mz=(c.iz+0.5)*o.cell,top=c.maxY,ok;
      if(o.deckHeightAtModel){
        var deck=o.deckHeightAtModel(mx,mz);
        ok=deck!==null&&deck!==undefined&&top-deck>0.08&&top-deck<0.55;
      }else ok=top>0.12&&top<0.6;
      if(ok)kerbs.push({ix:c.ix,iz:c.iz,y0:wy(top)-o.kerbStep,y1:wy(top)+0.02});
    }
  });
  mergeCells(cells,tag,0);
  mergeCells(kerbs,'kerb',o.kerbStep);
});
yield {frac:1,phase:'extracting kerbs'};
/* ---- pavement boundary = kerb ---- */
var kerbCells=[];
paveGrid.forEach(function(c){
  var boundary=false;
  [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(dir){
    var nb=paveGrid.get(colliderKey(c.ix+dir[0],c.iz+dir[1]));
    if(!nb||c.top-nb.top>0.09)boundary=true;
  });
  if(boundary)kerbCells.push({ix:c.ix,iz:c.iz,
    y0:wy(c.top)-o.kerbStep,y1:wy(c.top)+0.02});
});
mergeCells(kerbCells,'kerb',o.kerbStep);
stats.colliders=colliders.length;
colliders.forEach(function(c){stats.byTag[c.tag]=(stats.byTag[c.tag]||0)+1;});
return colliders;
}
