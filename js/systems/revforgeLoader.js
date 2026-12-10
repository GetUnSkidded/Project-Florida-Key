/* js/systems/revforgeLoader.js — gets RevForge running inside
   Muse Spaces, where dynamic-importing a served asset fails:
   the host tunnel rewrites asset URLs to blob: URLs and its
   loader rejects dynamic imports of them. RevForge's JS is
   therefore bundled (js/vendor/revforge.js, statically imported
   here); only revforge.wasm + worklet.js are fetched as assets,
   which Spaces serves fine (model/HDRI/textures load that way).

   Path order, each step caught and reported, never uncaught:
     1. AudioWorklet, worklet source via a Blob URL we create
        (standard same-origin blob for addModule).
     2. AudioWorklet, served worklet URL straight to addModule.
     3. Plan B: RevForge renders on the main thread into a
        ScriptProcessorNode (same physical model/sound, ~5-8% of
        one core in 1.7-3.4 ms bursts per 2048-frame callback,
        ~43 ms latency at 48 kHz).
   Resolves { mode:'worklet'|'mainthread', detail, setInput,
   disconnect } or rejects if every path failed.
   Depends on: ../vendor/revforge.js (bundled, MIT). */
import { createRevforgeNode, loadRevforge } from '../vendor/revforge.js';

function pageUrl(path){ return new URL(path, document.baseURI).href; }

function fetchBytes(urls, doFetch){
  return Promise.all(urls.map(function(u){
    return doFetch(pageUrl(u)).then(function(r){
      if(!r.ok) throw new Error(u + ' HTTP ' + r.status);
      return r.arrayBuffer();
    });
  })).then(function(parts){
    var total = parts.reduce(function(n,p){ return n + p.byteLength; }, 0);
    var out = new Uint8Array(total), off = 0;
    parts.forEach(function(p){ out.set(new Uint8Array(p), off); off += p.byteLength; });
    var m = new Uint8Array(out.buffer, 0, 4);
    if(m[0] !== 0x00 || m[1] !== 0x61 || m[2] !== 0x73 || m[3] !== 0x6d)
      throw new Error('revforge.wasm: bad magic bytes (host served something else?)');
    return out.buffer;
  });
}

function withTimeout(promise, ms, label){
  return new Promise(function(resolve, reject){
    var done = false;
    var timer = setTimeout(function(){
      if(!done){ done = true; reject(new Error(label + ' timed out after ' + ms + ' ms')); }
    }, ms);
    promise.then(
      function(v){ if(!done){ done = true; clearTimeout(timer); resolve(v); } },
      function(e){ if(!done){ done = true; clearTimeout(timer); reject(e); } });
  });
}

/* Preferred: RevForge in an AudioWorklet (audio thread). */
function tryWorklet(ctx, destination, cfg, impl, wasmBytes, workletText, onStage){
  var attempts = cfg.workletAttempts.slice();
  var createNode = (impl && impl.createRevforgeNode) || createRevforgeNode;
  function next(){
    var how = attempts.shift();
    if(!how) return Promise.reject(new Error('all worklet attempts failed'));
    var workletArg = null, blobUrl = null;
    if(how === 'blob'){
      if(!workletText) return next();
      blobUrl = URL.createObjectURL(new Blob([workletText], { type: 'text/javascript' }));
      workletArg = blobUrl;
    } else if(how === 'url'){
      workletArg = pageUrl(cfg.workletUrl);
    } else return next();
    onStage('worklet via ' + how);
    /* wasm bytes are structured-cloned into the processor, so our
       copy stays valid for the main-thread fallback. */
    var p = createNode(ctx, {
      mode: 'sound', preset: cfg.preset, json: cfg.presetJson, /* undefined = compiled preset; null would stringify to 'null' */
      wasm: wasmBytes, worklet: workletArg
    });
    return withTimeout(p, cfg.workletTimeoutMs, 'worklet (' + how + ')')
      .then(function(node){
        if(blobUrl) URL.revokeObjectURL(blobUrl);
        node.connect(destination);
        if(node.setListener) node.setListener(cfg.listener);
        if(node.setVolume) node.setVolume(1);
        return {
          mode: 'worklet', detail: 'addModule via ' + how,
          setInput: function(input){ node.setInput(input); },
          disconnect: function(){ try { node.disconnect(); } catch(e){} }
        };
      })
      .catch(function(err){
        if(blobUrl) URL.revokeObjectURL(blobUrl);
        /* A late success after timeout must not double up audio. */
        p.then(function(node){ try { node.disconnect(); } catch(e){} }, function(){});
        console.warn('[engine] worklet via ' + how + ' failed:', err && err.message || err);
        return next();
      });
  }
  return next();
}

/* Plan B: main-thread rendering. setInput is applied by the
   caller per frame (same thread); the callback only renders. */
function startMainThread(ctx, destination, cfg, impl, wasmBytes, onRenderError){
  var load = (impl && impl.loadRevforge) || loadRevforge;
  return load(wasmBytes).then(function(rf){
    var sound = rf.createSound(cfg.presetJson
      ? { json: cfg.presetJson, sampleRate: ctx.sampleRate }
      : { preset: cfg.preset, sampleRate: ctx.sampleRate });
    if(sound.setListener) sound.setListener(cfg.listener);
    if(sound.setVolume) sound.setVolume(1);
    var scriptNode = ctx.createScriptProcessor(cfg.mainThreadBuffer, 0, 2);
    scriptNode.onaudioprocess = function(ev){
      var outL = ev.outputBuffer.getChannelData(0);
      var outR = ev.outputBuffer.numberOfChannels > 1
        ? ev.outputBuffer.getChannelData(1) : null;
      try {
        var rendered = sound.render(outL.length, true);
        outL.set(rendered[0]);
        if(outR) outR.set(rendered[1]);
      } catch(e){
        outL.fill(0); if(outR) outR.fill(0);
        scriptNode.onaudioprocess = null;
        if(onRenderError) onRenderError(e);
      }
    };
    scriptNode.connect(destination);
    return {
      mode: 'mainthread',
      detail: 'ScriptProcessor ' + cfg.mainThreadBuffer + ' frames',
      setInput: function(input){ sound.setInput(input); },
      disconnect: function(){
        scriptNode.onaudioprocess = null;
        try { scriptNode.disconnect(); } catch(e){}
      }
    };
  });
}

/* opts: { ctx, destination, config, impl, onStage, onRenderError }
   impl (tests only): { createRevforgeNode, loadRevforge, fetch } */
export function startRevforge(opts){
  var cfg = opts.config, impl = opts.impl || null;
  var doFetch = (impl && impl.fetch) || fetch;
  opts.onStage('fetching revforge.wasm + worklet');
  var wasmP = fetchBytes(cfg.wasmUrls, doFetch);
  var workletP = doFetch(pageUrl(cfg.workletUrl)).then(function(r){
    if(!r.ok) throw new Error(cfg.workletUrl + ' HTTP ' + r.status);
    return r.text();
  }).catch(function(err){
    console.warn('[engine] worklet fetch failed:', err && err.message || err);
    return null;
  });
  return Promise.all([wasmP, workletP]).then(function(res){
    var wasmBytes = res[0], workletText = res[1];
    var canWorklet = !!(opts.ctx.audioWorklet && window.AudioWorkletNode)
      && cfg.workletAttempts.length > 0;
    var stage = canWorklet
      ? tryWorklet(opts.ctx, opts.destination, cfg, impl, wasmBytes, workletText, opts.onStage)
      : Promise.reject(new Error('AudioWorklet unavailable'));
    return stage.catch(function(err){
      console.warn('[engine] worklet path unavailable, main-thread fallback:',
        err && err.message || err);
      opts.onStage('main-thread renderer');
      return startMainThread(opts.ctx, opts.destination, cfg, impl, wasmBytes, opts.onRenderError);
    });
  });
}
