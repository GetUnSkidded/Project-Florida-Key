/* js/core/events.js — minimal event bus (new infrastructure, Step 2).
   Systems signal through this instead of importing each other.
   First real use (Step 5): applyPreset in js/systems/textures.js
   emits 'preset:changed' (payload: preset key 'A'|'B'|'C'); the
   terrain recolour + pothole-visibility handler subscribes — see
   ARCHITECTURE.md for the event contract. Tiny and dependency-free.
   Depends on: nothing. */

var handlers={};
export var bus={
  on:function(name,fn){(handlers[name]=handlers[name]||[]).push(fn);},
  off:function(name,fn){var l=handlers[name];if(!l)return;var i=l.indexOf(fn);if(i>=0)l.splice(i,1);},
  emit:function(name,payload){var l=handlers[name];if(!l)return;for(var i=0;i<l.length;i++)l[i](payload);}
};
export function on(name,fn){bus.on(name,fn);}
export function off(name,fn){bus.off(name,fn);}
export function emit(name,payload){bus.emit(name,payload);}
