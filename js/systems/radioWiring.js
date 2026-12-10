/* js/systems/radioWiring.js — car radio + tuning static wired to
   the HUD strip (the single radio UI layer), split from main.js
   Rev 18. Mute ownership stays in main.js (toggleSound).

   Tuning sequence (Rev 21): station change starts looping static with
   the station held silent; carRadio's 'playing' state ends it once the
   dramatic minimum (half the static, user tunes only) has elapsed,
   crossfading into the station. Radio Off / needs-gesture / N-mute
   cancel immediately. Carousel timing unchanged. */
import { createCarRadio, RADIO_STATION_VOLUME } from './carRadio.js';
import { createRadioStatic, createTuningSequence } from './radioStatic.js';
import { fallbackIcon } from '../ui/radioHud.js';
export function createRadioWiring(hud,opts){
var onTuningActive=(opts&&opts.onTuningActive)||function(){}; /* Rev26 engine sidechain */
var onRadioActive=(opts&&opts.onRadioActive)||function(){}; /* Rev30 engine radio duck */
/* ---------- radio (feeds the HUD strip — the only radio UI layer) ---------- */
var radioStripTimer=null;
var tuning=null; /* assigned below; mute callback closes over it */
var radioStatic=createRadioStatic({
  onMutedChange:function(muted){
    if(!tuning)return;
    if(muted)tuning.cancel(); /* kill static + release hold cleanly */
    else if(tuning.tuning)radioStatic.start(); /* tuned while muted: resume loop */
  }
}); /* looping tuning static, assets/audio/radio-static.mp3 */
var radio=createCarRadio({
  volume:RADIO_STATION_VOLUME, /* Rev27: 0.9 foreground station */
  onStationChange:function(station,index,state,meta){
    onRadioActive(index>=0); /* Rev30: station selected = radio on */
    /* Tuning sequence: user tunes (wheel/R) get the dramatic minimum
       hold; auto-skip retunes loop static until connected with no
       minimum. Off slot (index -1) stops static immediately. */
    if(index<0)tuning.cancel();
    else tuning.tune(index,{dramatic:!meta||meta.origin!=='auto'});
    /* Strip mirrors carRadio exactly, incl. the blank/off slot (index -1,
       passed as a final {off:true} entry so it rotates through the logos).
       Every transition announces here — wheel, R, auto-skip, all-dead. */
    var slots=radio.getStations().map(function(s){return {name:s.name,iconUrl:s.favicon||fallbackIcon(s),fallbackUrl:fallbackIcon(s),genre:s.genre||'',bitrate:s.bitrate||''};});
    slots.push({name:'Radio Off',off:true});
    hud.setRadioStrip(slots,index<0?slots.length-1:index,true);
    clearTimeout(radioStripTimer);
    radioStripTimer=setTimeout(function(){hud.setRadioStrip([],0,false);},3200);
  },
  onStateChange:function(info){
    /* 'playing' = stream actually connected (media event / play()
       resolution, generation-guarded in carRadio): end the tuning
       sequence for that station once its minimum has elapsed. */
    if(info.state==='playing')tuning.connected(info.index);
    if(info.state==='off'||info.state==='needs-gesture')tuning.cancel();
    if(info.state==='error'&&info.detail)hud.toast(info.detail,{icon:'warn'});
    if(info.state==='needs-gesture')hud.toast('Press R to start the radio',{icon:'music'});
    /* 'off' needs no toast/hide: the strip itself shows the off slot. */
  }
});
tuning=createTuningSequence({radioStatic:radioStatic,radio:radio,onActiveChange:onTuningActive});
/* Rev24: mouse wheel is NOT an autoplay activation gesture — a tune
   started by wheel before any click/key can have its play() rejected
   while the sequence still runs. Retry the static on the next real
   gesture if a tune is in progress and the element isn't playing. */
function retryTuneOnGesture(){
  radioStatic.unlock(); /* Rev27: WebAudio tune path, decode on first gesture */
  if(tuning.tuning&&!radioStatic.playing&&!radioStatic.muted)radioStatic.start();
}
window.addEventListener('keydown',retryTuneOnGesture);
window.addEventListener('pointerdown',retryTuneOnGesture);
window.addEventListener('touchstart',retryTuneOnGesture);
window.__radioStatic=radioStatic; /* diagnostics: .debug counters */
radio.attachWheel(window);
radio.attachKeys(window); /* R toggle */
radio.refreshStations(); /* fire-and-forget; baked lineup works regardless */
window.__radio=radio;

return {radio:radio,radioStatic:radioStatic,tuning:tuning};
}
