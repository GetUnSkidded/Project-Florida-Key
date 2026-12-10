/* js/systems/trafficCollide.js — OBB SAT collision for NPC
   traffic (Rev 33, task 99), split from trafficSim (300-line
   rule). Pushes agent `a` out of the other box and applies a
   restitution impulse along the contact normal; returns the
   contact so the caller can move the other party (NPC or
   player) by its share. Pure logic. */
var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };

/* OBB SAT push-out + impulse. Returns contact or null. */
export function collideAgent(a, bx, bz, bHeading, bHalfW, bHalfL, bvx, bvz, bMass) {
  var axes = [];
  [a.heading, bHeading].forEach(function (h) {
    axes.push([Math.cos(h), -Math.sin(h)]);   /* right */
    axes.push([Math.sin(h), Math.cos(h)]);    /* forward */
  });
  var dx = a.x - bx, dz = a.z - bz, minOv = 1e9, mn = null;
  for (var i = 0; i < 4; i++) {
    var ax = axes[i][0], az = axes[i][1];
    var ra = Math.abs(ax * Math.cos(a.heading) - az * Math.sin(a.heading)) * a.halfW +
             Math.abs(ax * Math.sin(a.heading) + az * Math.cos(a.heading)) * a.halfL;
    var rb = Math.abs(ax * Math.cos(bHeading) - az * Math.sin(bHeading)) * bHalfW +
             Math.abs(ax * Math.sin(bHeading) + az * Math.cos(bHeading)) * bHalfL;
    var dc = dx * ax + dz * az, ov = ra + rb - Math.abs(dc);
    if (ov <= 0) return null;
    if (ov < minOv) { minOv = ov; mn = [ax * (dc < 0 ? -1 : 1),
                                      az * (dc < 0 ? -1 : 1)]; }
  }
  var share = bMass / (a.mass + bMass);   /* my share of push */
  a.x += mn[0] * minOv * share; a.z += mn[1] * minOv * share;
  var avx = Math.sin(a.heading) * a.v + a.vx;
  var avz = Math.cos(a.heading) * a.v + a.vz;
  var rel = (avx - bvx) * mn[0] + (avz - bvz) * mn[1];
  var impact = 0;
  if (rel < 0) {
    impact = -rel;
    var j = -(1.25) * rel / (1 / a.mass + 1 / bMass);
    a.vx += j / a.mass * mn[0]; a.vz += j / a.mass * mn[1];
    a.yawRate += clamp((mn[0] * Math.cos(a.heading) -
      mn[1] * Math.sin(a.heading)) * impact * 0.10, -0.8, 0.8);
    a.v *= 0.72;
  }
  return { nx: mn[0], nz: mn[1], depth: minOv, share: share,
    j: rel < 0 ? -(1.25) * rel / (1 / a.mass + 1 / bMass) : 0,
    impact: impact };
}
