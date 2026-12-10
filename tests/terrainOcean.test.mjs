// Node tests with a stubbed THREE (no GPU): splat logic, foam band,
// ocean time-of-day look, layer construction, manifest integrity.
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';

class Color { constructor(r=1,g=r,b=r){ if(typeof r==='number'&&g===r&&b===r&&r>1){this.r=((r>>16)&255)/255;this.g=((r>>8)&255)/255;this.b=(r&255)/255;} else {this.r=r;this.g=g;this.b=b;} }
  copy(c){this.r=c.r;this.g=c.g;this.b=c.b;return this;} lerp(c,t){this.r+=(c.r-this.r)*t;this.g+=(c.g-this.g)*t;this.b+=(c.b-this.b)*t;return this;} }
class Vec2 { set(x,y){this.x=x;this.y=y;} }
class Material { constructor(o={}){Object.assign(this,o); this.normalScale=new Vec2(); this.clearcoatNormalScale=new Vec2(); if(!(this.color instanceof Color)) this.color=new Color(this.color??0xffffff);} dispose(){} }
class BufferAttribute { constructor(a,n){this.array=a;this.itemSize=n;this.count=a.length/n;}
  getX(i){return this.array[i*this.itemSize];} getY(i){return this.array[i*this.itemSize+1];} getZ(i){return this.array[i*this.itemSize+2];} }
class BufferGeometry { constructor(){this.attributes={};}
  setAttribute(n,a){this.attributes[n]=a;} setIndex(i){this.index=i;}
  computeVertexNormals(){ const n=this.attributes.position.count; const a=new Float32Array(n*3); for(let i=0;i<n;i++)a[i*3+1]=1; this.attributes.normal=new BufferAttribute(a,3); }
  computeBoundingSphere(){this.boundingSphere={};} rotateX(){return this;} dispose(){} }
class Mesh { constructor(g,m){this.geometry=g;this.material=m;this.position={x:0,y:0,z:0,copy(v){Object.assign(this,v);}};this.quaternion={copy(){}};this.scale={copy(){}};} }
class Group { constructor(){this.children=[];this.position={copy(){}};this.quaternion={copy(){}};this.scale={copy(){}};} add(c){this.children.push(c);} }
globalThis.THREE = { Color, MeshStandardMaterial: Material, MeshPhysicalMaterial: Material, MeshBasicMaterial: Material,
  BufferAttribute, Float32BufferAttribute: BufferAttribute, BufferGeometry, Mesh, Group,
  PlaneGeometry: class extends BufferGeometry { constructor(){super(); this.attributes.position=new BufferAttribute(new Float32Array(12),3);} },
  RepeatWrapping: 1, SRGBColorSpace: 'srgb', NoColorSpace: '', DoubleSide: 2,
  TextureLoader: class { async loadAsync(){ return { repeat:new Vec2(), offset:{x:0,y:0}, dispose(){} }; } } };
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
globalThis.URL.createObjectURL = () => 'blob:x'; globalThis.URL.revokeObjectURL = () => {};

const tm = await import('../js/systems/terrainMaterials.js');
const oc = await import('../js/systems/ocean.js');
let n = 0; const ok = (c,m) => { assert(c,m); n++; };

// Splat: underwater = wet, beach = sand, inland high = grass, steep sheds grass
let w = tm.terrainSplatWeights(0,-0.5,0,1); ok(w.wetSand>0.85 && w.grass<0.05,'underwater wet, no grass');
w = tm.terrainSplatWeights(10,0.7,10,1); ok(w.wetSand<0.75 && w.grass<0.2,'beach mostly dry sand');
w = tm.terrainSplatWeights(100,6,100,1); ok(w.grass>0.9,'high inland grass');
w = tm.terrainSplatWeights(100,6,100,0.45); ok(w.grass<0.45 && w.dirtGrass>0.2,'steep slope sheds grass to dirt');
w = tm.terrainSplatWeights(0,6,0,1,{roadDistance:0}); ok(w.grass<0.05,'no grass on road verge centre');
for (const [x,y,z] of [[0,0,0],[50,1.43,-80],[-200,3,300],[123,-1,456]]) {
  const s = tm.terrainSplatWeights(x,y,z,0.95);
  ok(Object.values(s).every(v=>v>=0&&v<=1),'weights in 0..1');
}
// Gradual: grass alpha rises monotonically-ish with height (noise averaged out)
const gAt = h => { let s=0; for(let i=0;i<40;i++) s+=tm.terrainSplatWeights(i*37.3,h,i*51.7,1).grass; return s/40; };
ok(gAt(0.5)<gAt(1.8) && gAt(1.8)<gAt(4),'grass increases with height gradually: '+[gAt(0.5),gAt(1.8),gAt(4)].map(v=>v.toFixed(2)));
// Macro tint varies, stays sane
const tints = new Set(); for(let i=0;i<20;i++) tints.add(tm.terrainMacroTint('grass',i*61,i*47)[1].toFixed(3));
ok(tints.size>8,'macro tint varies across island');

// Layer construction shares position buffer, RGBA colour, world UV scale
const pos = new BufferAttribute(new Float32Array([0,0,0, 70,2,0, 0,3,70, 70,4,70]),3);
const srcGeo = new BufferGeometry(); srcGeo.setAttribute('position',pos); srcGeo.setIndex([0,1,2,2,1,3]);
const srcMesh = new Mesh(srcGeo,null);
const { materials, ready } = tm.createTerrainMaterials({});
await ready;
ok(materials.grass.map && materials.grass.normalMap && materials.wetSand.map===materials.sand.map,'maps assigned, wet shares sand');
const group = tm.applyTerrainPBR(srcMesh, materials, {});
ok(group.children.length===4,'4 terrain layers');
ok(group.children.every(l=>l.geometry.attributes.position===pos),'position buffer shared');
ok(group.children.every(l=>l.geometry.attributes.color.itemSize===4),'RGBA splat colour');
const grassUV = group.children[3].geometry.attributes.uv.array;
ok(Math.abs(grassUV[2])>5,'grass UV in tile units (70m / 7m tile, rotated)');

// Ocean look: day teal+transparent shallows, sunset pink+glint, night dark
const day = oc.oceanLightingAt({sunElevationDeg:45}), set = oc.oceanLightingAt({sunElevationDeg:6}), night = oc.oceanLightingAt({sunElevationDeg:-18});
ok(day.day>0.95 && day.water[2]>day.water[0],'day teal');
ok(set.sunset>0.6 && set.skyTint[0]>0.6 && set.roughness<day.roughness,'sunset pink, tighter glint');
ok(night.night>0.95 && night.water[2]<0.06 && night.foamOpacity<day.foamOpacity,'night dark, foam dim');
const ocean = oc.createOcean({ heightAt:(x,z)=> 3 - Math.hypot(x,z)/60, foamBounds:{minX:-300,maxX:300,minZ:-300,maxZ:300} });
await ocean.ready;
ok(ocean.material.normalMap && ocean.material.clearcoatNormalMap,'two normal layers bound');
ok(ocean.foam && ocean.foam.geometry.attributes.position.count>50,'foam band built around island contour');
const foamAlpha = ocean.foam.geometry.attributes.color.array;
ok(Math.max(...foamAlpha.filter((_,i)=>i%4===3))>0.4,'foam alpha peaks at waterline');
ocean.setTimeOfDay({sunElevationDeg:-18}); const nightCol = ocean.material.color.b;
ocean.setTimeOfDay({sunElevationDeg:45}); ok(ocean.material.color.b>nightCol,'setTimeOfDay retints water');
ocean.update(0.016, 10); ok(ocean.water.position.y!==0,'swell breathing moves plane');
const low = oc.createOcean({ quality:'low', heightAt:()=>0 }); await low.ready;
ok(low.material.clearcoat===0 && !low.foam,'low quality: no clearcoat, no foam');

// Manifest: every shipped file <8MiB, hashes match
const root = new URL('../assets/textures/', import.meta.url).pathname;
const man = JSON.parse(fs.readFileSync(root+'manifest.json','utf8'));
let total=0;
for (const [set,maps] of Object.entries(man.files)) for (const [map,e] of Object.entries(maps)) {
  const parts = e.parts ?? [e.file];
  const data = Buffer.concat(parts.map(p=>fs.readFileSync(`${root}${set}/${p}`)));
  ok(data.length===e.bytes && crypto.createHash('sha256').update(data).digest('hex')===e.sha256, `${set}/${map} hash`);
  ok(parts.every(p=>fs.statSync(`${root}${set}/${p}`).size < 8*1024*1024), `${set}/${map} under file cap`);
  total += e.bytes;
}
console.log(`terrainOcean.test: ${n} checks passing, payload ${(total/1048576).toFixed(1)} MiB`);
