// data/roadNetwork.js — REVISION 7 (2026-12-08): the road network is now the
// USER'S OWN trace, submission #4 from the Florida Key Trace Tool
// (2026-12-08T17:40:30Z), fetched via that artifact's getlatestsubmission
// action: HIGHWAY = the user's 36 highway nodes, USER_ROADS = their 17 local
// strokes in submission order (Road 1..17). Converted with the same uniform
// transform as the coastline and the registered blueprint plane:
// world x = (px - 980) * 0.9030, world z = (py - 555.5) * 0.9030, rounded to
// whole metres. This supersedes all automated re-tracking (Revisions 4-6).
// Faithfulness rules applied (and nothing else): exact duplicate
// consecutive points removed (there were none), zero-length segments
// collapsed, and these endpoint snaps of <=12 blueprint px onto a nearby
// centreline to close junctions the user clearly intended to connect —
// Road 4 end -> Road 14's end node (5.1 px), Road 5 start -> onto Road 14
// (1.0 px), Road 8 end -> Road 11 node (7.2 px), Road 9 start -> onto
// Road 7 (6.3 px), Road 12 start -> onto Road 11 (7.0 px), Road 16 start ->
// onto Road 15 (7.1 px). Road 14's own endpoints were the snap targets of
// Roads 4/5 and were left exactly as drawn. Backtracking / doubling inside
// strokes (Roads 7, 10, 11, 12, 15) is rendered faithfully as drawn.
// Widths (config.js): highway 22 m (its painted band), every local stroke
// 16 m — no stroke was reclassified as a 13 m connector, per the build
// rules for this revision. INTERSECTIONS / HIGHWAY_JUNCTIONS are dormant
// in the trace pass (intersection discs/crosswalks off since Rev 6) and
// are empty now — the old Rev 6 junction points described roads that no
// longer exist; recompute them from these centrelines when discs return.
export var HIGHWAY=[[-885, -213], [-866, -190], [-835, -166], [-779, -126], [-746, -108], [-726, -99], [-685, -87], [-648, -70], [-548, -51], [-502, -31], [-443, 7], [-396, 27], [-336, 46], [-174, 45], [-122, 33], [-77, 15], [-51, 10], [20, 6], [89, 6], [161, 27], [190, 41], [206, 53], [244, 73], [262, 80], [322, 91], [363, 91], [394, 78], [410, 75], [519, 23], [551, -6], [598, -72], [614, -109], [643, -152], [684, -233], [695, -260], [713, -291]];
export var USER_ROADS=[[[-663, -34], [-697, -33], [-720, -42], [-740, -66], [-744, -86], [-737, -96], [-720, -107], [-714, -114], [-703, -120], [-660, -122], [-643, -113]], [[-644, -33], [-625, -36], [-581, -28], [-534, -11], [-506, 19], [-495, 27], [-494, 35], [-496, 43], [-483, 34], [-478, 24], [-469, 15]], [[-511, -56], [-506, -58], [-495, -69], [-494, -81]], [[-317, -22], [-332, 20]], [[-348, 55], [-352, 81], [-346, 100]], [[-207, 29], [-207, 14], [-201, -3], [-188, -24], [-184, -42]], [[-184, -7], [-170, -13], [-122, -23], [-63, -25], [-25, -30], [-23, -34], [-27, -59], [-24, -11]], [[153, -70], [152, -61], [145, -52], [122, -41], [108, -25], [99, -10]], [[-24, -38], [44, -37], [76, -44], [97, -43], [145, -21], [199, -11], [261, 18], [279, 23], [320, 24], [326, 14], [344, -1], [350, -9], [361, -14], [378, -14]], [[379, -58], [370, -54], [355, -41], [330, -30], [261, -30], [250, -33], [242, -41], [244, -71], [243, -49], [231, 13], [201, 47], [186, 72], [181, 106], [181, 121], [185, 126]], [[162, 92], [135, 86], [109, 67], [93, 63], [81, 53], [79, 39], [81, 21], [99, -10], [97, 10], [84, 50], [84, 71], [92, 80], [94, 96]], [[84, 59], [56, 51], [27, 46], [-19, 45], [-23, 38], [-24, 4], [-13, 47], [7, 86]], [[-30, 49], [-46, 62], [-87, 72], [-98, 70], [-111, 53], [-104, 81], [-109, 103]], [[-349, 56], [-337, 39], [-332, 20]], [[482, -4], [524, 49], [538, 61], [542, 70], [493, 72], [467, 76], [456, 75], [455, 71], [464, 75], [605, 72], [609, 69], [609, 63], [604, 41], [604, 26], [625, -4], [635, -45], [655, -63], [668, -67], [679, -65]], [[545, 73], [548, 126]], [[501, -61], [532, -58], [538, -61], [546, -91], [549, -113], [562, -155]]];
export var INTERSECTIONS=[];
export var HIGHWAY_JUNCTIONS=[];
