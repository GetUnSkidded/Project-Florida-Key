/* js/systems/skyOrientation.js — fixed HDRI orientation.
   The Belfast Sunset HDRI is a photographed sunset, not a procedural
   sky: rotating it to chase the time-cycle azimuth makes the whole
   cloud deck visibly spin, especially during the 1.5 s T scrub and
   across the dusk->night azimuth discontinuity. The fix is to keep
   one orientation forever. Time of day is sold by background/env
   intensity, fog, exposure, key-light colour/direction and street
   lights — never by rotating the photograph.

   This module is the single owner of the rotation value. sky.js
   applies it when the HDRI resolves; timeCycle.js must not write
   scene.backgroundRotation/environmentRotation at all. */

export var FIXED_HDRI_ROTATION_Y = -2.688; /* -154 deg, from sky.js */
export var HDRI_SUNSET_AZIMUTH_DEG = 290;  /* WNW glow after rotation */

/* Intentionally ignores hour/azimuth/scrub state. Returning the
   same value for every input is the regression-proof contract. */
export function skyRotationYForState(_state){
  return FIXED_HDRI_ROTATION_Y;
}

export function applyFixedSkyOrientation(scene){
  if (!scene) return FIXED_HDRI_ROTATION_Y;
  if (scene.backgroundRotation)
    scene.backgroundRotation.set(0, FIXED_HDRI_ROTATION_Y, 0);
  if (scene.environmentRotation)
    scene.environmentRotation.set(0, FIXED_HDRI_ROTATION_Y, 0);
  return FIXED_HDRI_ROTATION_Y;
}
