/* js/data/trafficCarData.js — NPC car catalogue (Rev 33, task 99).
   Geometry baked in assets/traffic-cars/cars.glb from the user's
   generic-passenger-car-pack (fab.fbx): 10 bodies, 4 separate wheel
   nodes each, Body/Glass/Optics prims. Local space: +z nose, +x
   right, y=0 ground, uniform 0.75 scale (same shrink as player
   El Camino 1.39x3.45 m). Paint desaturated in the atlas so the
   body material colour tints it. Dims/wheels/lamps measured from
   the converted mesh (tools/build-cars.py in staging 99). */
export var TRAFFIC_CAR_MODELS = {
  compact: { width:1.357, length:2.749, height:1.105, zOff:0.059, tris:7257, cls:'family', mass:1.15, hornPitch:0.82,
    wheels:{FL:[-0.483,0.2,0.879,0.205],FR:[0.483,0.2,0.879,0.205],RL:[-0.483,0.2,-0.879,0.205],RR:[0.483,0.2,-0.879,0.205]},
    head:[[-0.427, 0.536, 1.228], [0.427, 0.536, 1.228]], tail:[[-0.464, 0.593, -1.215], [0.464, 0.593, -1.215]] },
  coupe: { width:1.59, length:3.578, height:1.076, zOff:0.014, tris:6022, cls:'sport', mass:0.95, hornPitch:0.95,
    wheels:{FL:[-0.559,0.252,1.018,0.253],FR:[0.559,0.252,1.018,0.253],RL:[-0.559,0.252,-1.018,0.253],RR:[0.559,0.252,-1.018,0.253]},
    head:[[-0.424, 0.512, 1.645], [0.424, 0.512, 1.645]], tail:[[-0.398, 0.584, -1.67], [0.398, 0.584, -1.67]] },
  hatchback: { width:1.47, length:3.339, height:1.144, zOff:0.033, tris:6808, cls:'family', mass:1.1, hornPitch:0.88,
    wheels:{FL:[-0.587,0.256,1.014,0.253],FR:[0.587,0.256,1.014,0.253],RL:[-0.587,0.256,-1.014,0.253],RR:[0.587,0.256,-1.014,0.253]},
    head:[[-0.48, 0.599, 1.576], [0.477, 0.599, 1.576]], tail:[[-0.463, 0.71, -1.543], [0.46, 0.71, -1.543]] },
  minivan: { width:1.577, length:3.89, height:1.484, zOff:-0.056, tris:7450, cls:'family', mass:1.35, hornPitch:0.78,
    wheels:{FL:[-0.598,0.264,1.198,0.268],FR:[0.598,0.264,1.198,0.268],RL:[-0.598,0.264,-1.198,0.268],RR:[0.598,0.264,-1.198,0.268]},
    head:[[-0.585, 0.525, 1.803], [0.585, 0.525, 1.803]], tail:[[-0.61, 0.75, -1.878], [0.61, 0.75, -1.878]] },
  offroad: { width:1.654, length:3.325, height:1.325, zOff:-0.052, tris:6502, cls:'work', mass:1.4, hornPitch:0.85,
    wheels:{FL:[-0.62,0.302,0.979,0.302],FR:[0.62,0.302,0.979,0.302],RL:[-0.62,0.302,-0.979,0.302],RR:[0.62,0.302,-0.979,0.302]},
    head:[[-0.434, 0.686, 1.402], [0.434, 0.686, 1.402]], tail:[[-0.514, 0.705, -1.433], [0.514, 0.705, -1.433]] },
  pickup: { width:1.745, length:4.372, height:1.433, zOff:-0.1, tris:6918, cls:'work', mass:1.5, hornPitch:0.82,
    wheels:{FL:[-0.616,0.317,1.348,0.317],FR:[0.616,0.317,1.348,0.317],RL:[-0.616,0.317,-1.348,0.317],RR:[0.616,0.317,-1.348,0.317]},
    head:[[-0.562, 0.63, 1.968], [0.562, 0.63, 1.968]], tail:[[-0.621, 0.835, -2.174], [0.621, 0.835, -2.174]] },
  sedan: { width:1.639, length:3.679, height:1.135, zOff:-0.011, tris:7122, cls:'family', mass:1.25, hornPitch:0.9,
    wheels:{FL:[-0.588,0.259,1.11,0.257],FR:[0.592,0.26,1.097,0.257],RL:[-0.59,0.259,-1.103,0.257],RR:[0.586,0.259,-1.104,0.257]},
    head:[[-0.52, 0.525, 1.715], [0.522, 0.525, 1.715]], tail:[[-0.488, 0.573, -1.8], [0.483, 0.573, -1.8]] },
  sport: { width:1.492, length:3.302, height:0.876, zOff:0.104, tris:6268, cls:'sport', mass:1.05, hornPitch:1.05,
    wheels:{FL:[-0.586,0.251,1.035,0.253],FR:[0.586,0.251,1.035,0.253],RL:[-0.571,0.268,-1.035,0.267],RR:[0.571,0.268,-1.035,0.267]},
    head:[[-0.425, 0.454, 1.476], [0.425, 0.454, 1.476]], tail:[[-0.433, 0.418, -1.467], [0.433, 0.418, -1.467]] },
  suv: { width:1.745, length:3.892, height:1.461, zOff:-0.056, tris:7951, cls:'premium', mass:1.55, hornPitch:0.88,
    wheels:{FL:[-0.616,0.315,1.152,0.317],FR:[0.616,0.315,1.152,0.317],RL:[-0.616,0.315,-1.152,0.317],RR:[0.616,0.315,-1.152,0.317]},
    head:[[-0.558, 0.579, 1.777], [0.558, 0.579, 1.777]], tail:[[-0.634, 0.798, -1.898], [0.634, 0.798, -1.898]] },
  wagon: { width:1.646, length:3.699, height:1.168, zOff:-0.016, tris:6982, cls:'family', mass:1.3, hornPitch:0.87,
    wheels:{FL:[-0.591,0.26,1.111,0.257],FR:[0.591,0.26,1.111,0.257],RL:[-0.591,0.26,-1.111,0.257],RR:[0.591,0.26,-1.111,0.257]},
    head:[[-0.523, 0.527, 1.72], [0.523, 0.527, 1.72]], tail:[[-0.549, 0.578, -1.8], [0.549, 0.578, -1.8]] },
};
/* Paint palette (multiplies desaturated atlas; whites/greys common,
   Florida brights rarer). */
export var TRAFFIC_CAR_COLOURS = [
  0xf2f2f0,0xf2f2f0,0xd8dadc,0xb9bec4,0x8a9099,0x3a3f45,0x17181a,
  0x7a1f1f,0xb03030,0x1f3a6e,0x2a5faa,0x7fb2d9,0x1e5c46,0x3f7a4a,
  0xd9a441,0xe07b2a,0x6e4a2f,0x9a7b5a,0x5a3a6e,0x2a7a8a,0xe8dcc0];
/* Model weights by zone (trafficSpawn.zoneAt). Nicer/faster cars
   beachfront+downtown, work vehicles marina/industrial, family
   cars residential. Weights need not sum to 1. */
export var ZONE_MODEL_WEIGHTS = {
  beachfront:{sport:5,coupe:4,suv:5,sedan:3,offroad:2,compact:1,hatchback:1,wagon:1,minivan:1,pickup:1},
  downtown:  {sedan:5,suv:4,coupe:3,compact:3,hatchback:3,sport:2,wagon:2,minivan:2,pickup:1,offroad:1},
  corridor:  {sedan:4,pickup:3,suv:3,minivan:3,wagon:2,hatchback:2,compact:2,coupe:1,offroad:2,sport:1},
  residential:{sedan:4,wagon:4,hatchback:4,compact:4,minivan:3,suv:2,pickup:2,coupe:1,offroad:1,sport:1},
  marina:    {pickup:6,offroad:4,suv:3,wagon:2,sedan:2,minivan:1,compact:1,hatchback:1,coupe:0,sport:1},
  industrial:{pickup:7,offroad:4,minivan:2,wagon:2,sedan:2,compact:1,hatchback:1,suv:1,coupe:0,sport:0},
  conservation:{offroad:4,pickup:3,suv:2,wagon:2,compact:1,sedan:1,hatchback:1,minivan:0,coupe:0,sport:0}
};
/* Relative traffic density by zone (spawn target multiplier). */
export var ZONE_DENSITY = { beachfront:1.15, downtown:1.3, corridor:1.0,
  residential:0.65, marina:0.8, industrial:0.7, conservation:0.35 };
export var TRAFFIC_CARS_URL = 'assets/traffic-cars/cars.glb';
export var TRAFFIC_HORN_URLS = { car:['assets/audio/horn-car-a.ogg',
  'assets/audio/horn-car-b.ogg','assets/audio/horn-car-c.ogg'],
  truck:'assets/audio/horn-truck.ogg' };
