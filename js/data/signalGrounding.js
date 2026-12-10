/* js/data/signalGrounding.js — GENERATED pole grounding
   (staging 75, relocations 92; regenerate with tools in those
   staging folders — do not hand-edit). One row per signal/
   stop pole (133), keyed 'T<id>:<approach>:<kind>':
     [dx, dz, baseY, surfaceTag, armScale?]
   dx/dz relocate the pole from its Rev22 corner formula onto a
   sidewalk/pad/deck footing. Staging 92 moved 12 poles that
   stood IN driving lanes at skewed junctions (lane-path
   distance < 3 m; worst T17:0 at 0.04 m) to corners/verges
   >= 4.5 m from every lane/connector centreline; armScale
   (local-X stretch, 7 masts, 1.20-1.45 capped) keeps the
   inner head over the entry lanes when pole moves outward.
   Rev34 (task 102 fallout): lanes widened 2.8 -> 4.35 m and
   centrelines moved up to 2.3 m closer to corner poles; the
   8 poles left < 2.0 m from a new centreline (worst T14:2
   STOP and T22:0 poleMount at 0.93 m — inside NPC wander
   reach now that 104 gives NPCs world collision) were
   relocated >= 3.3 m from every centreline on the same
   pad/deck footing (baseY/tag unchanged; 4 masts gained
   armScale 1.16-1.25, 11 total).
   baseY = exact surface height (raycast ground index /
   terrain) minus 0.05 m embed.
   surfaceTag: 0 pavement(sidewalk) 1 road/pad 2 concrete
   3 grass verge (gets a concrete footing plinth) 4 sand.
   Depends on: nothing. */
export var SIGNAL_GROUNDING = {
  'T1:0:stop': [0, 0, 1.67, 0], 'T2:2:stop': [0, 0, 1.67, 1],
  'T3:0:stop': [0, 0, 1.67, 0], 'T4:2:stop': [0, 0, 1.67, 0],
  'T5:2:stop': [0, 0, 1.67, 1], 'T6:1:stop': [0, 0, 1.67, 0],
  'T7:0:mastLong': [0, 0, 1.67, 0], 'T7:0:poleMount': [1, 1, 1.67, 0],
  'T7:1:mastLong': [2.94, 0.79, 1.67, 0], 'T7:1:poleMount': [0, 3, 1.67, 0],
  'T7:2:mastLong': [0, 0, 1.67, 0], 'T7:2:poleMount': [0, 0, 1.67, 0],
  'T7:3:mastLong': [0, 3, 1.67, 0, 1.33], 'T7:3:poleMount': [0, 0, 1.67, 0],
  'T8:2:stop': [0, 0, 1.67, 0], 'T9:1:stop': [0, 0, 1.67, 1],
  'T10:2:stop': [0, 0, 1.67, 1], 'T11:2:stop': [0, 0, 1.67, 1],
  'T12:2:stop': [0, 0, 1.67, 0], 'T13:0:mastLong': [0, 0, 1.67, 0],
  'T13:0:poleMount': [0, 0, 1.67, 0], 'T13:1:mastLong': [0, 0, 1.67, 0],
  'T13:1:poleMount': [0.5, -1, 1.67, 0], 'T13:2:mastLong': [-0.02, -2, 1.67, 0],
  'T13:2:poleMount': [-0.01, -1, 1.67, 0], 'T13:3:mastLong': [-0.91, -0.65, 1.67, 0],
  'T13:3:poleMount': [0, 0, 1.67, 0], 'T14:2:stop': [-1.5, 2, 1.54, 1],
  'T15:0:mastShort': [0, 0, 1.38, 3], 'T15:1:mastLong': [5, 0.5, 1.54, 1, 1.29],
  'T15:2:mastLong': [8.5, 3.5, 1.38, 3], 'T16:0:stop': [0, 0, 1.38, 3],
  'T17:0:mastLong': [7, 2.5, 1.54, 1, 1.45], 'T17:1:mastLong': [1, 2, 1.54, 1],
  'T17:2:mastShort': [0, 0, 1.38, 3], 'T18:0:mastShort': [0, 0, 1.38, 3],
  'T18:1:mastLong': [5.5, -2.5, 1.54, 1, 1.45], 'T18:2:mastLong': [0, 0, 1.67, 1],
  'T19:0:mastLong': [0, 0, 1.67, 1], 'T19:0:poleMount': [0, 0, 1.67, 1],
  'T19:1:mastLong': [0, 0, 1.67, 1], 'T19:1:poleMount': [0, 0, 1.67, 1],
  'T19:2:mastLong': [0, 0, 1.71, 1], 'T19:2:poleMount': [0, 0, 1.68, 1],
  'T19:3:mastLong': [0, 0, 1.67, 1], 'T19:3:poleMount': [0, 0, 1.67, 1],
  'T20:0:mastShort': [0, 0, 1.38, 3], 'T20:1:mastLong': [-7, 3, 1.54, 1],
  'T20:2:mastLong': [0, 0, 1.79, 1], 'T21:0:mastLong': [0, 0, 1.67, 1],
  'T21:0:poleMount': [0, 0, 1.67, 1], 'T21:1:mastLong': [0, 0, 1.67, 1],
  'T21:1:poleMount': [0, 0, 1.67, 1], 'T21:2:mastLong': [0, 0, 1.67, 1],
  'T21:2:poleMount': [-0.49, 0.1, 1.67, 1], 'T21:3:mastLong': [0, 0, 1.77, 1],
  'T21:3:poleMount': [0, 0, 1.75, 1], 'T22:0:mastLong': [1.78, 0.9, 7.12, 1],
  'T22:0:poleMount': [-0.5, 2.5, 6.53, 1], 'T22:1:mastLong': [0, 0, 7.09, 1],
  'T22:1:poleMount': [0, 0, 7.1, 1], 'T22:2:mastLong': [-0.25, 1.75, 7.37, 1, 1.19],
  'T22:2:poleMount': [-2.42, -0.64, 7.12, 1], 'T22:3:mastLong': [0, 0, 7.08, 1],
  'T22:3:poleMount': [0, 0, 7.09, 1], 'T23:2:stop': [0, 0, 1.86, 1],
  'T24:0:mastLong': [0, 0, 8.41, 1], 'T24:0:poleMount': [0, 0, 8.45, 1],
  'T24:1:mastLong': [0, 0, 8.52, 1], 'T24:1:poleMount': [0, 0, 8.47, 1],
  'T24:2:mastLong': [0, 0, 8.41, 1], 'T24:2:poleMount': [0, 0, 8.42, 1],
  'T24:3:mastLong': [0, 0, 8.38, 1], 'T24:3:poleMount': [0, 0, 8.36, 1],
  'T25:0:mastLong': [6.5, 0.5, 13.45, 1, 1.45], 'T25:0:poleMount': [0, 0, 13.87, 1],
  'T25:1:mastLong': [0, 0, 13.87, 1], 'T25:1:poleMount': [0, 0, 13.87, 1],
  'T25:2:mastLong': [0.68, -2.92, 13.87, 1], 'T25:2:poleMount': [6, 1, 13.87, 1],
  'T25:3:mastLong': [0, 0, 13.87, 1], 'T25:3:poleMount': [0, 0, 13.87, 1],
  'T26:0:mastLong': [0.71, -0.7, 1.67, 1], 'T26:1:mastShort': [2.5, 1.5, 1.67, 1],
  'T26:2:mastLong': [0, 4.5, 1.54, 1, 1.2], 'T27:1:stop': [0, 0, 1.67, 1],
  'T28:1:stop': [0, 0, 1.76, 1], 'T29:2:stop': [0, 0, 1.67, 1],
  'T30:0:mastLong': [2, 0, 1.67, 1, 1.22], 'T30:0:poleMount': [0, 0, 1.67, 1],
  'T30:1:mastLong': [0, -2.25, 1.55, 1, 1.25], 'T30:1:poleMount': [0, 0, 1.38, 3],
  'T30:2:mastLong': [0.5, 0.03, 1.67, 1], 'T30:2:poleMount': [0, 0, 1.67, 1],
  'T30:3:mastLong': [-0.96, -0.57, 1.67, 1], 'T30:3:poleMount': [0, -2.25, 1.54, 1],
  'T31:0:mastLong': [1.5, 0, 2.64, 1, 1.16], 'T31:0:poleMount': [0.19, 1.49, 1.67, 1],
  'T31:1:mastLong': [0, 0, 1.67, 1], 'T31:1:poleMount': [0, 0, 1.67, 1],
  'T31:2:mastLong': [0, 0, 1.67, 1], 'T31:2:poleMount': [0, 0, 1.67, 1],
  'T31:3:mastLong': [0, 0, 1.67, 1], 'T31:3:poleMount': [0, 0, 1.67, 1],
  'T32:0:stop': [-0.57, -0.96, 1.67, 1], 'T33:0:mastLong': [0, 0, 1.67, 1],
  'T33:0:poleMount': [0, 0, 1.38, 3], 'T33:1:mastLong': [-0.03, 0.5, 1.67, 1],
  'T33:1:poleMount': [0, 0, 1.67, 1], 'T33:2:mastLong': [0, 0, 1.67, 1],
  'T33:2:poleMount': [0, 0, 1.67, 1], 'T33:3:mastLong': [0, 0, 1.67, 1],
  'T33:3:poleMount': [0, 0.5, 1.67, 1], 'T34:0:mastLong': [2, 0, 1.55, 1, 1.22],
  'T34:0:poleMount': [0, 0, 1.38, 3], 'T34:1:mastLong': [0, 0, 1.67, 1],
  'T34:1:poleMount': [0, 0, 1.67, 1], 'T34:2:mastLong': [0, 0, 1.67, 1],
  'T34:2:poleMount': [0, 0, 1.67, 1], 'T34:3:mastLong': [0, 0, 1.67, 1],
  'T34:3:poleMount': [0, 0, 1.67, 1], 'T35:2:stop': [0, 0, 1.67, 1],
  'T36:0:mastLong': [0, 0, 1.67, 1], 'T36:0:poleMount': [0, 0, 1.38, 3],
  'T36:1:mastLong': [0, 0, 1.67, 1], 'T36:1:poleMount': [0, 0, 1.67, 1],
  'T36:2:mastLong': [0, 0, 1.67, 1], 'T36:2:poleMount': [0, 0, 1.67, 1],
  'T36:3:mastLong': [0, 0, 1.67, 1], 'T36:3:poleMount': [0.01, 0.5, 1.67, 1],
  'T37:2:stop': [0, 0, 1.67, 1], 'T38:1:stop': [0, 0, 1.67, 1],
  'T39:1:stop': [0, 0, 1.67, 1]
};
