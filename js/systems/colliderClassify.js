/* js/systems/colliderClassify.js — builder defaults + part
   classification (split from colliderBuilder.js Rev 18). */
export var BUILDER_DEFAULTS={
  scale:1.25, lift:1.6,       /* config MODEL_SCALE / MODEL_LIFT */
  cell:0.36,                  /* model m, solid/pavement grid */
  poleCell:0.30,              /* model m, furniture column grid */
  sampleSpacing:0.42,         /* model m between geometry samples */
  poleMinExtent:0.9,          /* model m of vertical coverage = pole */
  kerbStep:0.19,              /* world m, pavement kerb step height */
  deckHeightAtModel:null      /* optional fn(mx,mz)->model deck y|null */
};
export function classifyPart(name){
  var n=String(name||'').toLowerCase().replace(/[^a-z]/g,'');
  if(/trafficlight|streetlight|lamp|lightpole|signal/.test(n))return 'furniture';
  if(/railing|rail|fence|guard/.test(n))return 'railing';
  if(/bridgesupport|support|pier|pillar|column/.test(n))return 'support';
  if(/pavement|sidewalk|footpath/.test(n))return 'pavement';
  if(/concrete|barrier|wall|curb|kerb/.test(n))return 'concrete';
  if(/detail|furniture|bench|sign|hydrant|bollard/.test(n))return 'detail';
  if(/asphalt|lane|crossing|road|marking/.test(n))return 'ground';
  return 'unknown';
}
export function colliderKey(ix,iz){return (ix+8192)*16384+(iz+8192);}
