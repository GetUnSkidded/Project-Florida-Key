/* js/systems/staticFriction.js — slope gravity + static-friction
   standstill hold (Rev 21). Before this, slope gravity was applied
   unconditionally and lateral grip was only exponential decay, so a
   car parked sideways on a ramp reached a steady downhill slide
   (20 deg asphalt: 7.5 m in 10 s) and a car facing up/down rolled
   away entirely. A real parked car (in gear / parking brake, tyres
   in static friction) holds on moderate inclines, sideways too.

   Model: when the driver shows parked intent — grounded, no
   throttle, and not brake-alone (brake alone is the reverse pedal,
   GTA-style; brake+handbrake or handbrake alone is a hold) — tyre
   static friction opposes the slope acceleration up to a cap set by
   mu_s = cfg.staticMu * surface grip. Slope accel at angle theta is
   g*sin(theta)*cos(theta) in this physics (gravity 22, arcade), and
   the cap is that same expression at tan(theta) = mu_s, so the hold
   angle is atan(mu_s): asphalt (grip 1.0) ~28.8 deg, grass (0.74)
   ~22.1 deg, sand (0.55) ~16.8 deg, water (0.35) ~10.9 deg.

   - Below the cap at near-standstill: net slope accel is zero and
     residual velocity is braked to a stop (capture) — full hold,
     state.staticHold = true.
   - Beyond the cap: only the excess acceleration acts, so break-
     loose starts gently; the cap then fades out with speed
     (capture -> fadeSpeed) so a car that does break loose, or is
     already rolling, transitions smoothly to full slope gravity
     with no accel discontinuity. Coasting downhill at speed and
     throttle hill-starts are therefore untouched.
   - Throttle input removes the cap instantly (hill start / drive
     off). Steering alone at standstill does not break the hold —
     a parked car does not slide because the wheel was wiggled;
     steer+throttle drives off normally. */

export function applySlopeGravity(state,cfg,input,wg,h,gradX,gradZ){
  var den=1+gradX*gradX+gradZ*gradZ;
  var ax=-cfg.gravity*gradX/den, az=-cfg.gravity*gradZ/den;
  var aMag=Math.sqrt(ax*ax+az*az);
  var parkedIntent=input.throttle<=0.05&&
    !(input.brake>0.05&&!input.handbrake);
  var speed=Math.sqrt(state.vx*state.vx+state.vz*state.vz);
  var mu=cfg.staticMu*(wg&&wg.grip!=null?wg.grip:1);
  var aLim=cfg.gravity*mu/(1+mu*mu);
  state.staticHold=parkedIntent&&speed<=cfg.staticCaptureSpeed&&aMag<=aLim;
  if(parkedIntent&&aMag>0){
    /* Cap fades with speed so rolling/coasting keeps full slope
       gravity; smoothstep avoids an accel step at either end. */
    var t=(speed-cfg.staticCaptureSpeed)/
      Math.max(0.01,cfg.staticFadeSpeed-cfg.staticCaptureSpeed);
    t=t<0?0:(t>1?1:t);
    var cap=aLim*(1-t*t*(3-2*t));
    var net=Math.max(0,aMag-cap)/aMag; /* excess only, smooth break-loose */
    ax*=net;az*=net;
  }
  state.vx+=ax*h;state.vz+=az*h;
  if(state.staticHold&&speed>0){
    /* Capture: brake the residual creep to a true stop. */
    var keep=Math.max(0,speed-cfg.staticHoldDecel*h)/speed;
    state.vx*=keep;state.vz*=keep;
  }
  return state.staticHold;
}
