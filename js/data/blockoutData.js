/* js/data/blockoutData.js — grey building BLOCKOUT zoning data
   (Revision 26 staging (blockout refactor: coast/sidewalk/driveway/parking)). Zone polygons are the approved mockup
   (~/workspace/florida-key-zoning/ZONING.md, zoning-mockup.png)
   in world metres (x east, z south, north = -z). Priority order
   matters where polygons overlap: downtown/civic/corridor win
   over residential, conservation wins over everything it covers
   except the named cores. P-1 = no buildings.
   Type specs: w/d = footprint width/depth ranges (m, width is
   the street-facing frontage), h = height range (m; car is
   1.39 x 3.45 m, ~1.07 m tall, 1 storey ~3 m), weight =
   relative pick frequency, roof: 'flat' | 'pitched' | 'canopy'.
   Depends on: nothing. */

export var BLOCKOUT_ZONES = [
  { code: 'C-1', name: 'Downtown Commercial Core', clear: 3.4, gap: 0.4, minH: 0.65,
    sidewalk: 3.4, front: 3.4, dist: [6, 58], fill: 1.0,
    polys: [[[-15,235],[265,235],[265,600],[120,615],[-15,600]]],
    types: [
      { type:'shopfront', w:[8,13], d:[13,20], h:[6,14], weight:6, roof:'flat' },
      { type:'cafe-bar',  w:[8,12], d:[12,17], h:[6,11], weight:3, roof:'flat' },
      { type:'office',    w:[12,18],d:[14,21], h:[9,14], weight:2, roof:'flat' },
      { type:'apartments',w:[13,19],d:[14,20], h:[10,14],weight:2, roof:'flat' },
      { type:'market',    w:[16,24],d:[15,22], h:[6,9],  weight:1, roof:'flat' },
      { type:'parking',   w:[14,22],d:[12,18], h:[0.15,0.15], weight:1, roof:'flat' }
    ] },
  { code: 'CV', name: 'Civic Campus', clear: 5, gap: 2, minH: 0.65,
    sidewalk: 3, front: 10, dist: [10, 62], fill: 0.95,
    polys: [[[95,-95],[292,-120],[292,235],[265,235],[95,235]]],
    types: [
      { type:'school',  w:[20,32], d:[15,22], h:[7,11], weight:2, roof:'flat' },
      { type:'clinic',  w:[16,26], d:[14,20], h:[9,13], weight:1, roof:'flat' },
      { type:'civic',   w:[13,20], d:[12,18], h:[7,11], weight:3, roof:'flat' },
      { type:'parking', w:[16,24], d:[13,19], h:[0.15,0.15], weight:1, roof:'flat' }
    ] },
  { code: 'MU', name: 'Mixed-Use Overseas Corridor', clear: 5, gap: 1.6, minH: 0.65,
    sidewalk: 3, front: 9.5, dist: [10, 58], fill: 1.0,
    polys: [[[-235,-330],[-120,-300],[30,-185],[185,-95],[330,-150],
             [345,-215],[205,-170],[55,-255],[-105,-365],[-225,-395]],
            [[-5,-120],[95,-120],[95,235],[-15,235]]],
    types: [
      { type:'motel',     w:[16,26], d:[11,15], h:[6,9],  weight:3, roof:'flat' },
      { type:'diner',     w:[10,15], d:[10,14], h:[4.5,6],weight:2, roof:'flat' },
      { type:'retail',    w:[12,19], d:[12,18], h:[5,8],  weight:4, roof:'flat' },
      { type:'market',    w:[17,25], d:[15,21], h:[6,9],  weight:1, roof:'flat' },
      { type:'apartments',w:[13,19], d:[12,17], h:[8,12], weight:2, roof:'flat' },
      { type:'storage',   w:[17,26], d:[13,18], h:[4,6],  weight:1, roof:'flat' },
      { type:'parking',   w:[18,28], d:[14,22], h:[0.15,0.15], weight:1, roof:'flat' }
    ] },
  { code: 'R-B', name: 'Beachfront Resort / Hotels', clear: 5.5, gap: 2, minH: 0.8,
    sidewalk: 3, front: 10, dist: [10, 58], fill: 0.92,
    polys: [[[285,-735],[455,-700],[455,610],[360,690],[300,620],
             [292,250],[288,-180],[300,-520]]],
    types: [
      { type:'hotel',     w:[22,34], d:[16,24], h:[12,20], weight:5, roof:'flat' },
      { type:'condo',     w:[17,26], d:[14,20], h:[11,18], weight:4, roof:'flat' },
      { type:'beach-bar', w:[10,15], d:[10,14], h:[4.5,7], weight:2, roof:'pitched' },
      { type:'parking',   w:[18,28], d:[14,22], h:[0.15,0.15], weight:1, roof:'flat' }
    ] },
  { code: 'M-1', name: 'Marina & Working Waterfront', clear: 5, gap: 2, minH: 0.65,
    sidewalk: 2.5, front: 9, dist: [9, 55], fill: 0.9,
    polys: [[[-330,600],[360,600],[430,690],[300,790],[-260,790],[-390,690]]],
    types: [
      { type:'boat-storage', w:[18,28], d:[14,20], h:[7,10], weight:3, roof:'pitched' },
      { type:'marina-shed',  w:[13,20], d:[11,16], h:[5,8],  weight:4, roof:'pitched' },
      { type:'fish-market',  w:[13,19], d:[11,16], h:[5,7],  weight:2, roof:'flat' },
      { type:'trailer',      w:[9,12],  d:[5,7],   h:[3,4],  weight:3, roof:'flat' },
      { type:'parking',      w:[18,28], d:[14,22], h:[0.15,0.15], weight:1, roof:'flat' }
    ] },
  { code: 'I-1', name: 'Industrial & Utilities', clear: 5.5, gap: 2.4, minH: 0.65,
    sidewalk: 2.5, front: 10, dist: [10, 60], fill: 0.92,
    polys: [[[-455,250],[-180,250],[-165,600],[-330,600],[-430,520]]],
    types: [
      { type:'warehouse', w:[16,24], d:[13,19], h:[7,11], weight:4, roof:'flat' },
      { type:'workshop',  w:[13,20], d:[12,17], h:[5,8],  weight:4, roof:'pitched' },
      { type:'utility',   w:[14,21], d:[12,18], h:[6,10], weight:2, roof:'flat' },
      { type:'parking',   w:[16,24], d:[13,19], h:[0.15,0.15], weight:1, roof:'flat' }
    ] },
  { code: 'P-1', name: 'Turtle Hammock Conservation', clear: 0,
    dist: [0, 0], fill: 0,
    polys: [[[-500,-760],[-300,-760],[-320,-560],[-225,-395],[-300,-395],
             [-320,-180],[-300,120],[-455,250],[-500,80]],
            [[0,-490],[150,-490],[150,-360],[60,-280],[0,-350]]],
    types: [] },
  { code: 'R-1', name: 'Coral Gardens Residential', clear: 5, gap: 3.2, minH: 0.65,
    sidewalk: 3, front: 7.5, dist: [9, 46], fill: 0.88,
    polys: [[[-300,-395],[-105,-365],[55,-255],[-15,-120],[-15,235],
             [-180,250],[-300,120],[-320,-180]]],
    types: [
      { type:'house',     w:[9,12],  d:[10,13],  h:[4,6.5], weight:6, roof:'pitched' },
      { type:'duplex',    w:[11,15], d:[10,13], h:[6,8],   weight:3, roof:'pitched' },
      { type:'cottage',   w:[7,10],  d:[8,10],  h:[3.5,5], weight:2, roof:'pitched' },
      { type:'corner-store', w:[11,15], d:[10,13], h:[5,7], weight:1, roof:'flat' }
    ] },
  { code: 'R-2', name: 'North Key Estates Residential', clear: 5, gap: 3.2, minH: 0.65,
    sidewalk: 3, front: 7.5, dist: [9, 46], fill: 0.88,
    polys: [[[-300,-760],[300,-760],[300,-520],[288,-330],[95,-330],
             [-40,-390],[-225,-395],[-320,-560]]],
    types: [
      { type:'house',     w:[9,13],  d:[10,14],  h:[4.5,7], weight:6, roof:'pitched' },
      { type:'duplex',    w:[11,16], d:[10,14], h:[6,8.5], weight:3, roof:'pitched' },
      { type:'apartment-court', w:[16,24], d:[12,16], h:[7,10], weight:2, roof:'flat' }
    ] }
];

/* Hand-placed landmarks/specials (searched outward until the
   same placement checks pass). angle = facing heading rad,
   forward = (sin, cos) toward the street. */
export var BLOCKOUT_LANDMARKS = [
  { type:'town-hall', zone:'C-1', x:78,  z:330, w:24, d:18, h:15, roof:'flat', angle:-Math.PI/2 },
  { type:'market',    zone:'C-1', x:120, z:470, w:30, d:22, h:8,  roof:'flat', angle:-Math.PI/2 },
  { type:'gas-station', zone:'MU', x:120, z:-160, w:16, d:12, h:5, roof:'canopy', angle:Math.PI },
  { type:'gas-station', zone:'MU', x:30,  z:60,  w:16, d:12, h:5,  roof:'canopy', angle:-Math.PI/2 },
  { type:'hotel',     zone:'R-B', x:385, z:180, w:38, d:22, h:20, roof:'flat', angle:-Math.PI/2 },
  { type:'fire-station', zone:'CV', x:240, z:330, w:24, d:18, h:9, roof:'flat', angle:Math.PI },
  { type:'water-tower', zone:'I-1', x:-300, z:420, w:10, d:10, h:24, roof:'tower', angle:0 },
  { type:'marina-office', zone:'M-1', x:-180, z:660, w:20, d:14, h:7, roof:'pitched', angle:Math.PI }
];

export var BLOCKOUT_DEFAULTS = {
  seed: 20261208,
  gridStep: 12.0,          /* candidate lot spacing (m) */
  jitter: 1.2,
  intersectionClear: 27, /* centre -> building centre min (sightlines) */
  spawn: { x: -262.5, z: 632.5, clear: 34 },
  coastMinH: 0.65,        /* terrain floor, footprint + margin (off beach) */
  coastMargin: 3,        /* no-hang margin sampled around footprint */
  accessMaxReach: 42,    /* driveway/apron must reach a road within this */
  maxSlope: 2.0,         /* terrain height range across footprint */
  sink: 0.45             /* base sunk below lowest corner (no float) */
};
