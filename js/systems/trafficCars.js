/* js/systems/trafficCars.js — NPC car meshes + lights (Rev 33,
   task 99). Loads assets/traffic-cars/cars.glb once via the
   existing parseGLB (one prim per mesh, named model:part),
   shares geometry/textures across all NPCs, clones only the
   body (tint) and optics (emissive) materials per car.
   Wheels: steer group (front, rotation.y = sim steer) ->
   spin group (rotation.x = sim wheelAngle, +v/r like the
   player). Lights: auto head/tail from the same street
   factor + autoLightLevel curve as the player car; brake
   brightens tail optics + glare; reverse glare; amber
   indicators blink on turns/hazards. Task 104: root pose
   from trafficChassis (pitch/roll/heave + wheel travel). No per-car real lights
   (pooled-light budget): emissive + glare sprites + an
   additive headlight pool decal on the road at night. */
import { loadGLBFile } from './modelLoader.js';
import { TRAFFIC_CAR_MODELS, TRAFFIC_CARS_URL }
  from '../data/trafficCarData.js';
import { autoLightLevel, makeGlowTexture, CAR_LIGHTS_DEFAULTS }
  from '../entities/carLightsMath.js';

export function createTrafficCars(scene) {
  var group = new THREE.Group();
  group.name = 'trafficCars';
  scene.add(group);
  var parts = {};        /* model -> {body:[],glass:[],head:[],...} */
  var views = new Map(); /* agent id -> view */
  var glowTex = null, ready = false;
  var readyPromise = loadGLBFile(TRAFFIC_CARS_URL, { flipY: false }).then(function (list) {
    glowTex = makeGlowTexture(THREE);
    list.forEach(function (p) {
      var i = p.name.indexOf(':');
      var model = p.name.slice(0, i), part = p.name.slice(i + 1);
      if (!parts[model]) parts[model] = {};
      if (!parts[model][part]) parts[model][part] = [];
      parts[model][part].push(p);
    });
    ready = true;
    return true;
  }).catch(function (err) {
    console.warn('Traffic cars failed to load', err);
    return false;
  });
  function matFor(p, colour, kind) {
    if (kind === 'body') return new THREE.MeshStandardMaterial({
      map: p.texture, color: colour, roughness: 0.38, metalness: 0.08 });
    if (kind === 'glass') return new THREE.MeshStandardMaterial({
      color: 0x1c2833, roughness: 0.3, metalness: 0.1 });
    if (kind === 'head' || kind === 'tail')
      return new THREE.MeshStandardMaterial({ map: p.texture,
        emissive: kind === 'head' ? 0xffd9a0 : 0xff2213,
        emissiveMap: p.texture, emissiveIntensity: 0,
        roughness: 0.3, metalness: 0.1 });
    return new THREE.MeshStandardMaterial({ map: p.texture,
      roughness: 0.85, metalness: 0 });      /* wheels */
  }
  function glare(colour, size) {
    var m = new THREE.SpriteMaterial({ map: glowTex, color: colour,
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false });
    var sp = new THREE.Sprite(m);
    sp.scale.set(size, size, 1);
    return sp;
  }
  function buildView(a) {
    var spec = TRAFFIC_CAR_MODELS[a.model];
    var mp = parts[a.model];
    if (!mp) return null;
    var root = new THREE.Group();
    root.rotation.order = 'YXZ'; /* task 104: yaw, then chassis pitch/roll */
    var shell = new THREE.Group();
    shell.position.z = -spec.zOff;
    root.add(shell);
    var mats = { head: [], tail: [] };
    ['body', 'glass', 'head', 'tail'].forEach(function (kind) {
      (mp[kind] || []).forEach(function (p) {
        var mat = matFor(p, a.colour, kind);
        if (mats[kind]) mats[kind].push(mat);
        var mesh = new THREE.Mesh(p.geometry, mat);
        mesh.castShadow = true; mesh.receiveShadow = true;
        shell.add(mesh);
      });
    });
    var wheels = {};
    ['FL', 'FR', 'RL', 'RR'].forEach(function (tag) {
      var w = spec.wheels[tag];
      var steer = new THREE.Group();
      steer.position.set(w[0], w[1], w[2] - spec.zOff);
      var spin = new THREE.Group();
      steer.add(spin);
      (mp['wheel' + tag] || []).forEach(function (p) {
        /* SUV wheel nodes carry a body-material arch-trim prim:
           tint it as body, not wheel rubber */
        var mesh = new THREE.Mesh(p.geometry,
          matFor(p, a.colour,
            p.material && p.material.endsWith(':body') ? 'body' : 'wheel'));
        mesh.castShadow = true;
        spin.add(mesh);
      });
      root.add(steer);
      wheels[tag] = { steer: steer, spin: spin,
        front: tag[0] === 'F' };
    });
    /* lamp glare + indicators + headlight pool */
    var lamps = { head: [], tail: [], rev: [], indL: [], indR: [] };
    spec.head.forEach(function (pos, i) {
      var sp = glare(CAR_LIGHTS_DEFAULTS.headColor, 0.8);
      sp.position.set(pos[0], pos[1], pos[2] - spec.zOff + 0.06);
      root.add(sp); lamps.head.push(sp);
      var ind = glare(0xff9a1e, 0.42);
      ind.position.set(pos[0] * 1.12, pos[1], pos[2] - spec.zOff + 0.06);
      root.add(ind);
      lamps[i === 0 ? 'indL' : 'indR'].push(ind);
    });
    spec.tail.forEach(function (pos, i) {
      var sp = glare(CAR_LIGHTS_DEFAULTS.tailColor, 0.62);
      sp.position.set(pos[0], pos[1], pos[2] - spec.zOff - 0.06);
      root.add(sp); lamps.tail.push(sp);
      var rev = glare(CAR_LIGHTS_DEFAULTS.reverseColor, 0.34);
      rev.position.set(pos[0] * 0.72, pos[1], pos[2] - spec.zOff - 0.06);
      root.add(rev); lamps.rev.push(rev);
      var ind = glare(0xff9a1e, 0.42);
      ind.position.set(pos[0] * 1.12, pos[1], pos[2] - spec.zOff - 0.06);
      root.add(ind);
      lamps[i === 0 ? 'indL' : 'indR'].push(ind);
    });
    var poolMat = new THREE.MeshBasicMaterial({ map: glowTex,
      color: 0xffd9a0, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false });
    var pool = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 11), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.06, spec.length / 2 + 4.6);
    root.add(pool);
    group.add(root);
    return { root: root, shell: shell, wheels: wheels, mats: mats, lamps: lamps,
      poolMat: poolMat, model: a.model };
  }
  function disposeView(v) {
    group.remove(v.root);
    v.root.traverse(function (o) {
      if (o.material) o.material.dispose();
    });
  }
  /* Sync views to sim agents. streetLevel = getStreetLightsOn()
     0..1 (same feed as player auto-lights); time for blink. */
  function update(agents, streetLevel, time) {
    if (!ready) return;
    var level = autoLightLevel(streetLevel);
    var seen = new Set();
    agents.forEach(function (a) {
      seen.add(a.id);
      var v = views.get(a.id);
      if (!v) { v = buildView(a); if (!v) return; views.set(a.id, v); }
      /* task 104: root pose = chassis contact-plane pose
         (per-wheel raycast suspension, as the player); shell
         carries weight-transfer pitch/roll/heave only, so it
         can never lift a tyre. */
      v.root.position.set(a.x, a.y, a.z);
      v.root.rotation.y = a.heading;
      v.root.rotation.x = a.pitch || 0;
      v.root.rotation.z = a.roll || 0;
      v.shell.position.y = a.shellHeave || 0;
      v.shell.rotation.x = a.shellPitch || 0;
      v.shell.rotation.z = a.shellRoll || 0;
      var spec = TRAFFIC_CAR_MODELS[a.model];
      ['FL', 'FR', 'RL', 'RR'].forEach(function (tag, i) {
        var w = v.wheels[tag];
        w.steer.position.y = spec.wheels[tag][1] +
          (a.wheelOff ? a.wheelOff[i] : 0); /* suspension travel */
        w.spin.rotation.x = a.wheelAngle;
        if (w.front) w.steer.rotation.y = a.steer;
      });
      var brake = a.brakeLight ? 1 : 0;
      v.mats.head.forEach(function (m) {
        m.emissiveIntensity = level * 2.2; });
      v.mats.tail.forEach(function (m) {
        m.emissiveIntensity = level * 1.5 + brake * (0.9 + level * 2.2); });
      v.lamps.head.forEach(function (sp) {
        sp.material.opacity = level * 0.85; });
      v.lamps.tail.forEach(function (sp) {
        sp.material.opacity = level * 0.65 + brake * 0.55;
        var s = brake ? 0.92 : 0.62; sp.scale.set(s, s, 1); });
      v.lamps.rev.forEach(function (sp) {
        sp.material.opacity = a.reverse ? 0.75 : 0; });
      var blink = (time % 0.9) < 0.45 ? 0.9 : 0.05;
      var indL = a.hazard || a.indicator === 'left';
      var indR = a.hazard || a.indicator === 'right';
      v.lamps.indL.forEach(function (sp) {
        sp.material.opacity = indL ? blink : 0; });
      v.lamps.indR.forEach(function (sp) {
        sp.material.opacity = indR ? blink : 0; });
      v.poolMat.opacity = level * 0.16;
    });
    views.forEach(function (v, id) {
      if (!seen.has(id)) { disposeView(v); views.delete(id); }
    });
  }
  return { group: group, update: update, ready: readyPromise,
    counts: function () { return { views: views.size, ready: ready,
      models: Object.keys(parts).length }; } };
}
