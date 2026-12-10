/* js/data/texturePresets.js — texture preset definitions A/B/C.
   Moved verbatim in Step 3: descriptions, asphalt/highway/sidewalk
   tints, sand/grass colours, and roughness values identical to the
   former inline PRESETS object. The descriptions name the ambientCG
   sets each preset approximates (Asphalt 031 / 025C / Damage 001,
   Concrete 046 / 034, Ground 060 / 061); the ambientCG links themselves
   live in the HUD markup in index.html. Split note: only the data
   moved in Step 3 — applyPreset (the logic that applies a preset to
   the materials) moved to js/systems/textures.js in Step 5 and
   imports PRESETS from here.
   Depends on: nothing. */

export var PRESETS={
  A:{desc:'A: Asphalt 031 + Concrete 046 + Ground 060 sand — clean modern look.',asphalt:0xaeb3b8,highway:0xa6abb1,side:0xb9bcba,sand:0xe8d9a8,grass:0x69a24e,rough:0.94},
  B:{desc:'B: Asphalt 025C + Asphalt Damage 001 + Concrete 034 + Ground 061 wet sand — worn, aged, more potholes visible.',asphalt:0xa39c92,highway:0x9d968c,side:0xa9a49a,sand:0xd9c491,grass:0x7d9a52,rough:1.0},
  C:{desc:'C: Bright stylized — vivid asphalt contrast, pale concrete, bright sand & saturated grass.',asphalt:0xc4c9cf,highway:0xbcbfc4,side:0xd8dad2,sand:0xf6e7b2,grass:0x4fbf5a,rough:0.82}
};
