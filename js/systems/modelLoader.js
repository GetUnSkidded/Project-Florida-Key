/* js/systems/modelLoader.js — minimal GLB loader (REVISION 8,
   chunked delivery since REVISION 8.2).
   The three-webgpu.js vendor bundle contains no GLTFLoader, and the
   imported map is shipped as a self-produced GLB with a deliberately
   simple structure (single binary buffer; POSITION + NORMAL +
   TEXCOORD_0 + indices per mesh; named meshes/materials; embedded
   PNG textures via baseColorTexture; no skins/animations), so a
   small dedicated loader covers it: fetch with progress, parse the
   JSON + BIN chunks, decode embedded images to THREE.Textures, and
   build one BufferGeometry per mesh at full source quality.
   Returns [{ name, geometry, texture|null }].

   WHY CHUNKED (Revision 8.2): this hosting surface refuses to serve
   any single file somewhere between 8 MiB and 20 MiB — a fetch of
   the monolithic 44 MB assets/map.glb fails at network level
   ("Failed to fetch" / net::ERR_FAILED) even though the file is in
   the build output; the cap is size-based, not extension-based
   (a 44 MB .bin fails identically, an 8 MiB .glb succeeds). Proven
   by an in-page fetch diagnostic against the served build
   (2026-12-08). So the identical GLB bytes ship as six <=8 MiB
   parts under assets/map/ (split from the master map-source.glb,
   kept unserved at the artifact root; concatenation verified
   byte-identical by SHA-256). The loader fetches the parts in
   order, reports true cumulative progress, reassembles the buffer
   in memory and parses it exactly as before — full geometry and
   texture quality, no compression, per the user's gaming-PC call.
   Depends on: global THREE. */

var MODEL_PART_COUNT=6;
var MODEL_TOTAL_BYTES=45924392; /* exact size of the master GLB */

export async function loadGLB(url,onProgress){
  /* `url` is the part prefix: parts are url+'0.bin' .. url+'5.bin'. */
  var buf=new Uint8Array(MODEL_TOTAL_BYTES);
  var got=0;
  for(var p=0;p<MODEL_PART_COUNT;p++){
    var partUrl=url+p+'.bin';
    var res=await fetch(partUrl);
    if(!res.ok)throw new Error('map part '+(p+1)+' of '+MODEL_PART_COUNT+' failed: HTTP '+res.status);
    if(res.body&&res.body.getReader){
      var reader=res.body.getReader();
      for(;;){
        var step=await reader.read();
        if(step.done)break;
        buf.set(step.value,got);got+=step.value.length;
        if(onProgress)onProgress(got/MODEL_TOTAL_BYTES,got);
      }
    }else{
      var ab=await res.arrayBuffer();
      buf.set(new Uint8Array(ab),got);got+=ab.byteLength;
      if(onProgress)onProgress(got/MODEL_TOTAL_BYTES,got);
    }
  }
  if(got!==MODEL_TOTAL_BYTES)throw new Error('map download incomplete: '+got+' of '+MODEL_TOTAL_BYTES+' bytes');
  return parseGLB(buf.buffer);
}

/* opts.flipY: glTF UVs have a top-left origin, so a spec-correct
   GLB needs flipY=false. The map + signal kit were baked with
   flipped V and look right with THREE's default flipY=true, so the
   default stays true for them; traffic cars (Rev33) are spec-
   correct and MUST pass flipY:false — without it every car atlas
   sampled upside down (black panel patches, star wheels). */
export function parseGLB(buf,opts){
  var dv=new DataView(buf);
  if(dv.getUint32(0,true)!==0x46546C67)throw new Error('not a GLB file');
  var jsonLen=dv.getUint32(12,true);
  var jsonText=new TextDecoder().decode(new Uint8Array(buf,20,jsonLen));
  while(jsonText.length&&jsonText.charCodeAt(jsonText.length-1)<=32)jsonText=jsonText.slice(0,-1);
  var json=JSON.parse(jsonText);
  var binOff=20+jsonLen+8;
  var bin=new Uint8Array(buf,binOff,dv.getUint32(20+jsonLen,true));
  function viewBytes(bvi){
    var bv=json.bufferViews[bvi];
    var start=bv.byteOffset||0;
    return bin.slice(start,start+bv.byteLength);
  }
  function accessorData(ai){
    var acc=json.accessors[ai], bv=json.bufferViews[acc.bufferView];
    var start=(bv.byteOffset||0)+(acc.byteOffset||0);
    var comp={5126:[Float32Array,4],5125:[Uint32Array,4],5123:[Uint16Array,2],5121:[Uint8Array,1]}[acc.componentType];
    var ncomp={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[acc.type];
    var bytes=comp[1]*ncomp*acc.count;
    var slice=bin.slice(start,start+bytes);
    return new comp[0](slice.buffer,0,acc.count*ncomp);
  }
  /* embedded textures (full resolution, as converted) */
  var texByIndex=[];
  if(json.textures){
    for(var ti=0;ti<json.textures.length;ti++){
      var img=json.images[json.textures[ti].source];
      var bytes=viewBytes(img.bufferView);
      var blobUrl=URL.createObjectURL(new Blob([bytes],{type:img.mimeType||'image/png'}));
      var tex=new THREE.TextureLoader().load(blobUrl);
      tex.colorSpace=THREE.SRGBColorSpace;
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
      tex.anisotropy=8;
      tex.flipY=!(opts&&opts.flipY===false);
      texByIndex[ti]=tex;
    }
  }
  var parts=[];
  for(var mi=0;mi<json.meshes.length;mi++){
    var mesh=json.meshes[mi], prim=mesh.primitives[0];
    var geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.BufferAttribute(accessorData(prim.attributes.POSITION),3));
    if(prim.attributes.NORMAL!==undefined)geo.setAttribute('normal',new THREE.BufferAttribute(accessorData(prim.attributes.NORMAL),3));
    if(prim.attributes.TEXCOORD_0!==undefined)geo.setAttribute('uv',new THREE.BufferAttribute(accessorData(prim.attributes.TEXCOORD_0),2));
    if(prim.indices!==undefined)geo.setIndex(new THREE.BufferAttribute(accessorData(prim.indices),1));
    if(prim.attributes.NORMAL===undefined)geo.computeVertexNormals();
    var texture=null;
    if(prim.material!==undefined&&json.materials){
      var mat=json.materials[prim.material];
      var bct=mat&&mat.pbrMetallicRoughness&&mat.pbrMetallicRoughness.baseColorTexture;
      if(bct)texture=texByIndex[bct.index]||null;
    }
    parts.push({name:mesh.name||('mesh'+mi),geometry:geo,texture:texture,
      material:(prim.material!==undefined&&json.materials&&json.materials[prim.material])?json.materials[prim.material].name:null});
  }
  return parts;
}

/* Single-file GLB fetch for small models (<8 MiB host cap):
   the traffic signal kit (2.1 MB). Same parser as the map. */
export async function loadGLBFile(url,opts){
  var res=await fetch(url);
  if(!res.ok)throw new Error('GLB fetch failed: HTTP '+res.status+' '+url);
  return parseGLB(await res.arrayBuffer(),opts);
}
