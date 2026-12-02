/* 3D model viewer with an explode slider (plain WebGL, no libraries).
   main.js builds the markup for any project section with a "model" in data.js:
     <figure class="model" data-src="models/name.json"> canvas, slider, legend </figure>
   and loads this file. The model JSON is made from a STEP file by a converter script:
   each part has its triangles, normals, outline edges and the moves the slider plays
   (moves = [[distance mm along the spin axis, slider start 0..1, slider end 0..1], ...]).
   Drag to turn the model; the slider pulls the parts apart. */
(function () {
  // part colours by kind (the site's grays, purple for the mount itself)
  var COLORS = {
    top: [0.69, 0.52, 0.96], bottom: [0.69, 0.52, 0.96],
    blade: [0.80, 0.81, 0.84], pulley: [0.50, 0.52, 0.56],
    bearing: [0.36, 0.38, 0.42], screw: [0.26, 0.27, 0.30]
  };
  var SHINE = { top: 0.25, bottom: 0.25, blade: 0.45, pulley: 0.2, bearing: 0.5, screw: 0.6 };
  var BG = [0x15 / 255, 0x16 / 255, 0x1a / 255];
  var FOV = 30 * Math.PI / 180;

  function b64(s, Type) {
    var bin = atob(s), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(u8.buffer);
  }
  var ease = function (t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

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

  var VS = "attribute vec3 aPos;attribute vec3 aNrm;uniform mat4 uVP;uniform vec3 uOff;" +
    "varying vec3 vN;varying vec3 vW;" +
    "void main(){vec3 p=aPos*0.01+uOff;vW=p;vN=aNrm;gl_Position=uVP*vec4(p,1.);}";
  var FS = "precision mediump float;uniform vec3 uCol;uniform vec3 uEye;uniform vec3 uKey;uniform vec3 uFill;uniform float uSpec;" +
    "varying vec3 vN;varying vec3 vW;" +
    "void main(){vec3 n=normalize(vN);vec3 v=normalize(uEye-vW);if(dot(n,v)<0.)n=-n;" +
    "float d=0.3+0.62*max(dot(n,uKey),0.)+0.22*max(dot(n,uFill),0.);" +
    "float s=uSpec*pow(max(dot(n,normalize(uKey+v)),0.),36.);" +
    "float rim=0.12*pow(1.-max(dot(n,v),0.),3.);" +
    "gl_FragColor=vec4(uCol*d+vec3(s+rim),1.);}";
  var LVS = "attribute vec3 aPos;uniform mat4 uVP;uniform vec3 uOff;void main(){gl_Position=uVP*vec4(aPos*0.01+uOff,1.);}";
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
    stage.textContent = "";
    var p = document.createElement("p"); p.className = "model-note"; p.textContent = msg; stage.append(p);
  }

  function setup(fig) {
    var canvas = fig.querySelector("canvas"), slider = fig.querySelector("input[type=range]");
    var gl = canvas.getContext("webgl", { antialias: true, alpha: false });
    if (!gl) return fail(fig, "This 3D view needs WebGL, which this browser has turned off.");
    var uint32 = gl.getExtension("OES_element_index_uint");
    var shade, lines;
    try { shade = program(gl, VS, FS); lines = program(gl, LVS, LFS); } catch (e) { return fail(fig, "The 3D view could not start."); }

    fetch(fig.dataset.src).then(function (r) { if (!r.ok) throw r; return r.json(); }).then(function (m) {
      var parts = m.parts.map(function (q) {
        var pos = b64(q.pos, Int16Array), nrm = b64(q.nrm, Int8Array), edge = b64(q.edge, Int16Array);
        var idx = b64(q.idx, q.idx32 ? Uint32Array : Uint16Array);
        if (q.idx32 && !uint32) return null;
        var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        for (var i = 0; i < pos.length; i += 3) for (var k = 0; k < 3; k++) {
          var v = pos[i + k] * 0.01; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v;
        }
        var buf = function (target, data) { var b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
        return {
          kind: q.kind, name: q.name, moves: q.moves || [], lo: lo, hi: hi,
          pos: buf(gl.ARRAY_BUFFER, pos), nrm: buf(gl.ARRAY_BUFFER, nrm), idx: buf(gl.ELEMENT_ARRAY_BUFFER, idx),
          count: idx.length, idxType: q.idx32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
          edge: buf(gl.ARRAY_BUFFER, edge), edgeCount: edge.length / 3
        };
      }).filter(Boolean);
      start(fig, canvas, slider, gl, shade, lines, parts);
    }).catch(function () { fail(fig, "The 3D model could not be loaded."); });
  }

  function start(fig, canvas, slider, gl, shade, lines, parts) {
    var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var yaw = -0.85, pitch = 0.42, spin = !reduced, visible = false, raf = 0;
    var t = +slider.value / +slider.max, cam = null;

    var offset = function (p) {
      var z = 0; p.moves.forEach(function (mv) { z += mv[0] * ease((t - mv[1]) / (mv[2] - mv[1])); }); return z;
    };
    // framing: fit the assembly as it is right now, eased so the zoom follows the slider gently
    var goal = function () {
      var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      parts.forEach(function (p) {
        var z = offset(p);
        for (var k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], p.lo[k] + (k === 2 ? z : 0)); hi[k] = Math.max(hi[k], p.hi[k] + (k === 2 ? z : 0));
        }
      });
      var c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      var r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
      var aspect = canvas.width / canvas.height || 1.6, half = Math.min(FOV / 2, Math.atan(Math.tan(FOV / 2) * aspect));
      return { c: c, d: r / Math.sin(half) * 0.86 };
    };

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    }

    function frame(now) {
      raf = 0;
      resize();
      if (spin) yaw += 0.0035;
      var g = goal(), moving = false;
      if (!cam) cam = { c: g.c.slice(), d: g.d };
      for (var k = 0; k < 3; k++) { var dc = g.c[k] - cam.c[k]; cam.c[k] += dc * 0.18; if (Math.abs(dc) > 0.01) moving = true; }
      var dd = g.d - cam.d; cam.d += dd * 0.18; if (Math.abs(dd) > 0.01) moving = true;

      var cp = Math.cos(pitch), eye = [cam.c[0] + cam.d * cp * Math.cos(yaw), cam.c[1] + cam.d * cp * Math.sin(yaw), cam.c[2] + cam.d * Math.sin(pitch)];
      var view = lookAt(eye, cam.c, [0, 0, 1]);
      var vp = mul(perspective(FOV, canvas.width / canvas.height, cam.d * 0.05, cam.d * 4), view);
      // lights move with the camera: key from the upper left, fill from the right
      var right = [view[0], view[4], view[8]], up = [view[1], view[5], view[9]], back = [view[2], view[6], view[10]];
      var mix = function (a, b, c) { return norm([right[0] * a + up[0] * b + back[0] * c, right[1] * a + up[1] * b + back[1] * c, right[2] * a + up[2] * b + back[2] * c]); };
      var key = mix(-0.5, 0.75, 0.6), fill = mix(0.8, -0.2, 0.4);

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(BG[0], BG[1], BG[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);

      gl.useProgram(shade.p);
      gl.uniformMatrix4fv(shade.u.uVP, false, vp);
      gl.uniform3fv(shade.u.uEye, eye); gl.uniform3fv(shade.u.uKey, key); gl.uniform3fv(shade.u.uFill, fill);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
      gl.enableVertexAttribArray(shade.aPos); gl.enableVertexAttribArray(shade.aNrm);
      parts.forEach(function (p) {
        gl.uniform3f(shade.u.uOff, 0, 0, offset(p));
        gl.uniform3fv(shade.u.uCol, COLORS[p.kind] || COLORS.blade);
        gl.uniform1f(shade.u.uSpec, SHINE[p.kind] || 0.3);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.pos); gl.vertexAttribPointer(shade.aPos, 3, gl.SHORT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.nrm); gl.vertexAttribPointer(shade.aNrm, 3, gl.BYTE, true, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.idx);
        gl.drawElements(gl.TRIANGLES, p.count, p.idxType, 0);
      });
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disableVertexAttribArray(shade.aNrm);

      // outline edges, like a CAD view
      gl.useProgram(lines.p);
      gl.uniformMatrix4fv(lines.u.uVP, false, vp);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enableVertexAttribArray(lines.aPos);
      parts.forEach(function (p) {
        var dark = p.kind === "screw" || p.kind === "bearing";
        gl.uniform4fv(lines.u.uCol, dark ? [0.62, 0.64, 0.68, 0.55] : [0.06, 0.06, 0.08, 0.7]);
        gl.uniform3f(lines.u.uOff, 0, 0, offset(p));
        gl.bindBuffer(gl.ARRAY_BUFFER, p.edge); gl.vertexAttribPointer(lines.aPos, 3, gl.SHORT, false, 0, 0);
        gl.drawArrays(gl.LINES, 0, p.edgeCount);
      });
      gl.disable(gl.BLEND);

      if (visible && (spin || moving || dragging)) request();
    }
    var request = function () { if (!raf) raf = requestAnimationFrame(frame); };

    // drag to turn: sideways spins it, up and down tilts it (touch keeps vertical swipes for scrolling)
    var dragging = false, lx = 0, ly = 0;
    canvas.addEventListener("pointerdown", function (e) {
      dragging = true; spin = false; lx = e.clientX; ly = e.clientY;
      canvas.setPointerCapture(e.pointerId); canvas.classList.add("dragging"); request();
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      yaw -= (e.clientX - lx) * 0.008;
      if (e.pointerType === "mouse") pitch = Math.max(-1.45, Math.min(1.45, pitch + (e.clientY - ly) * 0.008));
      lx = e.clientX; ly = e.clientY; request();
    });
    var up = function () { dragging = false; canvas.classList.remove("dragging"); };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("keydown", function (e) {
      var k = { ArrowLeft: [0.15, 0], ArrowRight: [-0.15, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key];
      if (!k) return;
      e.preventDefault(); spin = false; yaw += k[0]; pitch = Math.max(-1.45, Math.min(1.45, pitch + k[1])); request();
    });

    slider.addEventListener("input", function () { t = +slider.value / +slider.max; request(); });
    var reset = fig.querySelector(".model-reset");
    if (reset) reset.addEventListener("click", function () {
      yaw = -0.85; pitch = 0.42; spin = !reduced; slider.value = 0; t = 0; request();
    });

    // only draw while the viewer is on screen
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) request(); }).observe(canvas);
    } else visible = true;
    if ("ResizeObserver" in window) new ResizeObserver(request).observe(canvas);
    fig.classList.add("model-ready");
    visible = true; request();
  }

  document.querySelectorAll("figure.model[data-src]").forEach(setup);
})();
