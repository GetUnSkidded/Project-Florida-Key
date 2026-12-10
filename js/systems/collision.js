/* js/systems/collision.js — lateral collision world for the
   imported road model: a uniform spatial hash over simplified
   colliders (built by js/systems/colliderBuilder.js from the
   model's merged parts) plus exact 2D tests of the car's OBB
   against circle / capsule-segment / OBB colliders.
   Why not mesh collision: the model is 503,828 triangles merged
   by material type with no per-object nodes. A BVH over the raw
   triangles would still need part-type filtering (asphalt and
   lane paint must not be walls) and would snag on tessellation.
   Simplified colliders extracted per part type (poles as circles,
   railings/kerbs as thin boxes, supports/barriers as boxes) are
   precise where it matters, stable to slide along, and cost a
   handful of tests per physics substep via the hash.
   Coordinates: world metres, x east / z south, heading 0 = +z,
   forward = (sin h, cos h), right = (cos h, -sin h) — matching
   vehicle.js/camera.js. Heights: each collider carries y0..y1;
   a collider only blocks if it overlaps the car's body band, so
   bridge railings don't block the road underneath and overhead
   signal arms don't block at all. Pure math, no THREE, imports
   nothing. */

export var COLLISION_DEFAULTS={
  cellSize:8,          /* m, spatial-hash cell */
  bodyLow:0.12,        /* colliders ending below carY+this are driven over
                          (kerb tops sit ~0.19 above the deck, so they block
                          until physics mounts them; paint/debris do not) */
  bodyHigh:0.10        /* colliders starting above carY+carH-this are overhead */
};

function clamp(v,a,b){return v<a?a:(v>b?b:v);}

/* Closest points between 2D segments p1p2 and p3p4.
   Returns {d2, ax,az (on p1p2), bx,bz (on p3p4)}. */
function segSeg(p1x,p1z,p2x,p2z,p3x,p3z,p4x,p4z){
  var d1x=p2x-p1x,d1z=p2z-p1z,d2x=p4x-p3x,d2z=p4z-p3z,rx=p1x-p3x,rz=p1z-p3z;
  var a=d1x*d1x+d1z*d1z,e=d2x*d2x+d2z*d2z,f=d2x*rx+d2z*rz,s,t;
  if(a<=1e-12&&e<=1e-12){s=0;t=0;}
  else if(a<=1e-12){s=0;t=clamp(f/e,0,1);}
  else{
    var c=d1x*rx+d1z*rz;
    if(e<=1e-12){t=0;s=clamp(-c/a,0,1);}
    else{
      var b=d1x*d2x+d1z*d2z,den=a*e-b*b;
      s=den>1e-12?clamp((b*f-c*e)/den,0,1):0;
      t=(b*s+f)/e;
      if(t<0){t=0;s=clamp(-c/a,0,1);}
      else if(t>1){t=1;s=clamp((b-c)/a,0,1);}
    }
  }
  var ax=p1x+d1x*s,az=p1z+d1z*s,bx=p3x+d2x*t,bz=p3z+d2z*t;
  var dx=ax-bx,dz=az-bz;
  return {d2:dx*dx+dz*dz,ax:ax,az:az,bx:bx,bz:bz};
}

export function createCollisionWorld(opts){
  var o={},k;
  for(k in COLLISION_DEFAULTS)o[k]=COLLISION_DEFAULTS[k];
  if(opts)for(k in opts)o[k]=opts[k];
  var colliders=[],hash=new Map(),stamp=0;

  function cellKey(ix,iz){return (ix+4096)*8192+(iz+4096);}
  function add(c){
    c.id=colliders.length; c._stamp=0;
    if(c.kind==='circle'){c.minX=c.x-c.r;c.maxX=c.x+c.r;c.minZ=c.z-c.r;c.maxZ=c.z+c.r;}
    else if(c.kind==='segment'){
      c.minX=Math.min(c.x1,c.x2)-c.r;c.maxX=Math.max(c.x1,c.x2)+c.r;
      c.minZ=Math.min(c.z1,c.z2)-c.r;c.maxZ=Math.max(c.z1,c.z2)+c.r;
    }else{ /* box: centre + half extents + axes (ax,az),(bx,bz) */
      var ex=Math.abs(c.ax)*c.ha+Math.abs(c.bx)*c.hb;
      var ez=Math.abs(c.az)*c.ha+Math.abs(c.bz)*c.hb;
      c.minX=c.x-ex;c.maxX=c.x+ex;c.minZ=c.z-ez;c.maxZ=c.z+ez;
    }
    colliders.push(c);
    var x0=Math.floor(c.minX/o.cellSize),x1=Math.floor(c.maxX/o.cellSize);
    var z0=Math.floor(c.minZ/o.cellSize),z1=Math.floor(c.maxZ/o.cellSize);
    for(var ix=x0;ix<=x1;ix++)for(var iz=z0;iz<=z1;iz++){
      var key=cellKey(ix,iz),arr=hash.get(key);
      if(!arr){arr=[];hash.set(key,arr);}
      arr.push(c);
    }
    return c;
  }
  function addAll(list){for(var i=0;i<list.length;i++)add(list[i]);return api;}

  /* Broadphase: colliders whose AABB overlaps the query box. */
  function query(minX,minZ,maxX,maxZ,out){
    out=out||[];out.length=0;stamp++;
    var x0=Math.floor(minX/o.cellSize),x1=Math.floor(maxX/o.cellSize);
    var z0=Math.floor(minZ/o.cellSize),z1=Math.floor(maxZ/o.cellSize);
    for(var ix=x0;ix<=x1;ix++)for(var iz=z0;iz<=z1;iz++){
      var arr=hash.get(cellKey(ix,iz));if(!arr)continue;
      for(var i=0;i<arr.length;i++){
        var c=arr[i];
        if(c._stamp===stamp)continue;c._stamp=stamp;
        if(c.maxX<minX||c.minX>maxX||c.maxZ<minZ||c.minZ>maxZ)continue;
        out.push(c);
      }
    }
    return out;
  }

  /* One collider vs the car OBB. pose {x,z,y,heading},
     dims {halfWidth,halfLength,height}. Returns contact
     {collider,nx,nz,depth,px,pz} (normal points from collider
     toward car; px,pz = contact point) or null. */
  function testOne(c,pose,dims,fx,fz,rx,rz){
    /* incline fix: height band vs LOCAL ground at the collider,
       not car-centre height — deck-level concrete uphill read as
       a wall on grades >~7% (stuck bug). pose may carry gradX/Z. */
    var ccx=c.kind==='segment'?(c.x1+c.x2)/2:c.x;
    var ccz=c.kind==='segment'?(c.z1+c.z2)/2:c.z;
    var _cl=function(v){return v<-2.4?-2.4:(v>2.4?2.4:v);};
    var groundY=pose.y+(pose.gradX||0)*_cl(ccx-pose.x)+(pose.gradZ||0)*_cl(ccz-pose.z);
    if(c.y1<groundY+o.bodyLow)return null;                /* drive over */
    if(c.y0>groundY+dims.height-o.bodyHigh)return null;   /* overhead */
    var hw=dims.halfWidth,hl=dims.halfLength,i;
    if(c.kind==='circle'||c.kind==='segment'){
      /* Work in car space: u = right, v = forward. */
      var pts;
      if(c.kind==='circle'){
        var dx=c.x-pose.x,dz=c.z-pose.z;
        pts=[[dx*rx+dz*rz,dx*fx+dz*fz]];
      }else{
        var d1x=c.x1-pose.x,d1z=c.z1-pose.z,d2x=c.x2-pose.x,d2z=c.z2-pose.z;
        pts=[[d1x*rx+d1z*rz,d1x*fx+d1z*fz],[d2x*rx+d2z*rz,d2x*fx+d2z*fz]];
      }
      var best=null;
      if(pts.length===1){
        var cu=clamp(pts[0][0],-hw,hw),cv=clamp(pts[0][1],-hl,hl);
        best={d2:(pts[0][0]-cu)*(pts[0][0]-cu)+(pts[0][1]-cv)*(pts[0][1]-cv),
              ax:pts[0][0],az:pts[0][1],bx:cu,bz:cv};
      }else{
        /* segment vs the 4 rectangle edges (+ endpoints inside) */
        var corners=[[-hw,-hl],[hw,-hl],[hw,hl],[-hw,hl]];
        for(i=0;i<4;i++){
          var a=corners[i],b=corners[(i+1)%4];
          var r=segSeg(pts[0][0],pts[0][1],pts[1][0],pts[1][1],a[0],a[1],b[0],b[1]);
          if(!best||r.d2<best.d2)best=r;
        }
        for(i=0;i<2;i++){
          var pu=clamp(pts[i][0],-hw,hw),pv=clamp(pts[i][1],-hl,hl);
          var dd=(pts[i][0]-pu)*(pts[i][0]-pu)+(pts[i][1]-pv)*(pts[i][1]-pv);
          if(dd<best.d2)best={d2:dd,ax:pts[i][0],az:pts[i][1],bx:pu,bz:pv};
        }
      }
      var dist=Math.sqrt(best.d2);
      if(dist>=c.r)return null;
      var nu,nv,depth=c.r-dist;
      if(dist>1e-6){nu=(best.bx-best.ax)/dist;nv=(best.bz-best.az)/dist;}
      else if(pts.length===1){
        /* circle centre inside the car: exit via the nearest edge */
        var du=hw-Math.abs(pts[0][0]),dv=hl-Math.abs(pts[0][1]);
        if(du<dv){nu=pts[0][0]<0?-1:1;nv=0;depth=c.r+du;}
        else{nu=0;nv=pts[0][1]<0?-1:1;depth=c.r+dv;}
      }else{
        /* segment crosses the car: push perpendicular, toward the
           side the car centre (origin in car space) sits on */
        var sx=pts[1][0]-pts[0][0],sz=pts[1][1]-pts[0][1];
        var sl=Math.sqrt(sx*sx+sz*sz)||1;nu=-sz/sl;nv=sx/sl;
        var mx=(pts[0][0]+pts[1][0])/2,mz=(pts[0][1]+pts[1][1])/2;
        if(nu*(-mx)+nv*(-mz)<0){nu=-nu;nv=-nv;}
      }
      return {collider:c,depth:depth,
        nx:rx*nu+fx*nv,nz:rz*nu+fz*nv,
        px:pose.x+rx*best.bx+fx*best.bz,pz:pose.z+rz*best.bx+fz*best.bz};
    }
    /* box vs car OBB: SAT on car axes + box axes */
    var axes=[[rx,rz],[fx,fz],[c.ax,c.az],[c.bx,c.bz]];
    var cdx=pose.x-c.x,cdz=pose.z-c.z,minOv=Infinity,mnx=0,mnz=0;
    for(i=0;i<4;i++){
      var ax=axes[i][0],az=axes[i][1];
      var carR=Math.abs(ax*rx+az*rz)*hw+Math.abs(ax*fx+az*fz)*hl;
      var boxR=Math.abs(ax*c.ax+az*c.az)*c.ha+Math.abs(ax*c.bx+az*c.bz)*c.hb;
      var dc=cdx*ax+cdz*az,ov=carR+boxR-Math.abs(dc);
      if(ov<=0)return null;
      if(ov<minOv){minOv=ov;var sgn=dc<0?-1:1;mnx=ax*sgn;mnz=az*sgn;}
    }
    return {collider:c,depth:minOv,nx:mnx,nz:mnz,
      px:pose.x-mnx*hw,pz:pose.z-mnz*hw};
  }

  var scratch=[];
  /* All contacts for the car at pose, deepest first.
     opts.ignore: Set of collider ids to skip (kerb mounting). */
  function collideCar(pose,dims,opts){
    var fx=Math.sin(pose.heading),fz=Math.cos(pose.heading);
    var rx=fz,rz=-fx;
    var reach=Math.sqrt(dims.halfWidth*dims.halfWidth+dims.halfLength*dims.halfLength)+0.6;
    var near=query(pose.x-reach,pose.z-reach,pose.x+reach,pose.z+reach,scratch);
    var contacts=[];
    for(var i=0;i<near.length;i++){
      if(opts&&opts.ignore&&opts.ignore.has(near[i].id))continue;
      var ct=testOne(near[i],pose,dims,fx,fz,rx,rz);
      if(ct)contacts.push(ct);
    }
    contacts.sort(function(a,b){return b.depth-a.depth;});
    return contacts;
  }

  var api={add:add,addAll:addAll,query:query,collideCar:collideCar,
    colliders:colliders,
    stats:function(){return {colliders:colliders.length,cells:hash.size};}};
  return api;
}
