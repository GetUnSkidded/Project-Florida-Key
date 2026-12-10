/* js/systems/suspensionDefaults.js — suspension tuning + car
   dimensions (split from suspension.js Rev 18; re-exported there). */
export var SUSPENSION_DEFAULTS={
  travelUp:0.22,        /* m wheel compression vs body plane (kerb);
                           Rev14: +2 cm so a softer body lagging a
                           step edge still keeps tyres planted;
                           Rev14 tune: +6 cm more — the worst tyre
                           gaps were non-planar transients (deck-edge
                           straddles, bridge-junction crease) whose
                           residual is bounded by travel, not spring
                           rate; 0.22/0.20 cut the long-drive worst
                           gap 11.4->5.4 cm and bridge climb 7.7->1.7 cm
                           at springK 130 with no bump-jolt cost */
  travelDown:0.20,      /* m wheel droop vs body plane (crest/valley) */
  contactBandUp:0.65,   /* contact this far above body = wall/step, ignore */
  contactBandDown:0.45, /* contact this far below body = no support */
  springK:130,          /* Rev14: was 260, then 110. Rev14 tune:
                           110->130 (wn=11.4 rad/s, 1.81 Hz) — the knee
                           of the measured trade-off: 30 deg @ 12 m/s
                           harness residual 2.55->1.46 cm for only
                           1.6->1.8 deg/s bump-strip pitch-rate RMS
                           and 29->33 m/s^2 kerb spike, while 150+
                           bought <1 cm more residual for steadily
                           rising jolt. Still soft enough to spread
                           step edges over ~0.3 s; ramp tracking comes
                           from the target-velocity feedforward below,
                           not stiffness, so crests don't lag */
  springDamp:21,        /* zeta~0.92 for springK (2*sqrt(130)=22.8) */
  maxHeightError:0.08,  /* m, SAFETY clamp while grounded (was 0.03:
                           the tight clamp snapped the body across
                           every pad/kerb edge in one substep) */
  maxAngleError:0.05,   /* rad ~2.9 deg, safety clamp (was 0.008) */
  targetVelTau:0.03,    /* s low-pass on estimated target velocity
                           (feedforward); step targets become a
                           smooth kick, ramp targets pass through */
  maxTargetVelY:9,      /* m/s clamp on feedforward (30 deg ramp
                           at 12 m/s needs 6.9) */
  maxTargetVelAngle:4,
  feedforwardGain:1,    /* fraction of target velocity fed forward */
  ffVelRefY:1.2,        /* m/s: feedforward fades in only above this
                           sustained target speed (ramps), so small
                           bump/seam motion gets NO feedforward kick
                           and the soft spring absorbs it */
  ffVelRefAngle:1.6,    /* rad/s, same gate for pitch/roll */  /* rad/s clamp (crest pitch rate ~2.8) */
  rideHeight:0          /* m added to plane height; 0 = origin on deck.
                           Car origin is the wheel contact plane, so
                           this must stay 0 unless vehicle.js changes. */
};
export var DEFAULT_DIMENSIONS={width:1.39,length:3.45,height:1.09,
  wheelbase:2.25,track:1.29,wheelRadius:0.2475};

