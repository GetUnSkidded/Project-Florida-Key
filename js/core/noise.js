/* js/core/noise.js — seeded RNG + Perlin-style noise.
   Moved verbatim from the inline script in Step 2 (same seed, same math,
   so terrain generation is bit-identical). Pure math: no DOM, no THREE.
   Depends on: nothing. */

/* ---------- seeded RNG + Perlin-style noise ---------- */
export function mulberry(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;var t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
export var rng=mulberry(1337);
var perm=new Uint8Array(512);var p=[];for(var i=0;i<256;i++)p[i]=i;
for(var i=255;i>0;i--){var j=Math.floor(rng()*(i+1));var t=p[i];p[i]=p[j];p[j]=t;}
for(var i=0;i<512;i++)perm[i]=p[i&255];
function fade(t){return t*t*(3-2*t);}
function grad(h,x,y){switch(h&3){case 0:return x+y;case 1:return -x+y;case 2:return x-y;default:return -x-y;}}
export function perlin(x,y){
  var X=Math.floor(x)&255,Y=Math.floor(y)&255;x-=Math.floor(x);y-=Math.floor(y);
  var u=fade(x),v=fade(y);
  var a=perm[X]+Y,b=perm[X+1]+Y;
  return ((grad(perm[a],x,y)*(1-u)+grad(perm[b],x-1,y)*u)*(1-v)+(grad(perm[a+1],x,y-1)*(1-u)+grad(perm[b+1],x-1,y-1)*u)*v)*1.42;
}
export function fbm(x,y){return perlin(x,y)*0.6+perlin(x*2.1,y*2.1)*0.28+perlin(x*4.3,y*4.3)*0.12;}
