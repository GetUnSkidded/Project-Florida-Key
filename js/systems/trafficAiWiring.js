/* js/systems/trafficAiWiring.js — main.js glue for NPC traffic
   (Rev 33, task 99), same pattern as trafficWiring.
   createTrafficAi({scene, paths, signals, getPlayer,
   getStreetLevel}) where getPlayer() returns carState-like
   {x,z,heading,vx,vz} and getStreetLevel() is
   getStreetLightsOn(). update(dt) steps the sim, syncs
   meshes/lights, plays horn events, and applies the player's
   share of any NPC collision push to carState (position +
   velocity) so NPCs are solid. Exposes window.__trafficAi
   for verification. */
import { createTrafficSim } from './trafficSim.js';
import { createTrafficCars } from './trafficCars.js';
import { createTrafficHorns } from './trafficHorns.js';

export function createTrafficAi(opts) {
  var sim = createTrafficSim({ paths: opts.paths,
    signals: opts.signals, cap: opts.cap,
    ground: opts.ground || null,
    collisionWorld: opts.collisionWorld || null });
  var cars = createTrafficCars(opts.scene);
  var horns = createTrafficHorns();
  var time = 0, lastPush = null;
  var api = {
    sim: sim, cars: cars, horns: horns,
    ready: cars.ready,
    setMuted: function (m) { horns.setMuted(m); },
    /* task 104: same ground/world swaps as the player car */
    setGround: function (g) { sim.setGround(g); },
    setCollisionWorld: function (w) { sim.setCollisionWorld(w); },
    unlockAudio: function () { horns.unlock(); },
    counts: function () {
      return { sim: sim.counts(), cars: cars.counts(),
        horns: horns.counts() };
    },
    update: function (dt) {
      time += dt;
      var player = opts.getPlayer ? opts.getPlayer() : null;
      var push = sim.update(dt, player);
      lastPush = push;
      if (player && (push.dx || push.dz || push.dvx || push.dvz)) {
        player.x += push.dx; player.z += push.dz;
        player.vx += push.dvx; player.vz += push.dvz;
      }
      var events = sim.drainHonks();
      for (var i = 0; i < events.length; i++)
        horns.honk(events[i], player);
      cars.update(sim.agents,
        opts.getStreetLevel ? opts.getStreetLevel() : 0, time);
      return push;
    },
    get lastPush() { return lastPush; }
  };
  if (typeof window !== 'undefined') window.__trafficAi = api;
  return api;
}
