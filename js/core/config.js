/* js/core/config.js — shared constants.
   REVISION 8 (imported-map island): the traced blueprint map is
   GONE. The road network is the downloaded Alphaland city map
   (assets/map.glb, centred at origin, flat deck at y=0), and the
   island is a procedural Perlin heightfield shaped around it:
   road footprint spans x [-343,343], z [-581,581]; the island
   superellipse (below) adds a beach margin on every side.
   Terrain plane 1900x2400 at 5 m spacing covers island + seabed.
   Depends on: nothing. */

export var TW=1900, TD=2400, SX=380, SZ=480;
/* island falloff: superellipse |x/A|^P + |z/B|^P, coast at r=1
   (before noise perturbation), so the island follows the road
   grid's oblong shape with rounded corners. */
export var ISLAND_A=500, ISLAND_B=750, ISLAND_P=3;
/* REVISION 9 — the imported road model ALONE is scaled x1.25 and
   lifted +1.6 m (the terrain/island is NOT scaled). The scale is
   uniform, so the model's proportions and relative deck heights
   (flat streets vs the elevated bridge) are preserved; the lift
   puts the LOWEST deck (model y=0) at world y=1.60, clear of the
   ocean surface (y=0, swell peaks at +0.07) that used to wash
   over the flat streets. importedMap.js applies the transform to
   the model group; terrain.js applies the same transform to every
   baked-grid lookup, so plateau / groundHeight / spawn all agree
   with the visible model. Scaled footprint: x +-429, z +-726 m;
   bridge deck tops out at 9.75*1.25+1.6 = 13.79 m. */
export var MODEL_SCALE=1.25;
export var MODEL_LIFT=1.6;
/* terrain height the road plateau blends to — just under the
   raised, scaled deck underside (model underside ~-0.10 ->
   world -0.125+1.6 = 1.475), so the ground meets the road base
   and then falls away to beach/grass. */
export var PLATEAU_Y=1.43;
/* visible flat-deck top in world space: 0.10*1.25+1.6. */
export var ROAD_Y=1.73;

/* REVISION 10 — car shrunk to 0.75x (user: "a quarter size
   smaller"). SINGLE source of truth for car size: the vehicle
   mesh (js/entities/vehicle.js), the physics (vehiclePhysics.js
   via CAR_DIMENSIONS), the collision OBB half-extents and the
   chase camera / contact blob all read these — never scale the
   car group on top of geometry built from these dims (that would
   double-shrink to 0.5625x). Base (pre-shrink) dims were body
   1.85 x 4.6 m, wheels r 0.33; every CAR value = base x 0.75. */
export var CAR_SCALE=0.75;
var CAR_BASE={
  bodyW:1.85, bodyH:0.58, bodyL:4.6, bodyY:0.66,
  cabinW:1.65, cabinH:0.5, cabinL:2.2, cabinY:1.18, cabinZ:-0.2,
  wheelR:0.33, wheelW:0.24, trackHalf:0.86, axleZ:1.5
};
export var CAR={};
Object.keys(CAR_BASE).forEach(function(k){CAR[k]=CAR_BASE[k]*CAR_SCALE;});
CAR.overallW=(CAR.trackHalf+CAR.wheelW/2)*2;   /* 1.47 incl. wheels */
CAR.overallL=CAR.bodyL;                        /* 3.45 */
CAR.overallH=CAR.cabinY+CAR.cabinH/2;          /* 1.0725 */
CAR.wheelbase=CAR.axleZ*2;                     /* 2.25 */
CAR.track=CAR.trackHalf*2;                     /* 1.29 */
CAR.groundClearance=CAR.bodyY-CAR.bodyH/2;     /* 0.2775 */
CAR.halfW=CAR.overallW/2;                      /* 0.735 collision */
CAR.halfL=CAR.overallL/2;                      /* 1.725 collision */
CAR.circleR=Math.hypot(CAR.halfW,CAR.halfL);   /* 1.875 */
CAR.pitchSample=1.9*CAR_SCALE;                 /* 1.425 */
/* Parametric dims object consumed by vehiclePhysics.js. */
export var CAR_DIMENSIONS={width:CAR.overallW,length:CAR.overallL,
  height:CAR.overallH,wheelbase:CAR.wheelbase,track:CAR.track,
  wheelRadius:CAR.wheelR};
