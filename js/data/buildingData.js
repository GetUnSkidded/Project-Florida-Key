/* js/data/buildingData.js — real building meshes (Rev 33
   staging 98): the user's Buildings.zip packs converted to one
   GLB (assets/buildings/buildings-N.bin chunks, map-style
   reassembly). Every mesh is normalised in the GLB: pivot at
   footprint centre, ground at y=0, FRONT facing +Z (the
   blockout angle convention: forward = (sin, cos)), native
   dims below are [width, depth, height, tris] in source units
   (packs disagree on scale; placement fit normalises to the
   plot in real metres, car 1.39 x 3.45 m).
   Sources: Islide 15-building (house01-10, bld01-05), Islide
   modular-24 expo buildings (modularA/B), Islide 3-warehouse,
   kanistra motel/industrial/gas, Desertsage retro motel,
   l4z0rr0b0tz mobile home, PetrDostal wood house, JosBaltazar
   water tower, Portuguese chapel, fire-station-no-1, police
   station, diner. Ground planes/interiors/props stripped;
   missing textures reapplied from the packs. Data only. */

export var BUILDING_PARTS = 4; /* filled by converter, see INTEGRATION */
export var BUILDING_BYTES = 17565886;
export var BUILDING_URL = 'assets/buildings/buildings-';

export var MESH_DIMS = {
  bld01:[14.707,20.707,16.5,6980], bld02:[18.707,20.707,20.5,9944],
  bld03:[39.414,21.415,16.5,12520], bld04:[35.958,20.914,15.25,8023],
  bld05:[31.958,20.914,19.25,9325], chapel:[4.401,7.783,6.323,3104],
  diner:[27.541,28.491,6.726,1000], firestation:[31.266,23.61,10.568,3784],
  gas:[0.205,0.117,0.041,1240], house01:[36.5,18.274,13.971,5152],
  house02:[27.415,17.274,13.971,4976], house03:[20.5,12.603,11.971,2354],
  house04:[26.541,14.552,13.971,3813], house05:[16.5,10.588,9.971,2118],
  house06:[21.582,16.552,10.971,3021], house07:[20.642,14.484,9.971,3044],
  house08:[10.572,14.5,9.148,3329], house09:[12.534,16.5,8.313,3024],
  house10:[17.036,14.552,13.148,6375], indFire:[35.073,21.809,5.73,4774],
  indOldWh:[14.948,11.389,4.919,6365], indSecurity:[6.851,7.461,3.152,1033],
  indSmallWh:[17.436,12.6,4.368,1933], indTempOffice:[17.827,13.995,4.372,3329],
  indWarehouse:[18.901,22.208,5.732,2973], mobile:[1.744,0.842,0.47,3578],
  modularA:[17.1,17.211,19.006,24288], modularB:[17.1,17.211,15.3,26456],
  motelK:[0.625,0.344,0.086,6351], motelRetro:[0.473,0.368,0.069,13620],
  police:[32.8,17.945,10.5,9242], warehouse1:[20.38,12.385,5.205,454],
  warehouse2:[16.38,12.385,5.205,454], warehouse3:[12.38,12.385,5.205,394],
  watertower:[10.113,11.125,20.428,11449], woodhouse:[2.0,1.136,0.642,8526]
};

/* blockout type -> candidate meshes (first = preferred family;
   assignment picks among those that fit the plot aspect).
   No true hotel/condo/beach-bar mesh exists in the packs:
   tall Islide/modular slabs stand in for hotel/condo, small
   pitched houses for beach bars (see INTEGRATION gaps). */
export var TYPE_MESHES = {
  'house':['house01','house02','house03','house04','house05','house06',
           'house07','house08','house09','house10','woodhouse'],
  'cottage':['house05','house08','house09','house03','woodhouse'],
  'duplex':['house01','house02','house04','house06','house10','bld04'],
  'corner-store':['bld01','modularB','house10','bld04'],
  'shopfront':['bld01','bld02','modularB','modularA'],
  'cafe-bar':['bld01','modularB','bld04','house10'],
  'retail':['bld01','bld03','modularB','indTempOffice'],
  'office':['bld02','modularA','indTempOffice','bld01'],
  'apartments':['bld02','modularA','modularB','bld01'],
  'apartment-court':['bld03','bld04','bld05','modularB'],
  'market':['bld03','indWarehouse','warehouse1','bld04'],
  'hotel':['bld02','modularA','bld03','bld05'],
  'condo':['bld01','bld02','modularA','modularB'],
  'beach-bar':['house05','house09','woodhouse','house03','house07'],
  'motel':['motelK','motelRetro'],
  'diner':['diner'],
  'gas-station':['gas'],
  'trailer':['mobile'],
  'marina-shed':['warehouse2','warehouse3','indSmallWh','indOldWh'],
  'boat-storage':['warehouse1','indWarehouse','indOldWh'],
  'fish-market':['warehouse3','indTempOffice','bld04','indSmallWh'],
  'marina-office':['house04','indTempOffice','house07'],
  'warehouse':['warehouse1','indWarehouse','indOldWh','warehouse2'],
  'workshop':['warehouse2','indSmallWh','indOldWh','warehouse3'],
  'utility':['indSecurity','warehouse3','indTempOffice'],
  'storage':['warehouse1','indWarehouse','warehouse2'],
  'school':['bld03','bld04','bld05','indFire'],
  'clinic':['bld01','indTempOffice','modularB'],
  'civic':['bld03','bld04','bld05','chapel','police','indFire'],
  'town-hall':['bld03'],
  'fire-station':['firestation'],
  'water-tower':['watertower']
};

/* Per-instance tint palettes (multiplied over texture).
   Muted Florida pastels, near-white so roofs/atlas colours
   survive. Meshes not listed are fixed-colour (signage /
   baked livery: police, fire, gas, diner, motels, chapel,
   water tower) and get no tint. */
export var TINTS = {
  house:[[1,1,1],[1,0.94,0.85],[0.92,0.97,1],[1,0.9,0.9],[0.9,1,0.92],
         [1,0.97,0.88],[0.94,0.92,1],[1,0.92,0.8]],
  building:[[1,1,1],[0.97,0.94,0.9],[0.92,0.95,1],[1,0.93,0.88],[0.94,1,0.95]],
  industrial:[[1,1,1],[0.94,0.95,0.97],[1,0.96,0.9],[0.92,0.94,0.92]],
  trailer:[[1,1,1],[1,0.95,0.88],[0.9,0.96,1],[1,0.92,0.92],[0.92,1,0.94]]
};
export var TINT_FAMILY = {
  house01:'house',house02:'house',house03:'house',house04:'house',
  house05:'house',house06:'house',house07:'house',house08:'house',
  house09:'house',house10:'house',woodhouse:'house',
  bld01:'building',bld02:'building',bld03:'building',bld04:'building',
  bld05:'building',modularA:'building',modularB:'building',
  warehouse1:'industrial',warehouse2:'industrial',warehouse3:'industrial',
  indFire:'industrial',indSecurity:'industrial',indSmallWh:'industrial',
  indTempOffice:'industrial',indOldWh:'industrial',indWarehouse:'industrial',
  mobile:'trailer'
};
/* mirror (negative X) allowed: no readable signage baked in */
export var MIRROR_OK = { house01:1,house02:1,house03:1,house04:1,house05:1,
  house06:1,house07:1,house08:1,house09:1,house10:1,woodhouse:1,
  bld01:1,bld02:1,bld03:1,bld04:1,bld05:1,modularA:1,modularB:1,
  warehouse1:1,warehouse2:1,warehouse3:1,indSmallWh:1,indOldWh:1,
  indWarehouse:1,indTempOffice:1,mobile:1 };
