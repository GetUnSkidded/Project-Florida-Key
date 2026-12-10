/* js/systems/colliderSampling.js — geometry occupancy sampling
   (split from colliderBuilder.js Rev 18). Generator: yields
   progress, returns the occupancy grids. */
import { classifyPart, colliderKey } from './colliderClassify.js';
export function* sampleColliderGrids(parts,o,stats){
  var poleGrid=new Map(),paveGrid=new Map(),solidGrids={};
  ['railing','support','concrete','detail'].forEach(function(t){solidGrids[t]=new Map();});
  var totalTris=0,pi;
  for(pi=0;pi<parts.length;pi++){
    var g0=parts[pi].geometry||parts[pi];
    var n0=g0.index?g0.index.count:(g0.attributes.position.count);
    totalTris+=Math.floor(n0/3);
  }
  var doneTris=0;
  function point(x,y,z,cls){
    stats.samples++;
    if(cls==='furniture'||cls==='detail'){
      var ix=Math.floor(x/o.poleCell),iz=Math.floor(z/o.poleCell),k=colliderKey(ix,iz);
      var c=poleGrid.get(k);
      if(!c){c={ix:ix,iz:iz,minY:y,maxY:y,count:0,sx:0,sz:0,sxx:0,szz:0,bins:new Set()};poleGrid.set(k,c);}
      if(y<c.minY)c.minY=y; if(y>c.maxY)c.maxY=y;
      c.count++;c.sx+=x;c.sz+=z;c.sxx+=x*x;c.szz+=z*z;c.bins.add(Math.floor(y/0.5));
    }
    if(cls==='pavement'){
      var px=Math.floor(x/o.cell),pz=Math.floor(z/o.cell),pk=colliderKey(px,pz);
      var pc=paveGrid.get(pk);
      if(!pc){pc={ix:px,iz:pz,top:y,minY:y};paveGrid.set(pk,pc);}
      if(y>pc.top)pc.top=y; if(y<pc.minY)pc.minY=y;
    }else if(solidGrids[cls]){
      var sx2=Math.floor(x/o.cell),sz2=Math.floor(z/o.cell),sk=colliderKey(sx2,sz2);
      var grid=solidGrids[cls],sc=grid.get(sk);
      if(!sc){sc={ix:sx2,iz:sz2,minY:y,maxY:y,count:0};grid.set(sk,sc);}
      if(y<sc.minY)sc.minY=y; if(y>sc.maxY)sc.maxY=y; sc.count++;
    }
  }
  for(pi=0;pi<parts.length;pi++){
    var part=parts[pi],cls=classifyPart(part.name);
    var geo=part.geometry||part;
    var pos=geo.attributes.position.array;
    var idx=geo.index?geo.index.array:null;
    var triCount=Math.floor((idx?idx.length:pos.length/3)/3);
    stats.parts.push({name:part.name,cls:cls,triangles:triCount});
    if(cls==='unknown')stats.unknownParts.push(part.name);
    if(cls==='ground'||cls==='unknown'){doneTris+=triCount;continue;}
    for(var t=0;t<triCount;t++){
      var a=idx?idx[t*3]:t*3,b=idx?idx[t*3+1]:t*3+1,c2=idx?idx[t*3+2]:t*3+2;
      var ax=pos[a*3],ay=pos[a*3+1],az=pos[a*3+2];
      var bx=pos[b*3],by=pos[b*3+1],bz=pos[b*3+2];
      var cx=pos[c2*3],cy=pos[c2*3+1],cz=pos[c2*3+2];
      point(ax,ay,az,cls);point(bx,by,bz,cls);point(cx,cy,cz,cls);
      /* edge points: kerb/wall boundaries live on long edges */
      var edges=[[ax,ay,az,bx,by,bz],[bx,by,bz,cx,cy,cz],[cx,cy,cz,ax,ay,az]];
      for(var e=0;e<3;e++){
        var E=edges[e],dx=E[3]-E[0],dy=E[4]-E[1],dz=E[5]-E[2];
        var len=Math.sqrt(dx*dx+dy*dy+dz*dz);
        var n=Math.min(256,Math.floor(len/o.sampleSpacing));
        for(var s=1;s<n;s++){var f=s/n;point(E[0]+dx*f,E[1]+dy*f,E[2]+dz*f,cls);}
      }
      /* pavement top faces: rasterise at grid resolution, else a
         big sidewalk slab samples sparsely and its interior holes
         read as phantom kerbs across the pavement */
      if(cls==='pavement'){
        var pnx=(by-ay)*(cz-az)-(bz-az)*(cy-ay);
        var pny=(bz-az)*(cx-ax)-(bx-ax)*(cz-az);
        var pnz=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
        if(Math.abs(pny)>=Math.abs(pnx)&&Math.abs(pny)>=Math.abs(pnz)){
          var gx0=Math.floor(Math.min(ax,bx,cx)/o.cell),gx1=Math.floor(Math.max(ax,bx,cx)/o.cell);
          var gz0=Math.floor(Math.min(az,bz,cz)/o.cell),gz1=Math.floor(Math.max(az,bz,cz)/o.cell);
          if((gx1-gx0+1)*(gz1-gz0+1)<=30000){
            var den=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
            if(Math.abs(den)>1e-9)for(var gi=gx0;gi<=gx1;gi++)for(var gj=gz0;gj<=gz1;gj++){
              var px=(gi+0.5)*o.cell,pz=(gj+0.5)*o.cell;
              var w0=((bz-cz)*(px-cx)+(cx-bx)*(pz-cz))/den;
              var w1=((cz-az)*(px-cx)+(ax-cx)*(pz-cz))/den;
              var w2=1-w0-w1;
              if(w0>=-0.01&&w1>=-0.01&&w2>=-0.01)
                point(px,ay*w0+by*w1+cy*w2,pz,cls);
            }
          }
        }
      }
      /* interior lattice for big faces (piers, slabs) */
      var ux=bx-ax,uy=by-ay,uz=bz-az,vx=cx-ax,vy=cy-ay,vz=cz-az;
      var area=0.5*Math.sqrt(Math.pow(uy*vz-uz*vy,2)+Math.pow(uz*vx-ux*vz,2)+Math.pow(ux*vy-uy*vx,2));
      var m=Math.min(14,Math.floor(Math.sqrt(2*area)/o.sampleSpacing));
      for(var i=1;i<m;i++)for(var j=1;j<m-i;j++){
        var fu=i/m,fv=j/m;
        point(ax+ux*fu+vx*fv,ay+uy*fu+vy*fv,az+uz*fu+vz*fv,cls);
      }
      doneTris++;
      /* INTEGRATION CHANGE (was every 16384 tris): yield 4x more
         often so the main thread stays responsive on slow CPUs
         while the render loop runs alongside the build. */
      if((t&4095)===4095)yield {frac:totalTris?doneTris/totalTris:1,phase:'sampling '+part.name};
    }
    yield {frac:totalTris?doneTris/totalTris:1,phase:'sampling '+part.name};
  }
  /* INTEGRATION CHANGE: the post-sampling phases below originally
     ran inside a single gen.next() call; yields between phases keep
     the main thread responsive on slow CPUs (results unchanged). */
  return {poleGrid:poleGrid,paveGrid:paveGrid,solidGrids:solidGrids};
}
