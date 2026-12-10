/* js/data/trafficData.js — traffic-control placement registry
   (Revision 22, generated from the imported model's geometry;
   generator + method documented in TRAFFIC.md).
   One row per controlled intersection:
     [x, z, deckY, control, cycleSec, offsetSec, greenASec,
      approaches]
   control: 1 = signalized, 0 = stop-controlled.
   approach: [bearingDeg, phaseGroup, stopSign]
     bearingDeg: direction FROM the centre TOWARD the approach
       (0 = +z/south, 90 = +x/east; travel into the junction is
       bearing+180). Derived from road occupancy around each
       LaneMarking intersection pad, hand-checked top-down.
     phaseGroup: 0 = through-road pair, 1 = cross/stem. The two
       groups are NEVER green together (trafficSignals.js).
     stopSign: 1 = this approach has a stop sign + stop bar
       (stop-controlled junctions: stem approach only, through
       road flows — two-way stop).
   cycle/offset/greenA differ per junction (deterministic hash
   of position): signals are deliberately NOT synchronized.
   Intersection id = 'T' + (row index + 1), e.g. 'T7'.
   Depends on: nothing. */

export var TRAFFIC_INTERSECTIONS = [
  [327.0,-710.8,1.59,0,73,42,39.7,[[357.4,1,1],[92.8,0,0],[267.3,0,0]]],
  [-7.5,-621.6,1.59,0,65,44,30.8,[[0.5,0,0],[163.3,0,0],[260.9,1,1]]],
  [243.2,-620.4,1.59,0,75,33,37.1,[[355.7,1,1],[89.7,0,0],[263.6,0,0]]],
  [320.5,-618.5,1.59,0,78,6,39.4,[[9.0,0,0],[175.0,0,0],[268.4,1,1]]],
  [-248.7,-591.9,1.59,0,90,70,42.4,[[12.8,0,0],[179.7,0,0],[272.9,1,1]]],
  [54.4,-523.1,1.59,0,79,59,46.2,[[353.7,0,0],[78.6,1,1],[169.8,0,0]]],
  [233.1,-521.6,1.59,1,82,0,45.4,[[359.8,0,0],[84.4,1,0],[172.7,0,0],[279.5,1,0]]],
  [331.2,-516.5,1.59,0,72,29,40.9,[[2.0,0,0],[174.6,0,0],[269.0,1,1]]],
  [-218.8,-447.1,1.59,0,74,12,39.0,[[8.3,0,0],[93.1,1,1],[189.5,0,0]]],
  [-44.3,-422.8,1.59,0,64,27,28.1,[[9.9,0,0],[165.4,0,0],[263.7,1,1]]],
  [-217.3,-401.4,1.59,0,68,26,37.7,[[11.7,0,0],[182.2,0,0],[275.0,1,1]]],
  [324.4,-344.0,1.59,0,65,1,31.9,[[2.8,0,0],[175.6,0,0],[270.1,1,1]]],
  [220.7,-343.0,1.59,1,75,39,36.4,[[2.7,0,0],[90.1,1,0],[180.5,0,0],[261.2,1,0]]],
  [-320.5,-324.7,1.59,0,64,29,32.4,[[357.3,0,0],[149.6,0,0],[248.8,1,1]]],
  [-195.5,-283.5,1.59,1,63,55,35.0,[[4.0,1,0],[53.0,0,0],[212.2,0,0]]],
  [94.8,-226.0,1.59,0,63,8,28.1,[[12.2,1,1],[91.1,0,0],[266.4,0,0]]],
  [301.4,-184.2,1.59,1,71,41,37.8,[[15.5,0,0],[166.5,0,0],[289.4,1,0]]],
  [-34.9,-141.6,1.59,1,89,42,41.9,[[356.5,1,0],[69.5,0,0],[224.8,0,0]]],
  [158.4,-134.9,1.59,1,83,37,39.4,[[19.9,0,0],[110.0,1,0],[200.9,0,0],[288.0,1,0]]],
  [52.4,-100.3,1.59,1,75,74,34.5,[[6.8,1,0],[106.4,0,0],[243.2,0,0]]],
  [-143.3,68.6,1.59,1,85,43,42.0,[[12.8,1,0],[100.5,0,0],[191.6,1,0],[280.2,0,0]]],
  [-61.5,70.5,7.04,1,79,46,44.9,[[63.1,1,0],[159.0,0,0],[255.2,1,0],[338.5,0,0]]],
  [328.3,79.7,1.59,0,86,57,39.5,[[12.7,0,0],[182.5,0,0],[275.9,1,1]]],
  [175.5,104.7,8.38,1,84,25,47.4,[[13.3,1,0],[100.8,0,0],[191.5,1,0],[281.2,0,0]]],
  [44.7,109.6,13.8,1,75,33,41.0,[[13.3,1,0],[84.1,0,0],[166.9,1,0],[259.1,0,0]]],
  [-252.9,126.5,1.59,1,68,44,36.0,[[134.7,0,0],[209.7,1,0],[336.9,0,0]]],
  [-105.3,285.9,1.59,0,62,6,34.3,[[4.4,0,0],[88.8,1,1],[190.8,0,0]]],
  [-44.5,287.3,1.59,0,89,42,42.7,[[82.3,0,0],[177.6,1,1],[268.3,0,0]]],
  [347.5,288.2,1.59,0,63,12,28.6,[[8.2,0,0],[181.9,0,0],[270.9,1,1]]],
  [193.7,292.2,1.59,1,63,0,30.7,[[5.9,1,0],[95.8,0,0],[176.1,1,0],[266.2,0,0]]],
  [41.1,293.6,1.59,1,77,38,37.5,[[7.4,1,0],[89.3,0,0],[269.5,0,0],[182.0,1,0]]],
  [-68.8,413.7,1.59,0,73,43,41.6,[[4.1,1,1],[88.2,0,0],[262.2,0,0]]],
  [47.1,418.5,1.59,1,62,51,31.7,[[7.2,1,0],[86.0,0,0],[181.1,1,0],[269.5,0,0]]],
  [182.3,422.0,1.59,1,71,33,31.7,[[5.4,1,0],[88.9,0,0],[174.7,1,0],[270.7,0,0]]],
  [340.1,426.2,1.59,0,76,24,40.3,[[1.3,0,0],[174.4,0,0],[263.3,1,1]]],
  [178.5,549.1,1.59,1,63,56,32.9,[[5.6,1,0],[87.1,0,0],[177.9,1,0],[270.6,0,0]]],
  [319.4,554.2,1.59,0,65,27,28.6,[[8.3,0,0],[168.2,0,0],[264.1,1,1]]],
  [-99.4,658.5,1.59,0,87,17,48.5,[[85.3,0,0],[174.0,1,1],[265.2,0,0]]],
  [171.6,677.0,1.59,0,70,13,38.4,[[74.1,0,0],[176.1,1,1],[266.4,0,0]]],
];

/* Shared placement geometry (world metres). Roads are ~19 m of
   asphalt + side strips; painted edge lines at +-8.7 m, double-
   yellow divider at +-0.24 m. Lane model = 2 lanes/direction
   CENTRED in each direction's carriageway (task 102): 4.35 m
   lanes (offsets 2.175 / 6.525 m) fill 0..8.7 m exactly, so the
   widest NPC (1.745 m pickup/SUV) has balanced 1.30 m body
   clearance to the centreline and to the edge line. The Rev 28
   2.8 m lanes (1.4 / 4.2) hugged the divider: only 0.20 m from
   a wide NPC's body to the yellow paint, less than normal
   pure-pursuit wander (~0.4 m), so cars rode the divider with
   a 3.6 m empty band outside them. Single source: markings,
   registry laneCentres and trafficPaths node lines all derive
   from laneWidth. See TRAFFIC.md. */
export var TRAFFIC_GEOMETRY = {
  laneWidth: 4.35, lanesPerDirection: 2,
  roadHalfWidth: 9.5,          /* asphalt edge from centreline */
  stopLineDist: 17.5,          /* centre -> stop bar (before xwalk) */
  poleFarDist: 16.5,           /* centre -> far-side signal pole */
  poleSideDist: 11.5,          /* centreline -> pole (sidewalk corner) */
  stopSignDist: 17.5, stopSignSide: 10.8,
  kitScale: 0.85               /* kit assembly scale vs car/road */
};
