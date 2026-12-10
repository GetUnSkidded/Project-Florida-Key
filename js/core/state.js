/* js/core/state.js — shared mutable game state.
   keys         — keyboard/touch state, written by js/systems/input.js,
                  read by js/entities/vehicle.js.
   rendererInfo — mirrors window.__rendererInfo after renderer init.
   (curPreset / overlayOn / blueprintMesh left with the texture
   presets and blueprint overlay in Revision 8.)
   Depends on: nothing. */

export var state={
  keys:{},
  rendererInfo:null
};
