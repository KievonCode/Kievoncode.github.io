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
   every part is drawn with its offset alone, exactly as without the module.
   Drag to turn, pinch or the + and - buttons to zoom, hover or tap a part to name it. */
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
  var FS = "precision mediump float;uniform vec3 uCol;uniform vec3 uEye;uniform vec3 uKey;uniform vec3 uFill;uniform float uSpec;" +
    "varying vec3 vN;varying vec3 vW;" +
    "void main(){vec3 n=normalize(vN);vec3 v=normalize(uEye-vW);if(dot(n,v)<0.)n=-n;" +
    "float d=0.3+0.62*max(dot(n,uKey),0.)+0.22*max(dot(n,uFill),0.);" +
    "float s=uSpec*pow(max(dot(n,normalize(uKey+v)),0.),36.);" +
    "float rim=0.12*pow(1.-max(dot(n,v),0.),3.);" +
    "gl_FragColor=vec4(uCol*d+vec3(s+rim),1.);}";
  // flat colour: outline edges, and the hidden "which part is under the pointer" pass
  var LVS = "attribute vec3 aPos;uniform mat4 uVP;uniform mat4 uM;void main(){gl_Position=uVP*(uM*vec4(aPos*0.01,1.));}";
  var LFS = "precision mediump float;uniform vec4 uCol;void main(){gl_FragColor=uCol;}";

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
    var gl = canvas.getContext("webgl", { antialias: true, alpha: false, preserveDrawingBuffer: false });
    if (!gl) return fail(fig, "This 3D view needs WebGL, which this browser has turned off.");
    var uint32 = gl.getExtension("OES_element_index_uint");
    var shade, flat;
    try { shade = program(gl, VS, FS); flat = program(gl, LVS, LFS); } catch (e) { return fail(fig, "The 3D view could not start."); }

    // the suspension and steering module loads alongside the model; if it can't, the view still works without it
    var motion = fig.dataset.motion ? import(new URL(fig.dataset.motion, document.baseURI).href).catch(function (e) {
      console.warn("3D view: the suspension and steering module could not be loaded.", e); return null; }) : null;
    Promise.all([getJSON(fig.dataset.src), fig.dataset.moves ? getJSON(fig.dataset.moves) : null, motion]).then(function (r) {
      var m = r[0], list = expand(r[1]), byKey = {};
      (list || []).forEach(function (e) { byKey[e.part + "#" + e.copy] = e; });
      var used = {};
      var parts = m.parts.map(function (q) {
        var pos = b64(q.pos, Int16Array), nrm = b64(q.nrm, Int8Array), edge = b64(q.edge, Int16Array);
        if (q.idx32 && !uint32) return null;
        var idx = b64(q.idx, q.idx32 ? Uint32Array : Uint16Array);
        var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        for (var i = 0; i < pos.length; i += 3) for (var k = 0; k < 3; k++) {
          var v = pos[i + k] * 0.01; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v;
        }
        var buf = function (target, data) { var b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
        var info;
        if (q.part) { // newer models: look the part up in the moves file
          var key = q.part + "#" + q.copy, e = byKey[key];
          if (list && !e) console.warn("3D view: no entry in " + fig.dataset.moves + " for part \"" + q.part + "\" copy " + q.copy + "; it stays in place.");
          used[key] = 1; e = e || {};
          var kind = /tire/i.test(q.part) ? "tire" : e.type === "printed" ? "printed" : "bought";
          info = { kind: kind, name: e.label || q.part, type: e.type || "", steps: e.steps || [],
            motion: e.motion || null, side: e.side || "left", cover: (e.groups || []).indexOf("cover") >= 0 };
        } else {     // older models: moves along the spin axis, coloured by kind
          info = { kind: q.kind, name: q.name, type: "", steps: (q.moves || []).map(function (mv) {
            return { move: [0, 0, mv[0]], from: mv[1], to: mv[2] }; }) };
        }
        info.lo = lo; info.hi = hi;
        info.pos = buf(gl.ARRAY_BUFFER, pos); info.nrm = buf(gl.ARRAY_BUFFER, nrm); info.idx = buf(gl.ELEMENT_ARRAY_BUFFER, idx);
        info.count = idx.length; info.idxType = q.idx32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        info.edge = buf(gl.ARRAY_BUFFER, edge); info.edgeCount = edge.length / 3;
        return info;
      }).filter(Boolean);
      (list || []).forEach(function (e) {
        if (!used[e.part + "#" + e.copy]) console.warn("3D view: " + fig.dataset.moves + " lists \"" + e.part + "\" copy " + e.copy + ", but the model has no such part.");
      });
      start(fig, canvas, gl, shade, flat, parts, m.up === "y" ? "y" : "z", r[2], m.center || [0, 0, 0]);
    }).catch(function (e) { console.warn(e); fail(fig, "The 3D model could not be loaded."); });
  }

  function start(fig, canvas, gl, shade, flat, parts, upAxis, linkage, center) {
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
      steer: { on: false, v: 0, phase: 0, period: 4000, offFrom: 0, offAt: 0 }   // full left to full right, 4 s loop
    };
    var solved = null, solvedKey = "0:0", lastNow = 0;
    var advanceMotion = function (now) { // moves lift and steer along; true while either is still changing
      var dt = Math.min(50, lastNow ? now - lastNow : 0), busy = false; lastNow = now;
      ["lift", "steer"].forEach(function (k) {
        var s = motionVals[k];
        if (reduced) return;                        // set by the small sliders instead
        if (s.on) { s.phase += dt * 2 * Math.PI / s.period; s.v = LIM[k] * Math.sin(s.phase); busy = true; }
        else if (s.v !== 0) {                       // easing back to 0 in half a second
          var q = (now - s.offAt) / 500;
          s.v = q >= 1 ? 0 : s.offFrom * (1 - ease(q)); busy = true;
        }
      });
      return busy;
    };
    // the linkage matrices for the current lift and steer (none at all when both are 0)
    var solve = function () {
      var L = motionVals.lift.v, S = motionVals.steer.v, key = L + ":" + S;
      if (key !== solvedKey) { solvedKey = key; solved = !linkage || (L === 0 && S === 0) ? null : linkage.solveFront(L, S); }
      return solved;
    };
    // a part's matrix: translate(offset - c) * M * translate(c), or just its offset
    var partMatrix = function (p) {
      var o = offset(p), sol = p.motion ? solve() : null, M = null;
      if (sol) M = sol.center[p.motion] || (p.side === "right" ? sol.right : sol.left)[p.motion] || null;
      var m = p._m || (p._m = new Float32Array(16));
      if (!M) { m.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, o[0], o[1], o[2], 1]); return m; }
      var e = M.elements, c = center;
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
    var goal = function () { // the framing only changes with the slider or the canvas shape, so keep it
      var key = t + ":" + canvas.width + "x" + canvas.height;
      if (key !== goalKey) { goalKey = key; goalVal = fit(); }
      return goalVal;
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

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    }

    var vp = null;
    function camera() {
      var dir = dirOf(yaw, pitch), d = cam.d * zoom;
      var eye = [cam.c[0] + d * dir[0], cam.c[1] + d * dir[1], cam.c[2] + d * dir[2]];
      var view = lookAt(eye, cam.c, UP);
      return { eye: eye, view: view, vp: mul(perspective(FOV, canvas.width / canvas.height, d * 0.05, d * 4), view) };
    }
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
      var animating = advanceMotion(performance.now());
      var g = goal(), moving = false, f = reduced ? 1 : 0.18;
      if (!cam) cam = { c: g.c.slice(), d: g.d };
      for (var k = 0; k < 3; k++) { var dc = g.c[k] - cam.c[k]; cam.c[k] += dc * f; if (Math.abs(dc) > 0.01) moving = true; }
      var dd = g.d - cam.d; cam.d += dd * f; if (Math.abs(dd) > 0.01) moving = true;
      var C = camera(), view = C.view; vp = C.vp;
      // lights move with the camera: key from the upper left, fill from the right
      var right = [view[0], view[4], view[8]], up = [view[1], view[5], view[9]], back = [view[2], view[6], view[10]];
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
      parts.forEach(function (p, i) {
        if (p.hidden) return;
        var col = COLORS[p.kind] || COLORS.blade;
        if (i === lit) col = col.map(function (c) { return c + (1 - c) * 0.45; }); // the part being named glows lighter
        gl.uniform3fv(shade.u.uCol, col);
        gl.uniform1f(shade.u.uSpec, SHINE[p.kind] || 0.3);
        bindPart(shade, p, true);
        gl.drawElements(gl.TRIANGLES, p.count, p.idxType, 0);
      });
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disableVertexAttribArray(shade.aNrm);

      // outline edges, like a CAD view
      gl.useProgram(flat.p);
      gl.uniformMatrix4fv(flat.u.uVP, false, vp);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enableVertexAttribArray(flat.aPos);
      parts.forEach(function (p, i) {
        if (p.hidden) return;
        gl.uniform4fv(flat.u.uCol, i === lit ? [1, 1, 1, 0.8] : LIGHT_EDGES[p.kind] ? [0.62, 0.64, 0.68, 0.55] : [0.06, 0.06, 0.08, 0.7]);
        gl.uniformMatrix4fv(flat.u.uM, false, partMatrix(p));
        gl.bindBuffer(gl.ARRAY_BUFFER, p.edge); gl.vertexAttribPointer(flat.aPos, 3, gl.SHORT, false, 0, 0);
        gl.drawArrays(gl.LINES, 0, p.edgeCount);
      });
      gl.disable(gl.BLEND);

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
        if (p.hidden) return;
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
      dragging = true; spin = false; moved = false; lx = downX = e.clientX; ly = downY = e.clientY;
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
      yaw += turnSign * (e.clientX - lx) * 0.008;
      if (e.pointerType === "mouse") pitch = clampPitch(pitch + (e.clientY - ly) * 0.008);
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
      if (k) { e.preventDefault(); spin = false; yaw += turnSign * k[0]; pitch = clampPitch(pitch + k[1]); request(); return; }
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
    /* ----- Suspension, Steering and Top cover ----- */
    // Suspension and Steering never start by themselves. With reduced motion turned on, two small
    // sliders set lift and steer instead of the looping animations.
    var motionRow = fig.querySelector(".model-motion"), coverBtn = fig.querySelector(".model-cover-toggle");
    var coverParts = parts.filter(function (p) { return p.cover; });
    var setCover = function (show) {
      coverParts.forEach(function (p) { p.hidden = !show; });
      if (coverBtn) coverBtn.setAttribute("aria-pressed", String(show));
      if (picked >= 0 && parts[picked].hidden) { picked = -1; name(-1); }
      if (hover >= 0 && parts[hover].hidden) hover = -1;
      request();
    };
    // the cover stays as it is until its own button is pressed
    var setMotion = function (k, on) {
      var s = motionVals[k];
      if (reduced || s.on === on) return;
      s.on = on;
      if (on) { s.phase = Math.asin(Math.max(-1, Math.min(1, s.v / LIM[k]))); } // carries on from where it is, no jump
      else { s.offFrom = s.v; s.offAt = performance.now(); }
      var b = fig.querySelector(".model-toggle[data-motion=" + k + "]");
      if (b) b.setAttribute("aria-pressed", String(on));
      request();
    };
    if (motionRow && linkage) {
      motionRow.hidden = false;
      fig.querySelectorAll(".model-toggle[data-motion]").forEach(function (b) {
        if (reduced) { b.hidden = true; return; }
        b.addEventListener("click", function () { setMotion(b.dataset.motion, b.getAttribute("aria-pressed") !== "true"); });
      });
      fig.querySelectorAll(".model-motion-range").forEach(function (l) {
        if (!reduced) return;
        l.hidden = false;
        var inp = l.querySelector("input"), k = l.dataset.motion;
        inp.min = -LIM[k]; inp.max = LIM[k];
        inp.addEventListener("input", function () { motionVals[k].v = +inp.value; request(); });
      });
    }
    if (coverBtn) {
      if (!coverParts.length) coverBtn.hidden = true;
      coverBtn.addEventListener("click", function () { setCover(coverBtn.getAttribute("aria-pressed") !== "true"); });
    }

    var reset = fig.querySelector(".model-reset");
    if (reset) reset.addEventListener("click", function () {
      stopPlay(); yaw = home.yaw; pitch = home.pitch; spin = canSpin; zoom = 1; picked = hover = -1; name(-1); setT(0);
      setMotion("lift", false); setMotion("steer", false);
      if (reduced) fig.querySelectorAll(".model-motion-range input").forEach(function (inp) { inp.value = 0; motionVals.lift.v = motionVals.steer.v = 0; });
      if (coverParts.length) setCover(true);
    });

    // only draw while the viewer is on screen
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) request(); }).observe(canvas);
    } else visible = true;
    if ("ResizeObserver" in window) new ResizeObserver(request).observe(canvas);
    fig.classList.add("model-ready");
    visible = true; request();
    // for checking the viewer from the browser console or a test: the part list and the offsets
    fig.modelViewer = { parts: parts, offset: offset, setT: setT, get t() { return t; }, get zoom() { return zoom; },
      still: function () { spin = false; yaw = home.yaw; pitch = home.pitch; request(); }, pickAt: pickAt, screenOf: screenOf,
      motion: motionVals, setMotion: setMotion, setCover: setCover, partMatrix: partMatrix, solve: solve, center: center, linkage: linkage };
  }

  document.querySelectorAll("figure.model[data-src]").forEach(setup);
})();
