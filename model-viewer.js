/* 3D model viewer with an explode slider (plain WebGL, no libraries).
   main.js builds the markup for any project section with a "model" in data.js
     <figure class="model" data-src="models/name.json" [data-moves="models/name-moves.json"]>
   and loads this file once the figure is close to the screen (a still image shows until then).

   The model JSON is made from a STEP file by a converter script (_cad/build_model.py):
   every part keeps its own triangles, normals and outline edges, in 0.01 mm steps.
   How the parts slide apart comes from one of two places:
   - a moves file (data-moves), one entry per part, matched by STEP name + copy number:
       {"part": "FLTopArm", "copy": 1, "label": "Upper arm", "type": "printed" | "bought",
        "steps": [{"move": [x, y, z] mm, "from": 0..1, "to": 0..1}, ...]}
     For slider value t a step's progress is k = clamp((t - from) / (to - from), 0, 1),
     smoothed to k*k*(3 - 2k); a part's offset is the sum of its steps.
   - or, for older models (the Bot Brawl weapon mount), "moves" inside the model file:
       [[distance mm along the spin axis, from, to], ...]
   Moving suspension and steering (data-motion="front-motion.js"): that module's solveFront(lift,
   steer) gives one matrix per moving group, in the STEP file's own coordinates. A part with a
   "motion" in the moves file is drawn with  translate(offset - c) * M * translate(c),  where c is
   the centre the converter subtracted ("center" in the model file). With lift and steer at 0
   every part is drawn with its offset alone, exactly as without the module. rear-motion.js does the
   same for the rear suspension (solveRear), and lists the drivetrain parts that turn with the wheels.
   Drag to turn, pinch or the + and - buttons to zoom, hover or tap a part to name it.
   Realistic graphics (data-graphics="realistic"): car-graphics.js draws the car with materials and
   shadows on a night circuit (data-track: models/circuit/track.json), with the Camera menu's
   cameras and an automatic lens; without WebGL2 the CAD look stays. */
(function () {
  // colours (linear-ish RGB 0..1): the site's purple for printed parts, metal gray for bought
  // hardware, dark rubber for the tire; the older weapon mount keeps its colours by kind
  var COLORS = {
    top: [0.69, 0.52, 0.96], bottom: [0.69, 0.52, 0.96],
    blade: [0.80, 0.81, 0.84], pulley: [0.50, 0.52, 0.56],
    bearing: [0.36, 0.38, 0.42], screw: [0.26, 0.27, 0.30],
    printed: [0.69, 0.52, 0.96], bought: [0.60, 0.62, 0.66], tire: [0.15, 0.15, 0.16]
  };
  var SHINE = { top: 0.25, bottom: 0.25, blade: 0.45, pulley: 0.2, bearing: 0.5, screw: 0.6, printed: 0.22, bought: 0.7, tire: 0.06 };
  var LIGHT_EDGES = { screw: 1, bearing: 1, tire: 1 }; // dark parts get pale outlines
  var BG = [0x15 / 255, 0x16 / 255, 0x1a / 255];
  var FOV = 30 * Math.PI / 180;
  var TYPE_NAME = { printed: "3D printed", bought: "Bought part" };

  function b64(s, Type) {
    var bin = atob(s), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(u8.buffer);
  }
  var ease = function (k) { k = k < 0 ? 0 : k > 1 ? 1 : k; return k * k * (3 - 2 * k); };

  // column-major 4x4 matrices
  function perspective(fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function lookAt(e, t, u) {
    var z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cross(u, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -dot(x, e), -dot(y, e), -dot(z, e), 1]);
  }
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
    }
    return o;
  }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  // uM: the part's own matrix (its explode offset, plus the suspension or steering movement)
  var VS = "attribute vec3 aPos;attribute vec3 aNrm;uniform mat4 uVP;uniform mat4 uM;" +
    "varying vec3 vN;varying vec3 vW;" +
    "void main(){vec4 p=uM*vec4(aPos*0.01,1.);vW=p.xyz;vN=(uM*vec4(aNrm,0.)).xyz;gl_Position=uVP*p;}";
  var FS = "precision mediump float;uniform vec3 uCol;uniform vec3 uEye;uniform vec3 uKey;uniform vec3 uFill;uniform float uSpec;uniform float uA;" +
    "varying vec3 vN;varying vec3 vW;" +
    "void main(){vec3 n=normalize(vN);vec3 v=normalize(uEye-vW);if(dot(n,v)<0.)n=-n;" +
    "float d=0.3+0.62*max(dot(n,uKey),0.)+0.22*max(dot(n,uFill),0.);" +
    "float s=uSpec*pow(max(dot(n,normalize(uKey+v)),0.),36.);" +
    "float rim=0.12*pow(1.-max(dot(n,v),0.),3.);" +
    "gl_FragColor=vec4(uCol*d+vec3(s+rim),uA);}";
  // flat colour: outline edges, and the hidden "which part is under the pointer" pass
  var LVS = "attribute vec3 aPos;uniform mat4 uVP;uniform mat4 uM;void main(){gl_Position=uVP*(uM*vec4(aPos*0.01,1.));}";
  var LFS = "precision mediump float;uniform vec4 uCol;void main(){gl_FragColor=uCol;}";
  // the track under the car while it drives: aTrk = (distance along the track, distance from its
  // centre line, how much kerb, fade at the strip's ends), all mm. The fragment shader paints
  // asphalt with a fine grain and seams, a white edge line, and red and white kerbs.
  var TVS = "attribute vec3 aPos;attribute vec4 aTrk;uniform mat4 uVP;uniform mat4 uM;varying vec4 vT;" +
    "void main(){vT=aTrk;gl_Position=uVP*(uM*vec4(aPos,1.));}";
  var TFS = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n" +
    "uniform float uFade;uniform float uHalf;varying vec4 vT;" +
    "void main(){float u=vT.x,v=abs(vT.y);" +
    "float h=fract(sin(dot(floor(vec2(u,vT.y)/2.5),vec2(12.9898,78.233)))*43758.5453);" +
    "vec3 c=vec3(.19,.195,.205)*(.93+.14*h);" +
    "if(mod(u,300.)<5.)c*=.72;" +
    "if(v>uHalf-62.&&v<uHalf-55.)c=vec3(.78);" +
    "if(v>uHalf-50.)c=mix(c,mod(u,80.)<40.?vec3(.78,.13,.15):vec3(.9),vT.z);" +
    "gl_FragColor=vec4(c,uFade*vT.w);}";

  function program(gl, vs, fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) {
      var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
    return { p: p, u: u, aPos: gl.getAttribLocation(p, "aPos"), aNrm: gl.getAttribLocation(p, "aNrm") };
  }

  function fail(fig, msg) {
    fig.classList.add("model-failed");
    var stage = fig.querySelector(".model-stage");
    stage.querySelectorAll("canvas,.model-hint,.model-zoom,.model-loading").forEach(function (e) { e.remove(); });
    var p = document.createElement("p"); p.className = "model-note"; p.textContent = msg;
    if (fig.dataset.still) { // a still image of the model instead of the live view
      var img = document.createElement("img"); img.className = "model-still"; img.src = fig.dataset.still;
      img.alt = fig.dataset.stillAlt || ""; stage.prepend(img); p.className = "model-note is-small";
    }
    stage.append(p);
  }
  function getJSON(src) { return fetch(src).then(function (r) { if (!r.ok) throw r; return r.json(); }); }
  // The moves file as one entry per part. The grouped format ({"groups", "parts"}) gives each entry
  // the moves of the groups it names plus its own, and "right": [name, copy] adds the matching
  // right side part with the same moves, Z negated (the same rules as _cad/build_model.py).
  function expand(raw) {
    if (!raw || Array.isArray(raw)) return raw;
    var groups = raw.groups || {}, out = [];
    raw.parts.forEach(function (e) {
      var steps = [];
      (e.groups || []).forEach(function (g) { steps = steps.concat(groups[g] || []); });
      steps = steps.concat(e.moves || []);
      out.push({ part: e.part, copy: e.copy, label: e.label, type: e.type, steps: steps, motion: e.motion, groups: e.groups || [], side: "left" });
      if (e.right) out.push({ part: e.right[0], copy: e.right[1], label: e.label, type: e.type, motion: e.motion, groups: e.groups || [], side: "right",
        steps: steps.map(function (st) { return { move: [st.move[0], st.move[1], -st.move[2]], from: st.from, to: st.to }; }) });
    });
    return out;
  }

  function setup(fig) {
    var canvas = fig.querySelector("canvas");
    // realistic graphics (data-graphics="realistic", car-graphics.js) need WebGL2; they do their own
    // antialiasing, so the canvas itself has none. Without WebGL2 the view keeps its CAD look.
    var wantGfx = fig.dataset.graphics === "realistic", gl = null;
    if (wantGfx) gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) { wantGfx = false; gl = canvas.getContext("webgl", { antialias: true, alpha: false, preserveDrawingBuffer: false }); }
    if (!gl) return fail(fig, "This 3D view needs WebGL, which this browser has turned off.");
    var gl2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
    var uint32 = gl2 || gl.getExtension("OES_element_index_uint");
    var shade, flat;
    try { shade = program(gl, VS, FS); flat = program(gl, LVS, LFS); } catch (e) { return fail(fig, "The 3D view could not start."); }

    // the suspension and steering module loads alongside the model; if it can't, the view still works without it
    var motion = fig.dataset.motion ? import(new URL(fig.dataset.motion, document.baseURI).href).catch(function (e) {
      console.warn("3D view: the suspension and steering module could not be loaded.", e); return null; }) : null;
    var graphics = wantGfx ? import(new URL("car-graphics.js", document.baseURI).href).catch(function (e) {
      console.warn("3D view: the realistic graphics could not be loaded; showing the CAD look.", e); return null; }) : null;
    Promise.all([getJSON(fig.dataset.src), fig.dataset.moves ? getJSON(fig.dataset.moves) : null, motion, graphics,
      wantGfx && fig.dataset.track ? getJSON(fig.dataset.track).catch(function (e) { console.warn("3D view: the circuit could not be loaded.", e); return null; }) : null]).then(function (r) {
      var m = r[0], list = expand(r[1]), byKey = {};
      (list || []).forEach(function (e) { byKey[e.part + "#" + e.copy] = e; });
      var used = {};
      var parts = m.parts.map(function (q) {
        var pos = b64(q.pos, Int16Array), nrm = b64(q.nrm, Int8Array), edge = b64(q.edge, Int16Array);
        if (q.idx32 && !uint32) return null;
        var idx = b64(q.idx, q.idx32 ? Uint32Array : Uint16Array);
        var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], peak = null;
        for (var i = 0; i < pos.length; i += 3) {
          for (var k = 0; k < 3; k++) { var v = pos[i + k] * 0.01; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
          if (!peak || pos[i + 1] * 0.01 > peak[1]) peak = [pos[i] * 0.01, pos[i + 1] * 0.01, pos[i + 2] * 0.01]; // its highest point
        }
        var buf = function (target, data) { var b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
        var info;
        if (q.part) { // newer models: look the part up in the moves file
          var key = q.part + "#" + q.copy, e = byKey[key];
          if (list && !e) console.warn("3D view: no entry in " + fig.dataset.moves + " for part \"" + q.part + "\" copy " + q.copy + "; it stays in place.");
          used[key] = 1; e = e || {};
          var kind = /tire/i.test(q.part) ? "tire" : e.type === "printed" ? "printed" : "bought";
          info = { kind: kind, name: e.label || q.part, type: e.type || "", steps: e.steps || [],
            motion: e.motion || null, side: e.side || "left" };
          // which cover button shows and hides it: "nose" for the nose cover ("noseCover" group), "main" for the
          // top cover with the halo ("cover" and "topCover"), "front" for the rest of the "cover" group
          var gs = e.groups || [];
          info.coverSet = gs.indexOf("noseCover") >= 0 ? "nose" : gs.indexOf("cover") < 0 ? null : gs.indexOf("topCover") >= 0 ? "main" : "front";
          info.cover = !!info.coverSet;
          info.groups = gs;
        } else {     // older models: moves along the spin axis, coloured by kind
          info = { kind: q.kind, name: q.name, type: "", steps: (q.moves || []).map(function (mv) {
            return { move: [0, 0, mv[0]], from: mv[1], to: mv[2] }; }) };
        }
        info.lo = lo; info.hi = hi; info.peak = peak;
        // its lowest points (within 3 mm of its bottom), to find where the body first touches the ground
        var low = [];
        for (i = 0; i < pos.length; i += 3) if (pos[i + 1] * 0.01 < lo[1] + 3) low.push([pos[i] * 0.01, pos[i + 1] * 0.01, pos[i + 2] * 0.01]);
        var every = Math.ceil(low.length / 300);
        info.low = low.filter(function (q, k) { return k % every === 0; });
        // wheel parts (data-wheels) spin while driving; the tire's shape gives its axle: the direction
        // its vertices spread least along (the tire is a short, wide ring), through its box centre
        if (fig.dataset.wheels && fig.dataset.wheels.split("|").indexOf(info.name) >= 0) {
          info.wheel = true;
          if (info.kind === "tire") {
            var n = pos.length / 3, mu = [0, 0, 0], C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
            for (i = 0; i < pos.length; i += 3) for (k = 0; k < 3; k++) mu[k] += pos[i + k] / n;
            for (i = 0; i < pos.length; i += 3) for (var r1 = 0; r1 < 3; r1++) for (var r2 = 0; r2 < 3; r2++) C[r1 * 3 + r2] += (pos[i + r1] - mu[r1]) * (pos[i + r2] - mu[r2]);
            var tr = C[0] + C[4] + C[8], ax = [0, 0, 1];
            for (var it = 0; it < 60; it++) { // largest direction of (trace - C) = smallest of C
              ax = norm([tr * ax[0] - (C[0] * ax[0] + C[1] * ax[1] + C[2] * ax[2]), tr * ax[1] - (C[3] * ax[0] + C[4] * ax[1] + C[5] * ax[2]), tr * ax[2] - (C[6] * ax[0] + C[7] * ax[1] + C[8] * ax[2])]);
            }
            if (ax[2] < 0) ax = [-ax[0], -ax[1], -ax[2]]; // both wheels turn the same way round the car's Z axis
            info.axle = { axis: ax, at: [(lo[0] + hi[0]) / 2 + m.center[0], (lo[1] + hi[1]) / 2 + m.center[1], (lo[2] + hi[2]) / 2 + m.center[2]] };
          }
        }
        info.pos = buf(gl.ARRAY_BUFFER, pos); info.nrm = buf(gl.ARRAY_BUFFER, nrm); info.idx = buf(gl.ELEMENT_ARRAY_BUFFER, idx);
        info.count = idx.length; info.idxType = q.idx32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        info.edge = buf(gl.ARRAY_BUFFER, edge); info.edgeCount = edge.length / 3;
        return info;
      }).filter(Boolean);
      (list || []).forEach(function (e) {
        if (!used[e.part + "#" + e.copy]) console.warn("3D view: " + fig.dataset.moves + " lists \"" + e.part + "\" copy " + e.copy + ", but the model has no such part.");
      });
      start(fig, canvas, gl, shade, flat, parts, m.up === "y" ? "y" : "z", r[2], m.center || [0, 0, 0], r[3], r[4]);
    }).catch(function (e) { console.warn(e); fail(fig, "The 3D model could not be loaded."); });
  }


  /* ---------- sound: made here with Web Audio (no files) ----------
     the brushless motor (its tone, pitched from the motor's speed), the wing servos (a quiet
     buzz while a wing moves) and the tires (a squeal at the grip limit in hard corners, and when a wheel locks
     under braking). It starts on the first tap or key in the viewer, as browsers ask. */
  function makeSound() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    var ctx = null, motor, servo, skid, master, muted = false;
    var osc = function (type, f) { var o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
    var gain = function (v) { var g = ctx.createGain(); g.gain.value = v; return g; };
    var filt = function (type, f, q) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    function build() {
      ctx = new AC();
      var out = gain(0.7); master = out; var comp = ctx.createDynamicsCompressor(); out.connect(comp); comp.connect(ctx.destination);
      var nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      var noise = function () { var n = ctx.createBufferSource(); n.buffer = nb; n.loop = true; n.start(); return n; };
      // motor: just the brushless motor's own tone, at its electrical frequency (2 pole pairs), rich in harmonics,
      // with a slight waver, through a low-pass that opens with speed and throttle
      var mg = gain(0), lp = filt("lowpass", 2600, 0.7), hp = filt("highpass", 70, 0.7);
      var re = new Float32Array(10), im = new Float32Array([0, 1, 0.55, 0.42, 0.3, 0.24, 0.18, 0.13, 0.1, 0.07]);
      var tone = ctx.createOscillator(); tone.setPeriodicWave(ctx.createPeriodicWave(re, im)); tone.frequency.value = 80; tone.start();
      var wav = osc("sine", 9), wavG = gain(0); wav.connect(wavG); wavG.connect(tone.frequency); // the waver (a few Hz of it)
      var toneG = gain(0.5);
      tone.connect(toneG); toneG.connect(lp); lp.connect(hp); hp.connect(mg); mg.connect(out);
      motor = { g: mg, lp: lp, tone: tone, wavG: wavG, toneG: toneG };
      // tires: noise through a narrow band and a wavering tone, the squeal of rubber at its limit
      var sg = gain(0), bp = filt("bandpass", 1700, 7), sq = osc("triangle", 1050), sqg = gain(0.18);
      var lfo = osc("sine", 6.5), lfog = gain(45); lfo.connect(lfog); lfog.connect(sq.frequency); lfog.connect(bp.frequency);
      noise().connect(bp); bp.connect(sg); sq.connect(sqg); sqg.connect(sg); sg.connect(out);
      skid = { g: sg };
      // servos: one voice each (left wing, right wing, flap, steering), each a small motor's buzz and its gears'
      // grind through a band-pass, pitched a little apart so you can tell them apart; they add up, so more
      // servos moving at once is louder. A short click of the gears when one starts moving.
      servo = [[300, 3800], [335, 4100], [270, 3500], [220, 3000]].map(function (pf) {
        var o = osc("square", pf[0]), bp = filt("bandpass", pf[1], 2.5), ng = gain(0.35), g = gain(0);
        o.connect(bp); noise().connect(ng); ng.connect(bp); bp.connect(g); g.connect(out);
        var ck = filt("highpass", 2500, 0.7), cg = gain(0); noise().connect(ck); ck.connect(cg); cg.connect(out);
        return { o: o, g: g, cg: cg, base: pf[0], was: 0 };
      });
    }
    return {
      wake: function () { if (muted) return; if (!ctx) build(); if (ctx.state === "suspended") ctx.resume(); },
      pause: function () { if (ctx && ctx.state === "running") ctx.suspend(); },
      mute: function (m) { muted = m; if (m) this.pause(); else this.wake(); },
      get muted() { return muted; },
      // s: drive (on/off), v (speed, 0..1 of the fastest), thr (throttle -1 braking .. 1 full power), servos [4] 0..1, skid 0..1
      update: function (s) {
        if (!ctx || muted) return;
        var busy = s.drive || (s.servos || []).some(function (r) { return r > 0.01; });
        if (ctx.state === "suspended") { if (busy && !document.hidden) ctx.resume(); return; }
        // the motor's speed: about 19,000 rpm at the car's top speed (a 1:10 car geared about 8:1), never quite stopped
        var t = ctx.currentTime, th = Math.max(0, s.thr), k = 0.04;
        master.gain.setTargetAtTime(0.7 * (s.near === undefined ? 1 : s.near), t, 0.1); // quieter far from the camera
        var fm = 35 + s.v * 285, fe = fm * 2, M = motor;                        // turns a second; electrical (2 pole pairs)
        M.tone.frequency.setTargetAtTime(fe, t, th > 0 ? k : 0.12); M.wavG.gain.setTargetAtTime(fe * 0.006, t, k);
        M.toneG.gain.setTargetAtTime(0.45 + 0.55 * th, t, 0.05);              // the motor sings under load, quieter coasting
        M.lp.frequency.setTargetAtTime(1800 + s.v * 1800 + th * 800, t, 0.05);
        M.g.gain.setTargetAtTime(s.drive ? (0.05 + 0.06 * s.v) * (0.6 + 0.4 * th) : 0, t, s.drive ? 0.08 : 0.3);
        skid.g.gain.setTargetAtTime(s.drive ? 0.11 * s.skid : 0, t, 0.05);
        (s.servos || []).forEach(function (r, i) {
          var V = servo[i]; if (!V) return;
          if (r > 0.08 && V.was <= 0.08) { V.cg.gain.setValueAtTime(0.004, t); V.cg.gain.setTargetAtTime(0, t + 0.004, 0.008); } // starts: a click
          V.was = r;
          V.g.gain.setTargetAtTime((i === 3 ? (s.drive ? 0.018 : 0.009) : 0.007) * r, t, r > 0.02 ? 0.012 : 0.02); // quick on, quick off (the steering louder over the motor)
          V.o.frequency.setTargetAtTime(V.base * (0.9 + 0.5 * r), t, 0.02);
        });
      }
    };
  }

  function start(fig, canvas, gl, shade, flat, parts, upAxis, linkage, center, gfxMod, trackData) {
    var slider = fig.querySelector("input[type=range]"), stage = fig.querySelector(".model-stage");
    var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var UP = upAxis === "y" ? [0, 1, 0] : [0, 0, 1];
    // camera direction from the centre, as yaw (around the up axis) and pitch (above the ground)
    var dirOf = function (yaw, pitch) {
      var cp = Math.cos(pitch), sp = Math.sin(pitch);
      return upAxis === "y" ? [cp * Math.cos(yaw), sp, cp * Math.sin(yaw)] : [cp * Math.cos(yaw), cp * Math.sin(yaw), sp];
    };
    var home = { yaw: -0.85, pitch: 0.42 };
    if (fig.dataset.view) { // e.g. "-1,0.6,0.9": the direction from the model to the camera
      var v = norm(fig.dataset.view.split(",").map(Number));
      home = upAxis === "y" ? { yaw: Math.atan2(v[2], v[0]), pitch: Math.asin(v[1]) } : { yaw: Math.atan2(v[1], v[0]), pitch: Math.asin(v[2]) };
    }
    var turnSign = upAxis === "y" ? 1 : -1; // dragging right turns the model right with either up axis
    var canSpin = !reduced && fig.dataset.spin !== "off";
    var fitBox = !!fig.dataset.view; // models with a set starting view are framed by their box
    var yaw = home.yaw, pitch = home.pitch, spin = canSpin, visible = false, raf = 0;
    var t = +slider.value / +slider.max, cam = null, zoom = 1, hover = -1, picked = -1, showAll = false;
    // view: the camera view picked in the Views menu (null = the normal one); aim: a direction the
    // camera is turning to, until it gets there or someone drags
    var view = null, aim = null, CLEAR = 0.16;
    parts.forEach(function (p) { p.alpha = 1; });

    var offset = function (p) {
      if (p._t === t) return p._o; // worked out once per slider position, not for every use in a frame
      var o = [0, 0, 0];
      p.steps.forEach(function (s) {
        var k = ease((t - s.from) / (s.to - s.from || 1e-9));
        o[0] += s.move[0] * k; o[1] += s.move[1] * k; o[2] += s.move[2] * k;
      });
      p._t = t; p._o = o;
      return o;
    };

    /* ----- suspension and steering: two values, lift and steer (mm), that go into one solve per frame ----- */
    // Each toggle only drives its own value; the frame then solves the linkage once for both together.
    var LIM = linkage && linkage.LIMITS ? linkage.LIMITS : { lift: 6, steer: 6 };
    var motionVals = {
      lift: { on: false, v: 0, phase: 0, period: 2500, offFrom: 0, offAt: 0 },   // wheels up and down, 2.5 s loop
      steer: { on: false, v: 0, phase: 0, period: 2400, offFrom: 0, offAt: 0 },  // full left to full right, 2.4 s loop
      roll: { on: false, v: 0, offFrom: 0, offAt: 0 },  // Drive only: the left wheel this much higher, the right this much lower
      pitch: { on: false, v: 0, offFrom: 0, offAt: 0 }, // Drive only: the rear wheels this much higher than the front ones
      wingL: { on: false, v: 0, offFrom: 0, offAt: 0 }, // left front fins, right front fins and rear flap: how far
      wingR: { on: false, v: 0, offFrom: 0, offAt: 0 }, // each is from its position in the CAD file (0 to 1 is
      flap: { on: false, v: 0, offFrom: 0, offAt: 0 }   // least drag to most grip, see wing-motion.js)
    };
    /* ----- active wings: the Wings demo, and Drive ----- */
    var WINGS = ["wingL", "wingR", "flap"], wings = { on: false, clock: 0, from: [0, 0, 0] };
    // Wings demo: seconds for one stroke (least drag to most grip, or back), seconds held at each end,
    // and full sweeps (there and back) before the next pattern
    var WING_MOVE = 0.26, WING_HOLD = 0.08, WIGGLE_SWEEPS = 4, WING_CYCLE = 2 * (WING_MOVE + WING_HOLD);
    // the demo's patterns: where each of left fins, right fins and rear flap is in its sweep, in turns (0.5 = opposite):
    // all together, front left and right opposite, front against the rear, one after another
    var WIGGLES = [[0, 0, 0], [0, 0.5, 0], [0, 0, 0.5], [0, 1 / 3, 2 / 3]];
    var wiggle = function (u) { // 0 to 1 and back over one turn of u: held a moment at each end, then a quick snap across
      u -= Math.floor(u);
      var s = (u % 0.5) * 2, h = WING_HOLD / (WING_HOLD + WING_MOVE), k = s < h ? 0 : (s - h) / (1 - h);
      var e = k * k * k / (k * k * k + (1 - k) * (1 - k) * (1 - k)); // slow off the end, fast through the middle
      return u < 0.5 ? e : 1 - e;
    };
    var wingRest = linkage && linkage.WING_REST ? [linkage.WING_REST.front, linkage.WING_REST.front, linkage.WING_REST.flap] : [0, 0, 0];
    var moveWings = function (to, dt) { // eases the three wing positions towards their targets, like small servos
      WINGS.forEach(function (k, i) {
        var d = to[i] - wingRest[i] - motionVals[k].v, most = 5 * dt;
        motionVals[k].v += Math.max(-most, Math.min(most, d * Math.min(1, 9 * dt)));
      });
    };
    var solved = null, solvedKey = "0:0", lastNow = 0;
    /* ----- Drive: a lap of the circuit (or of a made-up track), worked out like a lap-time simulation ----- */
    // 1. The track: with the realistic graphics, the night circuit's centre line from track.json (made by
    //    _cad/make_track.py, with its racing line already solved: out-in-out with a late apex, inside the track
    //    less a margin for the car's width). Without it, a made-up track of straights and corners, with its
    //    racing line worked out here (the minimum curvature line).
    // 2. A speed plan like a lap-time simulation of a Formula 1 car at 1:10 scale (1 m/s real is 100 mm/s
    //    here): corner speed from the grip, which grows with speed (downforce), braking before corners, and
    //    acceleration out of them that fades with speed (engine power and drag) and with how hard the car is
    //    still cornering. On the circuit the plan is then scaled so one lap takes the circuit's lapTime (from
    //    track.json): speeds by k and accelerations by k squared keep its shape.
    // 3. While driving: the steering follows the curve of the path (wheelbase 300 mm), and the suspension
    //    follows the forces through a spring and damper: it dives under braking, squats under acceleration and
    //    rolls in corners, plus gentle rises and dips in the road surface.
    // Distances are mm, times seconds.
    var LAP_S = trackData && trackData.lapTime ? trackData.lapTime : 87;
    var RACE = (function () {
      var WB = 300, TD = trackData && trackData.cx && trackData.cx.length ? trackData : null;
      var boxSmooth = function (arr, r, passes) { // a few passes of a running average (wraps round the lap)
        var m = arr.length;
        for (var p = 0; p < passes; p++) {
          var out = new Float64Array(m);
          for (var i = 0; i < m; i++) { for (var j = -r, sum = 0; j <= r; j++) sum += arr[(i + j + m) % m]; out[i] = sum / (2 * r + 1); }
          arr = out;
        }
        return arr;
      };
      var fromTrack = function (D) {
        var N = D.cx.length, DS = D.DS, kc = Float64Array.from(D.kc), corners = [], inC = false, a0 = 0;
        // the corners, for the trackside cameras: each stretch that bends tighter than a 150 m radius (real size)
        for (var i = 0; i <= N; i++) {
          var on = i < N && Math.abs(kc[i]) > 1 / 15000;
          if (on && !inC) { inC = true; a0 = i; }
          if (!on && inC) {
            inC = false;
            if ((i - a0) * DS < 1500) continue;
            var apex = a0, sum = 0;
            for (var j = a0; j < i; j++) { sum += kc[j]; if (Math.abs(kc[j]) > Math.abs(kc[apex])) apex = j; }
            corners.push({ a: a0 * DS, b: i * DS, apex: apex * DS, side: sum > 0 ? 1 : -1 });
          }
        }
        return { DS: DS, N: N, kc: kc, cx: D.cx, cz: D.cz, th: D.th, turn: D.turn, n: Float64Array.from(D.n), y: D.ry || D.cy,
          bank: D.bank || null, hl: D.hl, hr: D.hr, HALF: 700, corners: corners };
      };
      var madeUp = function () {
        var DS = 20, LINE = 195;
        // [straight, length] or [corner, curvature (+ right), ease-in/out length, arc length]. The tightest
        // corner (the hairpin) is sized so the car just reaches full lock on its racing line. The circuit
        // closes: the corners add up to one full turn and it ends where it starts (the arcs of the hairpin,
        // turn 5 and the long sweeper, and the straight before the last chicane, were solved for that).
        var plan = [["S", 2400], ["C", 1 / 790, 450, 1880], ["S", 900], ["C", -1 / 1100, 350, 500], ["C", 1 / 950, 350, 450],
          ["C", -1 / 1200, 350, 400], ["S", 3200], ["C", 1 / 1000, 450, 1460], ["C", -1 / 950, 450, 650], ["S", 1300],
          ["C", 1 / 1300, 550, 2340], ["S", 1000], ["C", 1 / 1800, 450, 1200], ["S", 2100], ["C", -1 / 850, 300, 250],
          ["C", 1 / 850, 300, 250], ["S", 2960]];
        var kc = [], corners = [];
        plan.forEach(function (seg) { // curvature every DS mm (+ turns right)
          if (seg[0] === "S") { for (var i = 0; i < seg[1] / DS; i++) kc.push(0); return; }
          var k = seg[1], tr = seg[2] / DS, arc = seg[3] / DS, a = kc.length * DS;
          for (i = 0; i < tr; i++) kc.push(k * (i + 0.5) / tr);
          for (i = 0; i < arc; i++) kc.push(k);
          for (i = 0; i < tr; i++) kc.push(k * (1 - (i + 0.5) / tr));
          corners.push({ a: a, b: kc.length * DS, side: k > 0 ? 1 : -1, turn: Math.abs(k) * (seg[3] + seg[2]) });
        });
        while (kc.length % (2400 / DS)) kc.push(0); // a whole number of the track's 2400 mm patterns
        var N = kc.length, L = N * DS;
        kc = boxSmooth(kc, 5, 3); // round off where each corner's radius starts and stops changing
        // the centre line on the ground ("world": X, Z in mm, heading th, + = turning right), for the full
        // 3D track: the heading adds up the curvature; the last few mm of rounding error are spread round
        // the lap so it closes exactly
        var cx = new Float64Array(N), cz = new Float64Array(N), cth = new Float64Array(N), turn = 0;
        for (var i = 0; i < N; i++) turn += kc[i] * DS;
        var fix = (turn - 2 * Math.PI) / N, th = 0, x = 0, z = 0;
        for (i = 0; i < N; i++) {
          cth[i] = th; cx[i] = x; cz[i] = z;
          var dth = kc[i] * DS - fix, tm = th + dth / 2;
          x -= Math.cos(tm) * DS; z -= Math.sin(tm) * DS; th += dth;
        }
        for (i = 0; i < N; i++) { cx[i] -= x * i / N; cz[i] -= z * i / N; }
        // Racing line: the "minimum curvature" line that lap-time tools start from. Inside the room
        // the driver allows themself (left of the centre line is +), find the path that bends as little
        // as possible. It turns in from the outside, clips the inside and runs out wide, and between
        // corners it is a dead straight line, so there is no steering on the straights and one smooth
        // build-up and release of steering per corner. How much of the width is used changes from
        // corner to corner: [turn-in, apex, exit] distance from the edge, so some apexes clip the kerb
        // and some stay off it.
        var MARGIN = [[40, 10, 0], [70, 45, 15], [25, 0, 10], [55, 30, 0], [35, 60, 20], [60, 20, 5], [45, 35, 0], [30, 15, 25]];
        var solveLine = function (H, start) { // projected Gauss-Seidel on points H mm apart
          var M = L / H, f = H / DS, hi = new Float64Array(M), lo = new Float64Array(M), kh = new Float64Array(M), x = new Float64Array(M);
          for (var i = 0; i < M; i++) {
            hi[i] = LINE; lo[i] = -LINE;
            for (var j = 0; j < f; j++) kh[i] += kc[(i * f + j - Math.floor(f / 2) + N) % N] / f;
            if (start) { var q = i * start.length / M, i0 = Math.floor(q), t = q - i0; x[i] = start[i0] * (1 - t) + start[(i0 + 1) % start.length] * t; }
          }
          corners.forEach(function (c, ci) {
            var m = MARGIN[ci % MARGIN.length], mid = (c.a + c.b) / 2, reach = 0.6 * (c.b - c.a) + 300;
            for (var sx = Math.ceil((c.a - reach) / H) * H; sx < c.b + reach; sx += H) {
              var k = ((sx / H) % M + M) % M, inside = sx > c.a && sx < c.b, out = LINE - (sx < mid ? m[0] : m[2]);
              if (c.side > 0) { hi[k] = Math.min(hi[k], out); if (inside) lo[k] = Math.max(lo[k], m[1] - LINE); }
              else { lo[k] = Math.max(lo[k], -out); if (inside) hi[k] = Math.min(hi[k], LINE - m[1]); }
            }
          });
          // blend the margins in and out gradually: a step in the room allowed would put a kink in the line
          var r = Math.max(1, Math.round(250 / H));
          hi = boxSmooth(hi, r, 3); lo = boxSmooth(lo, r, 3);
          // path curvature (+ right) is about kc - n''; minimise its sum of squares, one point at a time
          var c = function (k) { k = (k + M) % M; return kh[k] - (x[(k + 1) % M] - 2 * x[k] + x[(k - 1 + M) % M]) / (H * H); };
          for (var sweep = 0; sweep < 2500; sweep++) for (i = 0; i < M; i++) {
            var d = (c(i - 1) + c(i + 1) - 2 * c(i)) * H * H / 6;
            x[i] = Math.max(lo[i], Math.min(hi[i], x[i] + 1.7 * d));
          }
          return x;
        };
        var coarse = solveLine(100, solveLine(200, solveLine(400, null))), MC = coarse.length;
        var n = new Float64Array(N);
        for (i = 0; i < N; i++) { // Catmull-Rom between the 100 mm points
          var q = i * MC / N, i0 = Math.floor(q), t = q - i0, p0 = coarse[(i0 - 1 + MC) % MC], p1 = coarse[i0 % MC], p2 = coarse[(i0 + 1) % MC], p3 = coarse[(i0 + 2) % MC];
          n[i] = p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
        }
        n = boxSmooth(n, 12, 3); // round it off (about 500 mm); a straight diagonal stays exactly straight
        return { DS: DS, N: N, kc: kc, cx: cx, cz: cz, th: cth, turn: 2 * Math.PI, n: n, y: null, bank: null, hl: null, hr: null, HALF: 330, corners: corners };
      };
      var T = TD ? fromTrack(TD) : madeUp();
      var DS = T.DS, N = T.N, L = N * DS, kc = T.kc, n = T.n, cth = T.th, i, j;
      var at = function (i) { return (i + N) % N; };
      var kp = new Float64Array(N), phi = new Float64Array(N), step = new Float64Array(N);
      // The path offset n from a centre line of curvature kc: it moves (1 + n kc) along and n' across
      // for each mm of centre line, so its heading against the centre line is atan2(n', 1 + n kc) and
      // its curvature (+ right) is (kc - d(heading)/ds) / (distance moved per mm).
      var rel = new Float64Array(N), sp = new Float64Array(N);
      for (i = 0; i < N; i++) {
        var a = 1 + n[i] * kc[i], b = (n[at(i + 1)] - n[at(i - 1)]) / (2 * DS);
        rel[i] = Math.atan2(b, a); sp[i] = Math.hypot(a, b);
      }
      for (i = 0; i < N; i++) {
        kp[i] = (kc[i] - (rel[at(i + 1)] - rel[at(i - 1)]) / (2 * DS)) / sp[i];
        phi[i] = -rel[i];          // the car's heading against the centre line's (+ = right)
        step[i] = sp[i] * DS;      // path length to the next point
      }
      kp = boxSmooth(kp, Math.max(1, Math.round(200 / DS)), 3); // about 30 cm either side: no twitch from the finite differences
      // the car (mm/s^2 at 1:10): grip 1.8 g plus downforce (about 5 g at 290 km/h), braking 2.5 g plus
      // downforce, drive 1.3 g fading with speed, top speed 330 km/h. The made-up track keeps the slower
      // show-car numbers.
      var PH = TD ? { A0: 1760, A1: 4.9e-5, B0: 2500, B1: 5.5e-5, C0: 1300, VMAX: 9170 }
        : { A0: 430 * 1.69, A1: 0, B0: 700 * 1.69, B1: 0, C0: 330 * 1.69, VMAX: 1150 * 1.3 };
      var latMax = function (s) { return PH.A0 + PH.A1 * s * s; }, brakeMax = function (s) { return PH.B0 + PH.B1 * s * s; };
      var accMax = function (s) { var r = s / PH.VMAX; return PH.C0 * Math.max(0.05, 1 - 0.85 * r * r); };
      // speed plan: the grip limit in corners, then acceleration (forwards) and braking (backwards), twice round
      var v = new Float64Array(N), lapTime = 0;
      var plan = function () {
        for (i = 0; i < N; i++) { var k = Math.abs(kp[i]); v[i] = k <= PH.A1 ? PH.VMAX : Math.min(PH.VMAX, Math.sqrt(PH.A0 / (k - PH.A1))); }
        for (var pass = 0; pass < 2; pass++) {
          for (i = 0; i < N; i++) { // less drive left while the tires are busy cornering
            j = at(i - 1); var lat = v[j] * v[j] * Math.abs(kp[j]) / latMax(v[j]);
            v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * accMax(v[j]) * Math.sqrt(Math.max(0, 1 - lat * lat)) * step[j]));
          }
          for (i = N - 1; i >= 0; i--) { j = at(i + 1); v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * brakeMax(v[j]) * step[i])); }
        }
        lapTime = 0; for (i = 0; i < N; i++) lapTime += step[i] / v[i];
      };
      plan();
      var planned = lapTime;
      if (TD) { var kk = lapTime / LAP_S; PH.A0 *= kk * kk; PH.B0 *= kk * kk; PH.C0 *= kk * kk; PH.VMAX *= kk; plan(); }
      // how hard the car brakes at each point (0 to 1), for the tire marks in the braking zones
      var brake = new Float32Array(N);
      for (i = 0; i < N; i++) { j = at(i + 1); var dec = (v[i] * v[i] - v[j] * v[j]) / (2 * step[i]); brake[i] = Math.max(0, Math.min(1, (dec / brakeMax(v[i]) - 0.6) / 0.35)); }
      // front wheel angle that makes the front axle follow the path exactly (kinematic bicycle:
      // sin(angle) = wheelbase x curvature of the front axle's path); about 30 degrees at full lock
      var delta = new Float64Array(N);
      for (i = 0; i < N; i++) delta[i] = Math.asin(Math.max(-Math.sin(0.52), Math.min(Math.sin(0.52), WB * kp[i])));
      var lerp = function (arr, sc) { var x = ((sc % L) + L) % L / DS, i0 = Math.floor(x), f = x - i0; return arr[i0 % N] * (1 - f) + arr[(i0 + 1) % N] * f; };
      return { DS: DS, HALF: T.HALF, L: L, WB: WB, lapTime: lapTime, planned: planned, kc: kc, n: n, kp: kp, v: v, brake: brake,
        cx: T.cx, cz: T.cz, th: cth, corners: T.corners, latMax: latMax, brakeMax: brakeMax, accMax: accMax, physics: PH,
        // where the centre line is at sc: position on the ground, height (of the road under the racing line) and heading
        pose: function (sc) {
          var q = ((sc % L) + L) % L / DS, i0 = Math.floor(q) % N, f = q - Math.floor(q), i1 = (i0 + 1) % N, t1 = cth[i1] + (i1 === 0 ? T.turn : 0);
          return { x: T.cx[i0] * (1 - f) + T.cx[i1] * f, z: T.cz[i0] * (1 - f) + T.cz[i1] * f, th: cth[i0] * (1 - f) + t1 * f, y: T.y ? T.y[i0] * (1 - f) + T.y[i1] * f : 0 };
        },
        height: function (sc) { return T.y ? lerp(T.y, sc) : 0; },
        slope: function (sc) { return T.y ? (lerp(T.y, sc + 200) - lerp(T.y, sc - 200)) / 400 : 0; }, // + = uphill ahead
        bankAt: function (sc) { return T.bank ? lerp(T.bank, sc) : 0; },                          // + = left side higher
        halfAt: function (sc, side) { var h = side > 0 ? T.hl : T.hr; return h ? lerp(h, sc) : T.HALF; }, // room to the edge
        curv: function (sc) { return lerp(kc, sc); },
        at: function (sc) { return { n: lerp(n, sc), kp: lerp(kp, sc), phi: lerp(phi, sc), step: lerp(step, sc), v: lerp(v, sc), kc: lerp(kc, sc), delta: lerp(delta, sc) }; } };
    })();
    var clampTo = function (x, m) { return Math.max(-m, Math.min(m, x)); };
    // the car waits in pole position on the starting grid (track.json's first grid slot), or just past the line
    var drive = { on: false, startAt: 0, from: { lift: 0, steer: 0, roll: 0, pitch: 0 }, sc: trackData && trackData.grid ? trackData.grid[0][0] : 600, v: 0, ax: 0,
      lift: 0, liftV: 0, rear: 0, rearV: 0, roll: 0, rollV: 0, steer: 0 };
    var driveStep = function (dt) { // one small step of the car along the lap (dt in seconds)
      var R = RACE, here = R.at(drive.sc), v0 = drive.v;
      var lat = v0 * v0 * Math.abs(here.kp) / R.latMax(v0), acc = R.accMax(v0) * Math.sqrt(Math.max(0, 1 - lat * lat));
      drive.v = drive.v < here.v ? Math.min(here.v, drive.v + acc * dt) : here.v;
      drive.ax += ((drive.v - v0) / dt - drive.ax) * Math.min(1, dt / 0.08);
      drive.sc = (drive.sc + drive.v * dt * R.DS / here.step) % R.L;
      var ay = drive.v * drive.v * here.kp;
      // steering: exactly the wheel angle that follows the path, no lag, so the tires never look like they slide
      var steerT = clampTo(here.delta / 0.52 * LIM.steer, LIM.steer);
      drive.steer += (steerT - drive.steer) * Math.min(1, dt / 0.05); // a hand on the wheel: smooth, a few hundredths of a second behind
      // the body on its springs: nose down braking, up accelerating, rolling to the outside in corners
      // (targets in mm of wheel travel: up to 4.5 mm of dive under full braking, 4.5 mm of roll at the grip limit)
      var w = 2 * Math.PI * 1.8, z = 0.6;
      var liftT = Math.max(-2.5, Math.min(4.5, -drive.ax / R.brakeMax(drive.v) * 4.5)), rollT = clampTo(ay / R.latMax(drive.v) * 4.5, 4.8);
      drive.liftV += (w * w * (liftT - drive.lift) - 2 * z * w * drive.liftV) * dt; drive.lift += drive.liftV * dt;
      // the rear does the opposite: it rises under braking and squats under acceleration
      var rearT = Math.max(-3.5, Math.min(3, drive.ax / R.brakeMax(drive.v) * 4));
      drive.rearV += (w * w * (rearT - drive.rear) - 2 * z * w * drive.rearV) * dt; drive.rear += drive.rearV * dt;
      drive.rollV += (w * w * (rollT - drive.roll) - 2 * z * w * drive.rollV) * dt; drive.roll += drive.rollV * dt;
      wheelSpin.angle = (wheelSpin.angle + drive.v * dt / 32) % (182 * Math.PI); // 32 mm tire radius: rolls, never slides (91 turns: the gears are back at their start too)
    };
    // the road under each wheel: gentle rises and dips (a few metres long, real size), never a fast shake
    var roadAt = function (sc, ph) { return 0.5 * Math.sin(sc * 0.0021 + ph) + 0.25 * Math.sin(sc * 0.0047 + 1.9 * ph); };
    var driveBumps = function () {
      var l = roadAt(drive.sc, 0), r = roadAt(drive.sc, 2.1);
      return { lift: (l + r) / 2, roll: (l - r) / 2 };
    };
    var rearBump = function () { return roadAt(drive.sc - RACE.WB, 1); }; // the same road, one wheelbase later
    // The most the wheels can rise (mm) before the lowest point of the body touches the ground, for a given
    // pitch and roll: in the car's frame the ground is at track.y + lift + fore (x - track.x) + side z (the
    // same tilt carPose and drawTrack give it). Suspension, Drive and the lift slider stop there.
    var bodyLow = [];
    parts.forEach(function (p) { if (!p.motion && !p.wheel && p.kind !== "tire" && p.low) p.low.forEach(function (q) { bodyLow.push(q); }); });
    var liftMax = function (pi, ro) {
      if (!track || !bodyLow.length) return Infinity;
      var rear = axles["rear-left"], fore = rear ? pi / (rear.at[0] - axles.left.at[0]) : 0, side = ro / track.track, best = Infinity;
      bodyLow.forEach(function (q) { best = Math.min(best, q[1] - 0.6 - track.y - fore * (q[0] - track.x) - side * q[2]); });
      return best;
    };
    var advanceMotion = function (now) { // moves lift and steer along; true while either is still changing
      // up to a quarter second a frame, so the lap still takes 1:27 on a slow phone (Drive steps in 8 ms pieces)
      var dt = Math.min(250, lastNow ? now - lastNow : 0), busy = false; lastNow = now;
      if (wheelSpin.stop) { // rolling to a stop at a whole turn, so the wheels end exactly where they started
        var st = wheelSpin.stop, q2 = (now - st.at) / st.ms;
        if (q2 >= 1) { wheelSpin.angle = 0; wheelSpin.stop = null; }
        else { wheelSpin.angle = st.from + (st.to - st.from) * q2 * (2 - q2); busy = true; }
      }
      if (drive.on && !reduced) { // blends in from wherever the wheels are over half a second
        for (var left = dt / 1000; left > 1e-6; left -= 0.008) driveStep(Math.min(0.008, left));
        var mix = ease((now - drive.startAt) / 500), b = driveBumps();
        var p = { lift: clampTo(drive.lift + b.lift, LIM.lift), steer: drive.steer, roll: clampTo(drive.roll + b.roll, 5) };
        p.pitch = clampTo(drive.rear + rearBump(), LIM.lift) - p.lift;
        var rearAt = p.lift + p.pitch; // the ground can't come up through the body: the front stops at first contact
        for (var it = 0; it < 2; it++) { var most = liftMax(p.pitch, p.roll); if (p.lift > most) { p.lift = most; p.pitch = rearAt - p.lift; } }
        motionVals.lift.v = drive.from.lift + (p.lift - drive.from.lift) * mix;
        motionVals.steer.v = drive.from.steer + (p.steer - drive.from.steer) * mix;
        motionVals.roll.v = drive.from.roll + (p.roll - drive.from.roll) * mix;
        motionVals.pitch.v = drive.from.pitch + (p.pitch - drive.from.pitch) * mix;
        if (hasWings) { // the wings follow the braking and how hard the car is cornering right now
          var brake = -drive.ax / RACE.brakeMax(drive.v), corner = drive.v * drive.v * RACE.at(drive.sc).kp / RACE.latMax(drive.v), w = linkage.wingTargets(brake, corner);
          moveWings([w.left, w.right, w.flap], dt / 1000);
        }
        return true;
      }
      if (wings.on && !reduced) { // the demo: the wings snap up and down through their full range, in a few
        wings.clock += dt / 1000;   // patterns that blend into each other over half a second
        var nW = WIGGLES.length, perPattern = WIGGLE_SWEEPS * WING_CYCLE, slot = Math.floor(wings.clock / perPattern);
        var cur = WIGGLES[slot % nW], prev = WIGGLES[(slot + nW - 1) % nW];
        var blend = slot === 0 ? 1 : ease((wings.clock - slot * perPattern) / 0.5), mixIn = ease(wings.clock / 0.3);
        WINGS.forEach(function (k, i) {
          var d = ((cur[i] - prev[i]) % 1 + 1.5) % 1 - 0.5, ph = prev[i] + d * blend; // the short way round
          var to = wiggle(wings.clock / WING_CYCLE + ph) - wingRest[i];
          motionVals[k].v = wings.from[i] + (to - wings.from[i]) * mixIn;
        });
        busy = true;
      }
      ["lift", "steer", "roll", "pitch"].concat(WINGS).forEach(function (k, i) {
        var s = motionVals[k];
        if (reduced || (i > 3 && wings.on)) return; // set by the small sliders instead, or by the demo
        if (s.on) { s.phase += dt * 2 * Math.PI / s.period; s.v = LIM[k] * Math.sin(s.phase); if (k === "lift") s.v = Math.min(s.v, liftMax(0, 0)); busy = true; }
        else if (s.v !== 0) {                       // easing back to 0 in half a second
          var q = (now - s.offAt) / 500;
          s.v = q >= 1 ? 0 : s.offFrom * (1 - ease(q)); busy = true;
        }
      });
      return busy;
    };
    // the linkage matrices for the current lift and steer (none at all when both are 0)
    var solve = function () {
      var L = motionVals.lift.v, S = motionVals.steer.v, Ro = motionVals.roll.v, Pi = motionVals.pitch.v,
        W = WINGS.map(function (k) { return motionVals[k].v; }), key = [L, S, Ro, Pi].concat(W).join(":");
      var lim = function (x) { return Math.max(-LIM.lift, Math.min(LIM.lift, x)); };
      if (key !== solvedKey) {
        solvedKey = key; solved = !linkage || (!L && !S && !Ro && !Pi && !W[0] && !W[1] && !W[2]) ? null : linkage.solveFront(lim(L + Ro), S, lim(L - Ro));
        if (solved && linkage.solveRear) { // the rear groups go in next to the front ones (rearHub, rearUpperArm ...)
          var rear = linkage.solveRear(lim(rearLift("left")), lim(rearLift("right")));
          ["left", "right"].forEach(function (s) { for (var g in rear[s]) solved[s][g] = rear[s][g]; });
        }
        if (solved && hasWings) {
          var wing = linkage.solveWings(W[0] + wingRest[0], W[1] + wingRest[1], W[2] + wingRest[2]);
          ["left", "right", "center"].forEach(function (s) { for (var g in wing[s]) solved[s][g] = wing[s][g]; });
        }
      }
      return solved;
    };
    // a part's matrix: translate(offset - c) * M * translate(c), or just its offset
    // wheel spin: one angle for all wheels, each turning about its own axle (in STEP coordinates)
    // The rear wheels (motions starting with "rear", worked out by solveRear in rear-motion.js) move with
    // the front ones for the Suspension button, and on their own while driving. The driveshafts, the
    // differential and the gears turn with them, each about its own axis (REAR_SPIN in rear-motion.js).
    var hasWings = !!(linkage && linkage.solveWings) && parts.some(function (p) { return p.motion === "wingTop"; });
    var turning = linkage && linkage.REAR_SPIN || {};
    var axles = {}, axleOf = function (p) { return turning[p.motion] ? p.motion + "-" + p.side : (/^rear/.test(p.motion) ? "rear-" : "") + p.side; };
    parts.forEach(function (p) { if (p.axle) axles[axleOf(p)] = p.axle; });
    Object.keys(turning).forEach(function (k) {
      var q = turning[k], a = q.at, x = q.axis;
      axles[k + "-left"] = { at: a, axis: x, turns: q.turns };
      axles[k + "-right"] = { at: [a[0], a[1], -a[2]], axis: [-x[0], -x[1], x[2]], turns: q.turns }; // mirrored, turning the same way
    });
    var rearLift = function (side) { // mm; roll is scaled by the track width, so all four tires sit on one flat ground
      var a = axles["rear-" + side], f = axles.left, Ro = motionVals.roll.v;
      return motionVals.lift.v + motionVals.pitch.v + (a && f ? Ro * a.at[2] / f.at[2] : 0);
    };
    var wheelSpin = { angle: 0, stop: null }, spinKey = null, spinMats = {};
    var spinMatrix = function (side) { // rotation by wheelSpin.angle about that side's axle
      if (spinKey !== wheelSpin.angle) { spinKey = wheelSpin.angle; spinMats = {}; }
      if (spinMats[side]) return spinMats[side];
      var A = axles[side], a = A.axis, q = A.at, ang = wheelSpin.angle * (A.turns || 1), cs = Math.cos(ang), sn = Math.sin(ang), t = 1 - cs;
      var R = [t * a[0] * a[0] + cs, t * a[0] * a[1] + sn * a[2], t * a[0] * a[2] - sn * a[1], 0,
        t * a[0] * a[1] - sn * a[2], t * a[1] * a[1] + cs, t * a[1] * a[2] + sn * a[0], 0,
        t * a[0] * a[2] + sn * a[1], t * a[1] * a[2] - sn * a[0], t * a[2] * a[2] + cs, 0, 0, 0, 0, 1];
      for (var k = 0; k < 3; k++) R[12 + k] = q[k] - (R[k] * q[0] + R[4 + k] * q[1] + R[8 + k] * q[2]);
      return (spinMats[side] = R);
    };
    var partMatrix = function (p) {
      var o = offset(p), sol = p.motion ? solve() : null, M = null;
      if (sol) M = sol.center[p.motion] || (p.side === "right" ? sol.right : sol.left)[p.motion] || null;
      var m = p._m || (p._m = new Float32Array(16));
      var spinning = (p.wheel || turning[p.motion]) && wheelSpin.angle !== 0 && axles[axleOf(p)];
      if (!M && !spinning) { m.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, o[0], o[1], o[2], 1]); return m; }
      var e = M ? M.elements : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], c = center;
      if (spinning) e = mul(e, spinMatrix(axleOf(p))); // spin first, then the knuckle carries the wheel
      for (var i = 0; i < 12; i++) m[i] = (i % 4 === 3) ? 0 : e[i];
      m[12] = e[0] * c[0] + e[4] * c[1] + e[8] * c[2] + e[12] - c[0] + o[0];
      m[13] = e[1] * c[0] + e[5] * c[1] + e[9] * c[2] + e[13] - c[1] + o[1];
      m[14] = e[2] * c[0] + e[6] * c[1] + e[10] * c[2] + e[14] - c[2] + o[2];
      m[15] = 1;
      return m;
    };
    // framing: fit the assembly as it is right now, so the view widens as it explodes
    var goalKey = "", goalVal = null;
    // with moving suspension and steering, keep room round the assembled model for the wheels to
    // steer and move (about 150 x 75 x 250 mm, X Y Z), as the corners of that box
    var room = [];
    if (linkage) for (var ri = 0; ri < 8; ri++) room.push([ri & 1 ? 75 : -75, ri & 2 ? 37.5 : -37.5, ri & 4 ? 125 : -125]);
    var goal = function () { // the framing only changes with the slider, the canvas shape or the view, so keep it
      var key = t + ":" + canvas.width + "x" + canvas.height + ":" + (view ? view.id : "");
      if (key !== goalKey) { goalKey = key; goalVal = view ? fitView(view) : fit(); }
      return goalVal;
    };
    // a camera view (Views menu): orbit round the middle of the view's own parts, close enough to fill
    // the screen with them (each part's box, moved with the slider like everything else)
    var fitView = function (V) {
      var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      parts.forEach(function (p) {
        if (!V.focus(p)) return;
        var o = offset(p);
        for (var k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.lo[k] + o[k]); hi[k] = Math.max(hi[k], p.hi[k] + o[k]); }
      });
      if (lo[0] > hi[0]) return fit();
      var r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2, aspect = canvas.width / canvas.height || 1.6;
      var half = Math.min(FOV / 2, Math.atan(Math.tan(FOV / 2) * aspect));
      return { c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], d: r / Math.sin(half) * V.fill };
    };
    var fit = function () {
      var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      parts.forEach(function (p) {
        var o = offset(p);
        for (var k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.lo[k] + o[k]); hi[k] = Math.max(hi[k], p.hi[k] + o[k]); }
      });
      var c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      var aspect = canvas.width / canvas.height || 1.6;
      if (!fitBox) { // older models: fit a sphere round the parts, so the slow spin never changes the zoom
        var r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2, half = Math.min(FOV / 2, Math.atan(Math.tan(FOV / 2) * aspect));
        return { c: c, d: r / Math.sin(half) * 0.86 };
      }
      // fit the box itself as seen from the starting direction (a long exploded layout fills the view
      // better than with a sphere); turning the model keeps this distance, so it doesn't pump in and out
      // (each part's own box corners, not the whole layout's, since an exploded layout is mostly air)
      var ty = Math.tan(FOV / 2), tx = ty * aspect;
      if (canSpin) {
        // a spinning model turns round the middle of its box: back off far enough that every part
        // fits at every angle of the turn, so the zoom stays steady while it spins
        // (each part as a ball round its box, checked at 12 angles: cheap enough to redo every frame
        // while the slider moves, even with 159 parts on a phone)
        var far = 0, balls = parts.map(function (p) {
          var o = offset(p);
          return [(p.lo[0] + p.hi[0]) / 2 + o[0] - c[0], (p.lo[1] + p.hi[1]) / 2 + o[1] - c[1], (p.lo[2] + p.hi[2]) / 2 + o[2] - c[2],
            Math.hypot(p.hi[0] - p.lo[0], p.hi[1] - p.lo[1], p.hi[2] - p.lo[2]) / 2];
        });
        room.forEach(function (q) { balls.push([q[0] - c[0], q[1] - c[1], q[2] - c[2], 0]); });
        for (var a = 0; a < 12; a++) {
          var dv = dirOf(home.yaw + a * Math.PI / 6, home.pitch), rv = norm(cross(UP, dv)), uv = cross(dv, rv);
          balls.forEach(function (q) {
            var z = dot(q, dv) + q[3]; far = Math.max(far, z + (Math.abs(dot(q, rv)) + q[3]) / tx, z + (Math.abs(dot(q, uv)) + q[3]) / ty);
          });
        }
        return { c: c, d: far * 0.98 };
      }
      var dir = dirOf(home.yaw, home.pitch), rt = norm(cross(UP, dir)), upv = cross(dir, rt);
      var pts = [], x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      var add = function (q) {
        var sx = dot(q, rt), sy = dot(q, upv);
        pts.push([sx, sy, dot(q, dir)]);
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      };
      parts.forEach(function (p) {
        var o = offset(p);
        for (var i = 0; i < 8; i++) add([(i & 1 ? p.hi : p.lo)[0] + o[0], (i & 2 ? p.hi : p.lo)[1] + o[1], (i & 4 ? p.hi : p.lo)[2] + o[2]]);
      });
      room.forEach(add);
      // aim at the middle of what is on screen, then back off until every corner fits
      var mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = dot(c, dir), d = 0;
      pts.forEach(function (q) {
        var z = q[2] - mz;
        d = Math.max(d, z + Math.abs(q[0] - mx) / tx, z + Math.abs(q[1] - my) / ty);
      });
      return { c: [rt[0] * mx + upv[0] * my + dir[0] * mz, rt[1] * mx + upv[1] * my + dir[1] * mz, rt[2] * mx + upv[2] * my + dir[2] * mz], d: d * 1.1 };
    };

    /* ----- the track under the car while Drive plays ----- */
    // The car stays still and the track moves under it: the strip is the part of the lap's track
    // around the car, placed so the car sits on its racing line at its heading, and it rises,
    // falls and tilts with the suspension.
    var track = null;
    if (linkage && axles.left && axles.right) {
      try {
        var tp = program(gl, TVS, TFS);
        tp.aTrk = gl.getAttribLocation(tp.p, "aTrk");
        var tireBottom = 1e9;
        parts.forEach(function (p) { if (p.kind === "tire") tireBottom = Math.min(tireBottom, p.lo[1]); });
        track = { prog: tp, buf: gl.createBuffer(), fade: 0, N: 90, REACH: 900, HALF: RACE.HALF,
          y: tireBottom - 0.3, x: axles.left.at[0] - center[0], track: axles.left.at[2] - center[2] };
        track.data = new Float32Array((track.N + 1) * 2 * 7);
      } catch (e) { track = null; }
    }
    function updateTrack(dt) { // whether the track is showing (it fades in and out with Drive)
      var to = drive.on ? 1 : 0;
      if (track.fade !== to) track.fade = Math.max(0, Math.min(1, track.fade + (to ? 1 : -1) * dt / 400));
      return track.fade > 0;
    }
    function drawTrack() {
      var T = track, d = T.data, N = T.N, ds = 2 * T.REACH / N, sc = drive.sc, here = RACE.at(sc);
      var base = Math.floor((sc - T.REACH) / 2400) * 2400; // keeps the pattern numbers small, a whole number of patterns
      // walk forward and backward along the centre line from beside the car (heading 0 = the car's, + = right)
      // the body points a little inside the front axle's path, by the wheel angle, so the steered front
      // tires point exactly along the way the track moves under them
      var pts = new Array(N + 1), mid = N / 2, th0 = here.delta - here.phi;
      pts[mid] = { x: T.x + Math.sin(th0) * here.n, z: -Math.cos(th0) * here.n, th: th0, k: RACE.curv(sc) };
      [1, -1].forEach(function (dir) {
        for (var i = mid + dir; i >= 0 && i <= N; i += dir) {
          var prev = pts[i - dir], k = RACE.curv(sc + (i - mid) * ds), th = prev.th + dir * ds * (prev.k + k) / 2, tm = (prev.th + th) / 2;
          pts[i] = { x: prev.x - dir * ds * Math.cos(tm), z: prev.z - dir * ds * Math.sin(tm), th: th, k: k };
        }
      });
      for (var i = 0, o = 0; i <= N; i++) {
        var P = pts[i], s = (i - mid) * ds, nx = -Math.sin(P.th), nz = Math.cos(P.th); // left of the heading
        var kerb = Math.max(0, Math.min(1, (Math.abs(P.k) - 1 / 1700) / (1 / 1200 - 1 / 1700)));
        var end = Math.max(0, Math.min(1, (T.REACH - Math.abs(s)) / 300));
        for (var side = 1; side >= -1; side -= 2) {
          d[o++] = P.x + nx * T.HALF * side; d[o++] = T.y; d[o++] = P.z + nz * T.HALF * side;
          d[o++] = sc + s - base; d[o++] = T.HALF * side; d[o++] = kerb; d[o++] = end;
        }
      }
      // the ground follows the wheels: up and down with lift, tilted sideways with roll (left wheel up by
      // roll) and front to back with pitch, so it touches all four tires
      var L = motionVals.lift.v, rear = axles["rear-left"];
      var side = motionVals.roll.v / T.track, fore = rear ? motionVals.pitch.v / (rear.at[0] - axles.left.at[0]) : 0;
      var M = new Float32Array([1, fore, 0, 0, 0, 1, 0, 0, 0, side, 1, 0, 0, L - T.x * fore, 0, 1]);
      gl.useProgram(T.prog.p);
      gl.uniformMatrix4fv(T.prog.u.uVP, false, vp); gl.uniformMatrix4fv(T.prog.u.uM, false, M);
      gl.uniform1f(T.prog.u.uFade, T.fade * Math.max(0, 1 - t * 3)); gl.uniform1f(T.prog.u.uHalf, T.HALF);
      gl.bindBuffer(gl.ARRAY_BUFFER, T.buf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(T.prog.aPos); gl.enableVertexAttribArray(T.prog.aTrk);
      gl.vertexAttribPointer(T.prog.aPos, 3, gl.FLOAT, false, 28, 0); gl.vertexAttribPointer(T.prog.aTrk, 4, gl.FLOAT, false, 28, 12);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, (N + 1) * 2);
      gl.depthMask(true); gl.disable(gl.BLEND); gl.disableVertexAttribArray(T.prog.aTrk);
    }

    /* ----- realistic graphics (car-graphics.js): the circuit at night, the cameras and the lens ----- */
    // The car stays still and the world moves round it: env (from carPose) turns world coordinates (the
    // circuit's) into the car's, with the car on its racing line at its heading, the road's slope and tilt
    // taken out, and the ground tilted with the suspension exactly like the old track strip, so the tires
    // always touch it.
    // Cameras: Orbit (drag round the car), Trackside (fixed cameras round the circuit, the nearest one
    // follows the car) and Cockpit (from the driver's seat; drag to look round).
    // Lens: always a digital camera, set automatically: the aperture by the shot (wide open on the long
    // trackside lens, closed down in the cockpit so the car stays sharp). No motion blur. It focuses on the
    // car, or on a tapped part.
    var lastKey = "", gfx = null, pose = null, camMode = "orbit", look = { yaw: 0, pitch: -0.16 }, tside = { i: -1 };
    var lens = { fstop: 5.6, shutter: 1 / 250 };
    var autoLens = function () {
      lens.fstop = camMode === "cockpit" ? 8 : camMode === "trackside" ? 2.8 : 5.6;
      lens.shutter = 0; // no motion blur: it smeared on slower devices
      return lens;
    };
    var cockpitEye = null, sideCams = [], carCentre = [0, 0, 0];
    if (gfxMod && typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext && track) {
      try {
        gfx = gfxMod.createGraphics(gl, { track: trackData, race: { brake: RACE.brake }, onChange: function () { request(); } });
        parts.forEach(function (p) { p.mat = gfxMod.materialFor(p); });
        fig.classList.add("model-realistic");
      } catch (e) { console.warn("3D view: the realistic graphics could not start; showing the CAD look.", e); gfx = null; }
    }
    var carPose = function () {
      var sc = drive.sc, here = RACE.at(sc), P = RACE.pose(sc), th0 = here.delta - here.phi, T = track;
      var pc0 = T.x + Math.sin(th0) * here.n, pc1 = -Math.cos(th0) * here.n, a = th0 - P.th, ca = Math.cos(a), sa = Math.sin(a);
      var R = new Float32Array([ca, 0, sa, 0, 0, 1, 0, 0, -sa, 0, ca, 0, -(ca * P.x - sa * P.z) + pc0, T.y - RACE.height(sc), -(sa * P.x + ca * P.z) + pc1, 1]);
      var L = motionVals.lift.v, rear = axles["rear-left"];
      var side = motionVals.roll.v / T.track - RACE.bankAt(sc), fore = (rear ? motionVals.pitch.v / (rear.at[0] - axles.left.at[0]) : 0) + RACE.slope(sc);
      var env = mul(new Float32Array([1, fore, 0, 0, 0, 1, 0, 0, 0, side, 1, 0, 0, L - T.x * fore, 0, 1]), R);
      var q = { env: env, envInv: gfxMod.mat4Inv(env), toWorld: [ca, 0, -sa, 0, 1, 0, sa, 0, ca], ca: ca, sa: sa };
      q.fwdWorld = [-ca, 0, sa];
      q.carWorld = xformPt(q.envInv, [carCentre[0], T.y + L + fore * (carCentre[0] - T.x), 0]); // the ground under the car
      return q;
    };
    if (gfx) {
      parts.forEach(function (p) {
        if (p.name !== "Top cover and halo") return;
        // the onboard camera: just above the top of the airbox behind the driver, looking over the halo (like an F1 T-cam)
        cockpitEye = [p.peak[0] + 4, p.peak[1] + 11, 0];
      });
      var mid = [0, 0, 0], cnt = 0;
      parts.forEach(function (p) { for (var k = 0; k < 3; k++) mid[k] += (p.lo[k] + p.hi[k]) / 2; cnt++; });
      carCentre = [mid[0] / cnt, mid[1] / cnt, 0];
      // a trackside camera at every corner's apex, on the outside edge of the road (15 cm in, so no barrier
      // is in the way) and 50 cm up, above the car (1.5 m and 5 m real)
      RACE.corners.forEach(function (c) {
        var sc = c.apex !== undefined ? c.apex : (c.a + c.b) / 2, P = RACE.pose(sc), lx = -Math.sin(P.th), lz = Math.cos(P.th);
        var off = c.side > 0 ? RACE.halfAt(sc, 1) - 150 : -(RACE.halfAt(sc, -1) - 150);
        sideCams.push({ sc: sc, p: [P.x + lx * off, P.y + 500, P.z + lz * off] });
      });
    }
    var nearestCam = function () { // the camera at the next corner along the track (it keeps the car until 3 m past its apex)
      var L = RACE.L, best = 0, bd = 1e18;
      sideCams.forEach(function (q, i) { var d = ((q.sc - drive.sc + 3000) % L + L) % L; if (d < bd) { bd = d; best = i; } });
      tside.i = best;
      return sideCams[best].p;
    };

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, gfx ? 1.5 : 2);
      var w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    }

    var vp = null;
    function camera() {
      var aspect = canvas.width / canvas.height, eye, target, fov = FOV, near, far, focus;
      if (gfx && camMode === "cockpit" && cockpitEye) {
        var cp = Math.cos(look.pitch);
        eye = cockpitEye; target = [eye[0] - cp * Math.cos(look.yaw) * 100, eye[1] + Math.sin(look.pitch) * 100, eye[2] + cp * Math.sin(look.yaw) * 100];
        fov = Math.max(0.35, Math.min(1.4, 1.05 * zoom)); near = 3; far = 400000; focus = 2500;
      } else if (gfx && camMode === "trackside" && sideCams.length) {
        eye = xformPt(pose.env, nearestCam()); target = carCentre;
        var dist = Math.hypot(eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]);
        fov = Math.max(0.06, Math.min(0.9, 2 * Math.atan(420 / dist) * zoom)); near = Math.max(20, dist * 0.03); far = 400000; focus = dist;
      } else {
        var dir = dirOf(yaw, pitch), d = cam.d * zoom;
        eye = [cam.c[0] + d * dir[0], cam.c[1] + d * dir[1], cam.c[2] + d * dir[2]]; target = cam.c;
        if (gfx && track && !(playing || t > 0.001) && upAxis === "y") {
          // with the circuit showing (not Play or exploded), the camera stays above the ground: the road plane under the car (tilted with
          // the car's roll and pitch) plus a small gap, by stopping the angle from going lower
          var T = track, rr = axles["rear-left"], L0 = motionVals.lift.v;
          var fo = (rr ? motionVals.pitch.v / (rr.at[0] - axles.left.at[0]) : 0) + RACE.slope(drive.sc), sd = motionVals.roll.v / T.track - RACE.bankAt(drive.sc);
          for (var it = 0; it < 2; it++) {
            var gy = T.y + L0 + fo * (eye[0] - T.x) + sd * eye[2] + 40;
            if (eye[1] >= gy) break;
            pitch = Math.max(pitch, Math.asin(Math.max(-1, Math.min(1, (gy - cam.c[1]) / d))));
            if (aim && aim.pitch < pitch) aim = { yaw: aim.yaw, pitch: pitch };
            dir = dirOf(yaw, pitch); eye = [cam.c[0] + d * dir[0], cam.c[1] + d * dir[1], cam.c[2] + d * dir[2]];
          }
        }
        near = gfx ? Math.max(4, d * 0.02) : d * 0.05; far = gfx ? 400000 : d * 4; focus = d;
      }
      var fp = picked >= 0 ? picked : -1; // a tapped part is what the lens focuses on
      if (fp >= 0) { var p = parts[fp], o = offset(p); focus = Math.hypot((p.lo[0] + p.hi[0]) / 2 + o[0] - eye[0], (p.lo[1] + p.hi[1]) / 2 + o[1] - eye[1], (p.lo[2] + p.hi[2]) / 2 + o[2] - eye[2]); }
      var view = lookAt(eye, target, UP), proj = perspective(fov, aspect, near, far);
      return { eye: eye, view: view, proj: proj, vp: mul(proj, view), near: near, far: far, focus: focus };
    }
    var xformPt = function (m, q) { return [m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12], m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13], m[2] * q[0] + m[6] * q[1] + m[10] * q[2] + m[14]]; };
    // tire smoke: from the rear tires when they lock up in the hardest braking
    var smokeEmitters = function () {
      if (!drive.on || reduced) return [];
      var brake = -drive.ax / RACE.brakeMax(drive.v), amt = 0.5 * Math.max(0, Math.min(1, (brake - 0.96) / 0.04)); // a lock-up
      if (amt <= 0) return [];
      var out = [], vel = [pose.fwdWorld[0] * drive.v, 0, pose.fwdWorld[2] * drive.v];
      ["rear-left", "rear-right"].forEach(function (k) {
        var a = axles[k]; if (!a) return;
        out.push({ pos: xformPt(pose.envInv, [a.at[0] - center[0], track.y + 4, a.at[2] - center[2]]), amount: amt * 0.5, vel: vel });
      });
      return out;
    };
    function bindPart(prog, p, withNormals) {
      gl.uniformMatrix4fv(prog.u.uM, false, partMatrix(p));
      gl.bindBuffer(gl.ARRAY_BUFFER, p.pos); gl.vertexAttribPointer(prog.aPos, 3, gl.SHORT, false, 0, 0);
      if (withNormals) { gl.bindBuffer(gl.ARRAY_BUFFER, p.nrm); gl.vertexAttribPointer(prog.aNrm, 3, gl.BYTE, true, 0, 0); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.idx);
    }

    function frame() {
      raf = 0;
      resize();
      if (spin) yaw += 0.0035;
      var nowT = performance.now(), rawT = lastNow ? nowT - lastNow : 0, dtT = Math.min(50, rawT);
      var animating = advanceMotion(nowT);
      if (sound) soundTick(nowT);
      var showTrack = track ? updateTrack(dtT) : false;
      if (showTrack && track.fade < 1 && track.fade > 0) animating = true;
      var g = goal(), moving = false, f = reduced ? 1 : 0.18;
      if (!cam) cam = { c: g.c.slice(), d: g.d };
      for (var k = 0; k < 3; k++) { var dc = g.c[k] - cam.c[k]; cam.c[k] += dc * f; if (Math.abs(dc) > 0.01) moving = true; }
      var dd = g.d - cam.d; cam.d += dd * f; if (Math.abs(dd) > 0.01) moving = true;
      if (aim) { // turn the short way round to the view's direction
        var dy = ((aim.yaw - yaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI, dp = aim.pitch - pitch;
        yaw += dy * f; pitch += dp * f;
        if (Math.abs(dy) + Math.abs(dp) < 1e-3) aim = null; else moving = true;
      }
      // parts in the way of the view fade to see-through, and back again
      parts.forEach(function (p) {
        var to = view && view.clear(p) ? CLEAR : 1, da = to - p.alpha;
        if (Math.abs(da) < 0.004) p.alpha = to; else { p.alpha += da * f; moving = true; }
      });
      if (gfx) pose = carPose();
      var C = camera(), vw = C.view; vp = C.vp;
      if (gfx) { // the realistic renderer draws everything; the labels and the rest of the loop stay the same
        var litI = picked >= 0 ? picked : hover, list = [], ghosts = [];
        parts.forEach(function (p, i) {
          if (p.hidden) return;
          var d = { p: p, M: partMatrix(p), mat: p.mat, alpha: p.alpha, lit: i === litI };
          if (p.alpha < 1) { var o = offset(p); d.z = vw[2] * ((p.lo[0] + p.hi[0]) / 2 + o[0]) + vw[6] * ((p.lo[1] + p.hi[1]) / 2 + o[1]) + vw[10] * ((p.lo[2] + p.hi[2]) / 2 + o[2]); ghosts.push(d); }
          else list.push(d);
        });
        ghosts.sort(function (a, b) { return a.z - b.z; });
        var ln = autoLens();
        // the circuit dissolves away while the parts fly apart (the slider or Play), and comes back when it's assembled
        var smokeLeft = gfx.render({ width: canvas.width, height: canvas.height, view: C.view, proj: C.proj, eye: C.eye, near: C.near, far: C.far,
          env: pose.env, envInv: pose.envInv, toWorld: pose.toWorld, carWorld: pose.carWorld, parts: list.concat(ghosts),
          carBox: [carCentre, 330 + t * 420], focus: C.focus, fstop: ln.fstop, shutter: ln.shutter, dt: dtT / 1000, frameDt: rawT / 1000,
          smoke: smokeEmitters(), handCamera: camMode === "orbit" || dragging, cutAway: camMode === "orbit", worldOn: !(playing || t > 0.001) });
        placeLabels();
        // one more frame after everything stops, so the last picture has no motion blur left in it
        var key = Array.prototype.join.call(C.vp, ",") + Array.prototype.join.call(pose.env, ",");
        var settled = key === lastKey; lastKey = key;
        if (visible && (spin || moving || dragging || playing || animating || smokeLeft || !settled)) request();
        else lastNow = 0;
        return;
      }
      // lights move with the camera: key from the upper left, fill from the right
      var right = [vw[0], vw[4], vw[8]], up = [vw[1], vw[5], vw[9]], back = [vw[2], vw[6], vw[10]];
      var mix = function (a, b, c) { return norm([right[0] * a + up[0] * b + back[0] * c, right[1] * a + up[1] * b + back[1] * c, right[2] * a + up[2] * b + back[2] * c]); };
      var key = mix(-0.5, 0.75, 0.6), fill = mix(0.8, -0.2, 0.4);
      var lit = picked >= 0 ? picked : hover;

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(BG[0], BG[1], BG[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);

      gl.useProgram(shade.p);
      gl.uniformMatrix4fv(shade.u.uVP, false, vp);
      gl.uniform3fv(shade.u.uEye, C.eye); gl.uniform3fv(shade.u.uKey, key); gl.uniform3fv(shade.u.uFill, fill);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
      gl.enableVertexAttribArray(shade.aPos); gl.enableVertexAttribArray(shade.aNrm);
      var solid = [], ghosts = [];
      parts.forEach(function (p, i) { if (!p.hidden) (p.alpha < 1 ? ghosts : solid).push(i); });
      var drawSolid = function (i) {
        var p = parts[i], col = COLORS[p.kind] || COLORS.blade;
        if (i === lit) col = col.map(function (c) { return c + (1 - c) * 0.45; }); // the part being named glows lighter
        gl.uniform3fv(shade.u.uCol, col);
        gl.uniform1f(shade.u.uSpec, SHINE[p.kind] || 0.3);
        gl.uniform1f(shade.u.uA, p.alpha);
        bindPart(shade, p, true);
        gl.drawElements(gl.TRIANGLES, p.count, p.idxType, 0);
      };
      solid.forEach(drawSolid);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disableVertexAttribArray(shade.aNrm);

      // outline edges, like a CAD view (see-through parts get faint pale ones)
      var drawEdges = function (i) {
        var p = parts[i], c = i === lit ? [1, 1, 1, 0.8] : LIGHT_EDGES[p.kind] ? [0.62, 0.64, 0.68, 0.55] : [0.06, 0.06, 0.08, 0.7];
        if (p.alpha < 1 && i !== lit) {
          var u = (1 - p.alpha) / (1 - CLEAR), G = [0.72, 0.74, 0.8, 0.22];
          c = c.map(function (x, k) { return x + (G[k] - x) * u; });
        }
        gl.uniform4fv(flat.u.uCol, c);
        gl.uniformMatrix4fv(flat.u.uM, false, partMatrix(p));
        gl.bindBuffer(gl.ARRAY_BUFFER, p.edge); gl.vertexAttribPointer(flat.aPos, 3, gl.SHORT, false, 0, 0);
        gl.drawArrays(gl.LINES, 0, p.edgeCount);
      };
      gl.useProgram(flat.p);
      gl.uniformMatrix4fv(flat.u.uVP, false, vp);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enableVertexAttribArray(flat.aPos);
      solid.forEach(drawEdges);
      gl.disable(gl.BLEND);

      if (showTrack) drawTrack();

      // see-through parts last, farthest first; each one's depth goes in before its colour, so only its
      // nearest surface shows (one clean layer instead of every inside face stacked up)
      if (ghosts.length) {
        var depth = function (i) {
          var p = parts[i], o = offset(p), c = [(p.lo[0] + p.hi[0]) / 2 + o[0], (p.lo[1] + p.hi[1]) / 2 + o[1], (p.lo[2] + p.hi[2]) / 2 + o[2]];
          return vw[2] * c[0] + vw[6] * c[1] + vw[10] * c[2]; // more negative = farther away
        };
        var dz = {}; ghosts.forEach(function (i) { dz[i] = depth(i); });
        ghosts.sort(function (a, b) { return dz[a] - dz[b]; });
        gl.useProgram(shade.p);
        gl.enableVertexAttribArray(shade.aNrm);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthFunc(gl.LEQUAL);
        ghosts.forEach(function (i) {
          var p = parts[i];
          gl.colorMask(false, false, false, false); bindPart(shade, p, true); gl.drawElements(gl.TRIANGLES, p.count, p.idxType, 0);
          gl.colorMask(true, true, true, true); drawSolid(i);
        });
        gl.disable(gl.POLYGON_OFFSET_FILL); gl.disableVertexAttribArray(shade.aNrm);
        gl.useProgram(flat.p);
        ghosts.forEach(drawEdges);
        gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
      }
      placeLabels();
      if (visible && (spin || moving || dragging || playing || animating)) request();
      else lastNow = 0; // so the next loop starts without a jump
    }
    var request = function () { if (!raf) raf = requestAnimationFrame(frame); };

    /* ----- which part is under a point: draw each part in its own flat colour off screen ----- */
    var fbo = null, fboW = 0, fboH = 0, rb = null, tex = null;
    function pickAt(cx, cy) {
      if (!vp) return -1;
      var r = canvas.getBoundingClientRect(), sx = canvas.width / r.width;
      var x = Math.floor((cx - r.left) * sx), y = canvas.height - 1 - Math.floor((cy - r.top) * sx);
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return -1;
      if (!fbo || fboW !== canvas.width || fboH !== canvas.height) {
        fboW = canvas.width; fboH = canvas.height;
        if (!fbo) { fbo = gl.createFramebuffer(); tex = gl.createTexture(); rb = gl.createRenderbuffer(); }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fboW, fboH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, fboW, fboH);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, fboW, fboH);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(x, y, 1, 1); // only the one pixel is needed
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(flat.p);
      gl.uniformMatrix4fv(flat.u.uVP, false, vp);
      gl.enableVertexAttribArray(flat.aPos);
      parts.forEach(function (p, i) {
        if (p.hidden || p.alpha < 0.5) return; // clicks go through see-through parts
        gl.uniform4f(flat.u.uCol, ((i + 1) & 255) / 255, ((i + 1) >> 8) / 255, 0, 1);
        bindPart(flat, p, false);
        gl.drawElements(gl.TRIANGLES, p.count, p.idxType, 0);
      });
      var px = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return px[3] ? px[0] + (px[1] << 8) - 1 : -1;
    }

    /* ----- labels: one tooltip for the part being named, or every part's name ----- */
    var tip = document.createElement("p"); tip.className = "model-tip"; tip.hidden = true;
    var live = document.createElement("p"); live.className = "visually-hidden"; live.setAttribute("aria-live", "polite");
    var layer = document.createElement("div"); layer.className = "model-labels"; layer.setAttribute("aria-hidden", "true");
    stage.append(layer, tip, live);
    var describe = function (p) { return p.name + (TYPE_NAME[p.type] ? " · " + TYPE_NAME[p.type] : ""); };
    var main = fig.dataset.labels ? fig.dataset.labels.split("|") : null; // big models: only these names
    var tags = parts.map(function (p) {
      if (main && main.indexOf(p.name) < 0) return null;
      var s = document.createElement("span"); s.textContent = p.name; s.className = "is-" + p.kind; layer.append(s); return s;
    });
    var tipAt = null; // where the tooltip sits: the pointer, or (keyboard) the part's centre
    var screenOf = function (p) {
      var o = offset(p), c = [(p.lo[0] + p.hi[0]) / 2 + o[0], (p.lo[1] + p.hi[1]) / 2 + o[1], (p.lo[2] + p.hi[2]) / 2 + o[2]];
      var x = vp[0] * c[0] + vp[4] * c[1] + vp[8] * c[2] + vp[12], y = vp[1] * c[0] + vp[5] * c[1] + vp[9] * c[2] + vp[13];
      var w = vp[3] * c[0] + vp[7] * c[1] + vp[11] * c[2] + vp[15];
      return [(x / w * 0.5 + 0.5) * canvas.clientWidth, (0.5 - y / w * 0.5) * canvas.clientHeight];
    };
    function placeLabels() {
      layer.hidden = !showAll;
      if (showAll) {
        // each name sits on its part; names that would overlap are nudged up or down until they don't
        var placed = [], order = [];
        tags.forEach(function (s, i) {
          if (!s) return;
          s.hidden = !!parts[i].hidden;
          if (s.hidden) return;
          if (!s._w) { s._w = s.offsetWidth; s._h = s.offsetHeight; } // measured once, not every frame
          var q = screenOf(parts[i]); order.push({ s: s, x: q[0], y: q[1], w: s._w, h: s._h });
        });
        order.sort(function (a, b) { return a.y - b.y; });
        order.forEach(function (L) {
          var y = L.y, hits = function (yy) {
            return placed.some(function (P) { return Math.abs(P.x - L.x) < (P.w + L.w) / 2 + 2 && Math.abs(P.y - yy) < (P.h + L.h) / 2 + 1; });
          };
          for (var n = 1; n < 12 && hits(y); n++) y = L.y + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * (L.h + 1);
          placed.push({ x: L.x, y: y, w: L.w, h: L.h });
          L.s.style.transform = "translate(" + L.x.toFixed(1) + "px," + y.toFixed(1) + "px)";
        });
      }
      var i = picked >= 0 ? picked : hover;
      tip.hidden = i < 0;
      if (i < 0) return;
      var at = tipAt || screenOf(parts[i]);
      var W = stage.clientWidth, x = Math.max(8, Math.min(W - tip.offsetWidth - 8, at[0] + 14)), y = Math.max(8, at[1] - tip.offsetHeight - 10);
      tip.style.transform = "translate(" + x.toFixed(0) + "px," + y.toFixed(0) + "px)";
    }
    function name(i, at) {
      tipAt = at || null;
      if (i >= 0) { tip.textContent = describe(parts[i]); live.textContent = describe(parts[i]); }
      request();
    }

    /* ----- pointer: drag to turn, pinch to zoom, hover or tap to name a part ----- */
    var hoverQueued = false, hoverAt = [0, 0];
    var dragging = false, lx = 0, ly = 0, downX = 0, downY = 0, moved = false, pts = {}, pinch = 0;
    var clampPitch = function (a) { return Math.max(-1.45, Math.min(1.45, a)); };
    var setZoom = function (z) { zoom = Math.max(0.3, Math.min(2.5, z)); request(); };
    canvas.addEventListener("pointerdown", function (e) {
      pts[e.pointerId] = [e.clientX, e.clientY];
      var ids = Object.keys(pts);
      if (ids.length === 2) { var a = pts[ids[0]], b = pts[ids[1]]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]) * zoom; moved = true; return; }
      dragging = true; spin = false; aim = null; moved = false; lx = downX = e.clientX; ly = downY = e.clientY;
      canvas.setPointerCapture(e.pointerId); canvas.classList.add("dragging"); request();
    });
    canvas.addEventListener("pointermove", function (e) {
      if (pts[e.pointerId]) pts[e.pointerId] = [e.clientX, e.clientY];
      var ids = Object.keys(pts);
      if (ids.length === 2 && pinch) { // two fingers: zoom, no turning
        var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d > 0) setZoom(pinch / d); return;
      }
      if (!dragging) { // hovering with a mouse names the part under it
        if (e.pointerType === "mouse" && picked < 0) {
          var hx = e.clientX, hy = e.clientY;
          if (!hoverQueued) { hoverQueued = true; requestAnimationFrame(function () { // at most one look-up per frame
            hoverQueued = false; if (picked >= 0 || dragging) return;
            var r = canvas.getBoundingClientRect(), i = pickAt(hoverAt[0], hoverAt[1]);
            if (i !== hover || i >= 0) { hover = i; name(i, [hoverAt[0] - r.left, hoverAt[1] - r.top]); }
          }); }
          hoverAt = [hx, hy];
        }
        return;
      }
      if (Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 6) moved = true;
      if (gfx && camMode === "cockpit") { // look round from the seat
        look.yaw = Math.max(-1.6, Math.min(1.6, look.yaw + (e.clientX - lx) * 0.004));
        look.pitch = Math.max(-0.7, Math.min(0.6, look.pitch + (e.clientY - ly) * 0.004));
      } else if (!(gfx && camMode === "trackside")) { // the trackside cameras stay where they are
        yaw += turnSign * (e.clientX - lx) * 0.008;
        if (e.pointerType === "mouse") pitch = clampPitch(pitch + (e.clientY - ly) * 0.008);
      }
      lx = e.clientX; ly = e.clientY; request();
    });
    var up = function (e) {
      delete pts[e.pointerId];
      if (Object.keys(pts).length < 2) pinch = 0;
      if (!dragging) return;
      dragging = false; canvas.classList.remove("dragging");
      if (e.type === "pointerup" && !moved) { // a tap or click: name that part until the next tap
        var r = canvas.getBoundingClientRect(), i = pickAt(e.clientX, e.clientY);
        picked = i === picked ? -1 : i; hover = -1;
        name(picked, picked >= 0 ? [e.clientX - r.left, e.clientY - r.top] : null);
      }
    };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && hover >= 0) { hover = -1; request(); } });
    // a trackpad pinch arrives as ctrl + wheel; plain wheel scrolling is left to the page
    canvas.addEventListener("wheel", function (e) { if (!e.ctrlKey) return; e.preventDefault(); setZoom(zoom * Math.exp(e.deltaY * 0.01)); }, { passive: false });

    // keyboard: arrows turn, + and - zoom, N and P step through the parts, Escape clears
    canvas.addEventListener("keydown", function (e) {
      var k = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key];
      if (k) { e.preventDefault(); spin = false; aim = null; yaw += turnSign * k[0]; pitch = clampPitch(pitch + k[1]); request(); return; }
      if (e.key === "+" || e.key === "=") { e.preventDefault(); setZoom(zoom / 1.2); return; }
      if (e.key === "-" || e.key === "_") { e.preventDefault(); setZoom(zoom * 1.2); return; }
      if (e.key === "n" || e.key === "N" || e.key === "p" || e.key === "P") {
        e.preventDefault(); var d = /n/i.test(e.key) ? 1 : -1;
        var n = 0;
        do { picked = picked < 0 ? (d > 0 ? 0 : parts.length - 1) : (picked + d + parts.length) % parts.length; }
        while (parts[picked].hidden && ++n < parts.length);
        hover = -1; name(picked); return;
      }
      if (e.key === "Escape" && picked >= 0) { picked = -1; name(-1); }
    });

    /* ----- controls: slider, play, zoom buttons, labels, reset ----- */
    var setT = function (v) { t = Math.max(0, Math.min(1, v)); slider.value = Math.round(t * +slider.max); request(); };
    slider.addEventListener("input", function () { stopPlay(); t = +slider.value / +slider.max; request(); });
    var play = fig.querySelector(".model-play"), playing = false, playFrom = 0, playTo = 0, playStart = 0, playMs = 0;
    function stopPlay() { if (!playing) return; playing = false; if (play) { play.textContent = "Play"; play.setAttribute("aria-pressed", "false"); } }
    function playStep(now) {
      if (!playing) return;
      var k = Math.min(1, (now - playStart) / playMs);
      setT(playFrom + (playTo - playFrom) * k);
      if (k < 1) requestAnimationFrame(playStep); else stopPlay();
    }
    if (play) play.addEventListener("click", function () {
      if (playing) return stopPlay();
      var to = t >= 0.999 ? 0 : 1; // play explodes it, or puts it back together once it is apart
      if (reduced) return setT(to);
      playing = true; playFrom = t; playTo = to; playStart = performance.now(); playMs = 3200 * Math.abs(to - t);
      play.textContent = "Pause"; play.setAttribute("aria-pressed", "true");
      requestAnimationFrame(playStep);
    });
    fig.querySelectorAll(".model-zoom button").forEach(function (b) {
      b.addEventListener("click", function () { setZoom(zoom * (b.dataset.zoom === "in" ? 1 / 1.25 : 1.25)); });
    });
    var labels = fig.querySelector(".model-labels-toggle");
    if (labels) labels.addEventListener("click", function () {
      showAll = !showAll; labels.setAttribute("aria-pressed", String(showAll)); request();
      // names are only readable with the parts apart, so turning them on explodes the assembly
      if (showAll && t < 0.5 && !playing && play) play.click();
    });
    /* ----- Suspension, Steering, covers and Drive ----- */
    // Suspension and Steering never start by themselves. With reduced motion turned on, two small
    // sliders set lift and steer instead of the looping animations.
    var motionRow = fig.querySelector(".model-motion"), coverBtns = fig.querySelectorAll(".model-cover-toggle");
    var coverParts = parts.filter(function (p) { return p.cover; });
    // setCover(show) shows or hides all the covers; setCover(show, "nose", "front" or "main") just that one
    var setCover = function (show, which) {
      coverParts.forEach(function (p) { if (!which || p.coverSet === which) p.hidden = !show; });
      coverBtns.forEach(function (b) { if (!which || b.dataset.cover === which) b.setAttribute("aria-pressed", String(show)); });
      if (picked >= 0 && parts[picked].hidden) { picked = -1; name(-1); }
      if (hover >= 0 && parts[hover].hidden) hover = -1;
      request();
    };
    // each cover stays as it is until its own button is pressed
    var setMotion = function (k, on) {
      var s = motionVals[k];
      if (reduced || s.on === on) return;
      s.on = on;
      if (on) { s.phase = Math.asin(Math.max(-1, Math.min(1, s.v / LIM[k]))); } // carries on from where it is, no jump
      else { s.offFrom = s.v; s.offAt = performance.now(); }
      if (on) setDrive(false);
      var b = fig.querySelector(".model-toggle[data-motion=" + k + "]");
      if (b) b.setAttribute("aria-pressed", String(on));
      request();
    };
    // Wings: the demo runs on its own or together with Suspension and Steering; off eases the wings back
    var wingBtn = fig.querySelector(".model-wings");
    function setWings(on) {
      if (reduced || !hasWings || wings.on === on) return;
      wings.on = on; wings.clock = 0;
      if (on) { setDrive(false); wings.from = WINGS.map(function (k) { return motionVals[k].v; }); } else releaseWings();
      if (wingBtn) wingBtn.setAttribute("aria-pressed", String(on));
      request();
    }
    function releaseWings() {
      WINGS.forEach(function (k) { motionVals[k].offFrom = motionVals[k].v; motionVals[k].offAt = performance.now(); });
    }
    // Drive turns Suspension, Steering and the Wings demo off and plays the lap; pressing it again stops it
    // and the wheels and wings ease back to rest. The covers stay as they are.
    var driveBtn = fig.querySelector(".model-drive");
    function setDrive(on) {
      if (reduced || drive.on === on) return;
      var now = performance.now();
      if (on) {
        setMotion("lift", false); setMotion("steer", false); setWings(false);
        drive.from = { lift: motionVals.lift.v, steer: motionVals.steer.v, roll: motionVals.roll.v, pitch: motionVals.pitch.v }; drive.startAt = now;
        // pull away from a standstill where it last stopped, body level
        drive.v = 0; drive.ax = 0; drive.lift = drive.liftV = drive.rear = drive.rearV = drive.roll = drive.rollV = 0; drive.steer = RACE.at(drive.sc).kp ? drive.steer : 0;
        wheelSpin.stop = null;
      } else {
        releaseWings();
        ["lift", "steer", "roll", "pitch"].forEach(function (k) { motionVals[k].offFrom = motionVals[k].v; motionVals[k].offAt = now; });
        if (wheelSpin.angle !== 0) { // slow down from the current speed and stop at the next whole turn (at least half a turn on)
          var T = 2 * Math.PI, a0 = wheelSpin.angle, to = Math.ceil(a0 / T) * T;
          if (to - a0 < T / 2) to += T;
          var speed = Math.max(4, drive.v / 32); // the wheel's turning speed now, radians a second
          wheelSpin.stop = { from: a0, to: to, at: now, ms: 2 * (to - a0) / speed * 1000 };
        }
      }
      drive.on = on;
      if (driveBtn) { driveBtn.setAttribute("aria-pressed", String(on)); driveBtn.textContent = on ? "Stop driving" : "Drive"; }
      request();
    }
    if (motionRow && linkage) {
      motionRow.hidden = false;
      if (driveBtn) {
        if (reduced) driveBtn.hidden = true;
        else driveBtn.addEventListener("click", function () { setDrive(!drive.on); });
      }
      if (wingBtn) {
        if (reduced || !hasWings) wingBtn.hidden = true;
        else wingBtn.addEventListener("click", function () { setWings(!wings.on); });
      }
      fig.querySelectorAll(".model-toggle[data-motion]").forEach(function (b) {
        if (reduced) { b.hidden = true; return; }
        b.addEventListener("click", function () { setMotion(b.dataset.motion, b.getAttribute("aria-pressed") !== "true"); });
      });
      fig.querySelectorAll(".model-motion-range").forEach(function (l) {
        var inp = l.querySelector("input"), k = l.dataset.motion;
        if (!reduced || (k === "wings" && !hasWings)) return;
        l.hidden = false;
        if (k === "wings") { // one slider moves all the wings, 0 to 1
          inp.value = wingRest[0];
          inp.addEventListener("input", function () { WINGS.forEach(function (g, i) { motionVals[g].v = +inp.value - wingRest[i]; }); request(); });
          return;
        }
        inp.min = -LIM[k]; inp.max = LIM[k];
        inp.addEventListener("input", function () { motionVals[k].v = k === "lift" ? Math.min(+inp.value, liftMax(0, 0)) : +inp.value; request(); });
      });
    }
    coverBtns.forEach(function (b) {
      var which = b.dataset.cover;
      if (!coverParts.some(function (p) { return p.coverSet === which; })) { b.hidden = true; return; }
      b.addEventListener("click", function () { setCover(b.getAttribute("aria-pressed") !== "true", which); });
    });
    // the Covers menu: closes when you click outside it or press Escape, and goes away if there are no covers
    var coverMenu = fig.querySelector(".model-covers");
    if (coverMenu) {
      if (!coverParts.length) coverMenu.hidden = true;
      document.addEventListener("click", function (e) { if (coverMenu.open && !coverMenu.contains(e.target)) coverMenu.open = false; });
      coverMenu.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && coverMenu.open) { coverMenu.open = false; coverMenu.querySelector("summary").focus(); }
      });
    }

    /* ----- Views: camera views of one area, with the parts in the way see-through ----- */
    // Each view orbits round its own parts (focus) and starts from its own direction (as from the
    // model to the camera: X back, Y up, Z left); drag and zoom work as normal round that centre.
    // fill: how much room is left round the parts. The parts picked by clear fade to see-through.
    var inG = function (p) { var gs = [].slice.call(arguments, 1); return !!p.groups && gs.some(function (g) { return p.groups.indexOf(g) >= 0; }); };
    var named = function (p) { return [].slice.call(arguments, 1).indexOf(p.name) >= 0; };
    var dirTo = function (x, y, z) { var v = norm([x, y, z]); return { yaw: Math.atan2(v[2], v[0]), pitch: Math.asin(v[1]) }; };
    var VIEWS = {
      frontSusp: { at: dirTo(-0.75, 0.85, 0.8), fill: 1.05,
        focus: function (p) { return inG(p, "corner", "pushrod", "pivot", "shock", "shockMount", "steering"); },
        clear: function (p) { return inG(p, "cover", "noseCover", "wheel") || named(p, "Nose", "Nose screw, M3x20"); } },
      rearSusp: { at: dirTo(0.8, 0.85, 0.75), fill: 1.05,
        focus: function (p) { return inG(p, "rearCorner", "rearPushrod", "rearPivot", "rearShock"); },
        clear: function (p) { return inG(p, "topCover", "rearWing") || (inG(p, "rearCorner") && /^Rear (tire|rim)/.test(p.name)); } },
      frontWing: { at: dirTo(-0.8, 0.45, 0.9), fill: 0.95,
        focus: function (p) { return inG(p, "fins", "wingEnd") || named(p, "Front wing servo"); },
        clear: function (p) { return inG(p, "noseCover", "wingEnd"); } },
      rearWing: { at: dirTo(0.85, 0.5, 0.9), fill: 0.95,
        focus: function (p) { return inG(p, "rearWing"); },
        clear: function (p) { return inG(p, "wingSide") || named(p, "Rear wing mount and servo box"); } }
    };
    Object.keys(VIEWS).forEach(function (k) { VIEWS[k].id = k; });
    var viewBtns = fig.querySelectorAll(".model-view-btn"), viewMenu = fig.querySelector(".model-views");
    var setView = function (id) {
      var V = VIEWS[id] || null;
      view = V; spin = false; zoom = 1; aim = V ? V.at : { yaw: home.yaw, pitch: home.pitch };
      if (camMode !== "orbit") setCam("orbit");
      viewBtns.forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.view === (V ? id : "normal"))); });
      if (picked >= 0) { picked = -1; name(-1); }
      request();
    };
    viewBtns.forEach(function (b) {
      var V = VIEWS[b.dataset.view];
      if (b.dataset.view !== "normal" && (!V || !parts.some(V.focus))) { b.hidden = true; return; }
      b.addEventListener("click", function () { setView(b.dataset.view); if (viewMenu) viewMenu.open = false; });
    });
    if (viewMenu) {
      if (!parts.some(function (p) { return p.groups; })) viewMenu.hidden = true; // older models have no groups to aim at
      document.addEventListener("click", function (e) { if (viewMenu.open && !viewMenu.contains(e.target)) viewMenu.open = false; });
      viewMenu.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && viewMenu.open) { viewMenu.open = false; viewMenu.querySelector("summary").focus(); }
      });
    }

    /* ----- Camera menu (realistic graphics only): which camera (the lens sets itself) ----- */
    var camBtns = fig.querySelectorAll(".model-cam-btn"), camMenu = fig.querySelector(".model-camera");
    function setCam(mode) {
      camMode = mode; zoom = 1; spin = false; aim = null; look = { yaw: 0, pitch: -0.16 }; tside.i = -1;
      camBtns.forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.cam === mode)); });
      request();
    }
    if (camMenu) {
      if (!gfx) camMenu.hidden = true;
      camBtns.forEach(function (b) { b.addEventListener("click", function () { setCam(b.dataset.cam); }); });
      document.addEventListener("click", function (e) { if (camMenu.open && !camMenu.contains(e.target)) camMenu.open = false; });
      camMenu.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && camMenu.open) { camMenu.open = false; camMenu.querySelector("summary").focus(); }
      });
    }

    var reset = fig.querySelector(".model-reset");
    if (reset) reset.addEventListener("click", function () {
      stopPlay(); yaw = home.yaw; pitch = home.pitch; spin = canSpin; zoom = 1; picked = hover = -1; name(-1); setT(0);
      setDrive(false); setMotion("lift", false); setMotion("steer", false); setWings(false);
      if (reduced) WINGS.forEach(function (k) { motionVals[k].v = 0; });
      if (reduced) fig.querySelectorAll(".model-motion-range input").forEach(function (inp) { inp.value = inp.min < 0 ? 0 : wingRest[0]; motionVals.lift.v = motionVals.steer.v = 0; });
      if (coverParts.length) setCover(true);
      if (viewBtns.length) { setView("normal"); aim = null; yaw = home.yaw; pitch = home.pitch; spin = canSpin; }
      if (gfx) { setCam("orbit"); yaw = home.yaw; pitch = home.pitch; spin = canSpin; }
    });

    /* ----- Full screen: the 3D view and its controls fill the screen ----- */
    // Uses the browser's own full screen where there is one. Where there isn't (iPhones), the view
    // fills the page instead. The button, or Escape, goes back.
    var fullBtn = fig.querySelector(".model-full"), nativeFull = false, fullFrom = 0;
    if (fullBtn) {
      var setFull = function (on) {
        if (on) fullFrom = window.scrollY;
        fig.classList.toggle("is-full", on);
        document.documentElement.classList.toggle("model-is-full", on);
        fullBtn.textContent = on ? "Exit full screen" : "Full screen";
        if (!on) { nativeFull = false; window.scrollTo({ top: fullFrom, behavior: "instant" }); } // back to the same place on the page
        request();
      };
      fullBtn.addEventListener("click", function () {
        var on = !fig.classList.contains("is-full");
        if (!on && document.fullscreenElement === fig) { document.exitFullscreen(); return; }
        setFull(on);
        if (on && fig.requestFullscreen) fig.requestFullscreen().catch(function () {}); // refused: it still fills the page
      });
      document.addEventListener("fullscreenchange", function () {
        if (document.fullscreenElement === fig) nativeFull = true;
        else if (nativeFull) setFull(false);
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && fig.classList.contains("is-full") && !document.fullscreenElement && !fig.querySelector("details[open]")) setFull(false);
      }, true); // before the menus' own Escape closes them, so Escape closes an open menu first
    }


    // sound: what the motor, servos and tires are doing this frame
    var sound = linkage ? makeSound() : null, sndLast = 0, sndWing = null, vTop = 0, ayTop = 0;
    var soundTick = function (now) {
      var dt = sndLast ? Math.min(0.25, (now - sndLast) / 1000) : 0; sndLast = now;
      // each servo's sound follows how fast its part is moving: the two wings and the flap, and the steering
      // servo (not modelled, but it's there)
      var cur = WINGS.map(function (k) { return motionVals[k] ? motionVals[k].v : 0; });
      cur.push(motionVals.steer ? motionVals.steer.v / (LIM.steer || 1) : 0);
      var rates = cur.map(function (x, i) { return sndWing && dt > 0 ? Math.min(1, Math.abs(x - sndWing[i]) / dt / (i === 3 ? (drive.on ? 0.2 : 2.2) : 1.2)) : 0; });  // (driving steers gently, so it's heard sooner)
      sndWing = cur;
      var s = { drive: drive.on && !reduced, v: 0, thr: 0, servos: rates, skid: 0, near: 1 };
      // the trackside cameras hear the car fall off with distance (full volume within about 1.2 m at the model's size)
      if (camMode === "trackside" && sideCams.length && pose && tside.i >= 0) {
        var ce = xformPt(pose.env, sideCams[tside.i].p), dd = Math.hypot(ce[0] - carCentre[0], ce[1] - carCentre[1], ce[2] - carCentre[2]);
        s.near = Math.max(0.04, Math.min(1, 1200 / Math.max(1, dd)));
      }
      if (s.drive && RACE) {
        if (!vTop) for (var q = 0; q < RACE.L; q += 250) { var hq = RACE.at(q); vTop = Math.max(vTop, hq.v); ayTop = Math.max(ayTop, hq.v * hq.v * Math.abs(hq.kp)); }
        var here = RACE.at(drive.sc), v = drive.v;
        s.v = Math.min(1, v / (vTop || 8000));
        s.thr = drive.ax >= 0 ? Math.min(1, drive.ax / Math.max(1, RACE.accMax(v))) : -Math.min(1, -drive.ax / RACE.brakeMax(v));
        var lat = v * v * Math.abs(here.kp) / RACE.latMax(v);
        // the squeal: only in the corners taken with the most sideways force on the lap (above 70% of the most)
        var g = v * v * Math.abs(here.kp) / (ayTop || 1);
        s.skid = Math.min(1, Math.max(0, (g - 0.7) / 0.25) * Math.min(1, lat));
      }
      sound.update(s);
    };
    if (sound) {
      ["pointerdown", "keydown"].forEach(function (ev) { fig.addEventListener(ev, function () { sound.wake(); }, true); });
      document.addEventListener("visibilitychange", function () { if (document.hidden) sound.pause(); });
      var soundBtn = fig.querySelector(".model-sound");
      if (soundBtn) {
        soundBtn.hidden = false;
        soundBtn.addEventListener("click", function () { sound.mute(!sound.muted); soundBtn.setAttribute("aria-pressed", String(!sound.muted)); });
      }
    }

    // only draw while the viewer is on screen
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) request(); else if (sound) sound.pause(); }).observe(canvas);
    } else visible = true;
    if ("ResizeObserver" in window) new ResizeObserver(request).observe(canvas);
    fig.classList.add("model-ready");
    visible = true; request();
    // for checking the viewer from the browser console or a test: the part list and the offsets
    fig.modelViewer = { sound: sound, parts: parts, offset: offset, setT: setT, get t() { return t; }, get zoom() { return zoom; },
      still: function () { spin = false; yaw = home.yaw; pitch = home.pitch; request(); }, pickAt: pickAt, screenOf: screenOf,
      motion: motionVals, setMotion: setMotion, setDrive: setDrive, setWings: setWings, wings: wings, drive: drive, wheelSpin: wheelSpin, axles: axles, get track() { return track; }, race: RACE, setCover: setCover, setView: setView, setCam: setCam, lens: lens, liftMax: liftMax, get gfxStats() { return gfx ? gfx.stats() : null; }, get gfx() { return !!gfx; }, gfxDebug: function (d) { if (gfx) { gfx.debug(d); request(); } }, get camMode() { return camMode; }, get smoke() { return gfx ? gfx.smokeCount() : 0; }, get view() { return view ? view.id : "normal"; }, partMatrix: partMatrix, solve: solve, center: center, linkage: linkage };
  }

  document.querySelectorAll("figure.model[data-src]").forEach(setup);
})();
