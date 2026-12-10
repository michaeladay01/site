/* treat.js
 *
 * A grading bench for footage. The reel plays into a texture and a single
 * fragment program treats it: thermal, motion heat, ordered dither, edge
 * extraction, bleed. One row of looks, three sliders, no re-encode.
 *
 * Why it is built this way:
 *
 *  - Two of the looks are not per pixel functions of the frame, they are
 *    functions of the frame *and the last one*. So there is a state pass
 *    before the look pass: a half resolution ping-pong that keeps the
 *    previous luminance in .r and a decaying motion charge in .g. Motion heat
 *    and bleed both read that charge, which is why they know where movement
 *    has been and not only where it is.
 *  - The charge decays geometrically per frame and is clamped, so a static
 *    shot fades to black instead of saturating. At 8 bits a slow decay
 *    quantises and stalls, so the state buffer is RGBA16F where it can be and
 *    falls back to RGBA8 with a floor subtracted.
 *  - One program, a mode uniform, a branch. Six programs would compile six
 *    times for a bench whose whole point is switching look while the frame
 *    keeps playing.
 *  - The three sliders are shared and relabelled per look rather than a panel
 *    per mode: the comparison is the subject, so the controls have to stay in
 *    the same place when the look changes.
 *  - Dither is an ordered 8x8 Bayer against a posterised ramp, screen space,
 *    not scaled with the pixel ratio. A dither that follows devicePixelRatio
 *    is invisible on a retina panel, which defeats it.
 *  - Edges are Sobel on luma, drawn as ink on the page's own paper, so that
 *    look sits in the site's palette rather than in video's.
 *
 * No dependencies. Same lifecycle as loom.js and grid.js: mounts on a frame,
 * runs only while on screen and visible, and respects reduced motion by
 * holding a still frame.
 */
(function () {
  'use strict';

  var LOOKS = [
    { id: 'raw',     name: 'Raw',     labels: ['Lift', 'Contrast', 'Saturation'], defs: [0.0, 0.5, 0.5] },
    { id: 'thermal', name: 'Thermal', labels: ['Amount', 'Range', 'Bands'],       defs: [1.0, 0.5, 0.0] },
    { id: 'motion',  name: 'Motion',  labels: ['Gain', 'Decay', 'Ghost'],         defs: [0.6, 0.72, 0.35] },
    { id: 'dither',  name: 'Dither',  labels: ['Amount', 'Levels', 'Cell'],       defs: [1.0, 0.18, 0.5] },
    { id: 'edges',   name: 'Edges',   labels: ['Amount', 'Threshold', 'Weight'],  defs: [1.0, 0.3, 0.55] },
    { id: 'bleed',   name: 'Bleed',   labels: ['Split', 'Smear', 'Charge'],       defs: [0.45, 0.5, 0.6] }
  ];

  var VERT = [
    '#version 300 es',
    'in vec2 aPos;',
    'out vec2 vUV;',
    'void main() {',
    '  vUV = aPos * 0.5 + 0.5;',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  /* State pass: previous luma in .r, motion charge in .g. */
  var STATE_FRAG = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUV;',
    'out vec4 oCol;',
    'uniform sampler2D uVid;',
    'uniform sampler2D uPrev;',
    'uniform float uGain;',
    'uniform float uDecay;',
    'uniform float uFloor;',   /* 8 bit fallback: bleeds the charge to zero */
    'float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
    'void main() {',
    '  vec2 uv = vec2(vUV.x, 1.0 - vUV.y);',
    '  float l = luma(texture(uVid, uv).rgb);',
    '  vec4 p = texture(uPrev, vUV);',
    '  float d = abs(l - p.r) * uGain;',
    '  float charge = max(p.g * uDecay - uFloor, d);',
    '  oCol = vec4(l, clamp(charge, 0.0, 1.0), 0.0, 1.0);',
    '}'
  ].join('\n');

  var LOOK_FRAG = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUV;',
    'out vec4 oCol;',
    'uniform sampler2D uVid;',
    'uniform sampler2D uState;',
    'uniform vec2 uPx;',          /* one source pixel, in uv */
    'uniform vec2 uRes;',         /* canvas size in css px, for screen space work */
    'uniform int uMode;',
    'uniform float uA;',
    'uniform float uB;',
    'uniform float uC;',
    'uniform vec3 uPaper;',
    'uniform vec3 uInk;',

    /* Ordered 8x8 Bayer, normalised. Recursive construction, written out. */
    'const float BAYER[64] = float[64](',
    '  0.0,32.0, 8.0,40.0, 2.0,34.0,10.0,42.0,',
    ' 48.0,16.0,56.0,24.0,50.0,18.0,58.0,26.0,',
    ' 12.0,44.0, 4.0,36.0,14.0,46.0, 6.0,38.0,',
    ' 60.0,28.0,52.0,20.0,62.0,30.0,54.0,22.0,',
    '  3.0,35.0,11.0,43.0, 1.0,33.0, 9.0,41.0,',
    ' 51.0,19.0,59.0,27.0,49.0,17.0,57.0,25.0,',
    ' 15.0,47.0, 7.0,39.0,13.0,45.0, 5.0,37.0,',
    ' 63.0,31.0,55.0,23.0,61.0,29.0,53.0,21.0);',

    'float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
    'vec2 flip(vec2 uv) { return vec2(uv.x, 1.0 - uv.y); }',
    'vec3 src(vec2 uv) { return texture(uVid, flip(uv)).rgb; }',

    /* Inferno-ish ramp, five stops, mixed. Thermal cameras run cold to hot
       through magenta, not through green, which is why there is no green stop. */
    'vec3 ramp(float t) {',
    '  t = clamp(t, 0.0, 1.0);',
    '  vec3 c0 = vec3(0.00, 0.00, 0.05);',
    '  vec3 c1 = vec3(0.26, 0.04, 0.42);',
    '  vec3 c2 = vec3(0.70, 0.15, 0.33);',
    '  vec3 c3 = vec3(0.97, 0.52, 0.09);',
    '  vec3 c4 = vec3(0.99, 0.99, 0.75);',
    '  if (t < 0.25) return mix(c0, c1, t / 0.25);',
    '  if (t < 0.50) return mix(c1, c2, (t - 0.25) / 0.25);',
    '  if (t < 0.75) return mix(c2, c3, (t - 0.50) / 0.25);',
    '  return mix(c3, c4, (t - 0.75) / 0.25);',
    '}',

    'float sobel(vec2 uv, vec2 px) {',
    '  float tl = luma(src(uv + px * vec2(-1.0,  1.0)));',
    '  float t  = luma(src(uv + px * vec2( 0.0,  1.0)));',
    '  float tr = luma(src(uv + px * vec2( 1.0,  1.0)));',
    '  float l  = luma(src(uv + px * vec2(-1.0,  0.0)));',
    '  float r  = luma(src(uv + px * vec2( 1.0,  0.0)));',
    '  float bl = luma(src(uv + px * vec2(-1.0, -1.0)));',
    '  float b  = luma(src(uv + px * vec2( 0.0, -1.0)));',
    '  float br = luma(src(uv + px * vec2( 1.0, -1.0)));',
    '  float gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);',
    '  float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);',
    '  return length(vec2(gx, gy));',
    '}',

    'void main() {',
    '  vec3 c = src(vUV);',
    '  float l = luma(c);',
    '  vec2 st = texture(uState, vUV).rg;',
    '  vec3 out3 = c;',

    '  if (uMode == 0) {',
    /* Raw: lift, contrast about mid grey, saturation. The reference look. */
    '    vec3 x = c + uA * 0.35;',
    '    float k = 0.5 + uB * 1.5;',
    '    x = (x - 0.5) * k + 0.5;',
    '    out3 = mix(vec3(luma(x)), x, uC * 2.0);',

    '  } else if (uMode == 1) {',
    /* Thermal: luma remapped, windowed, optionally cut into isotherm bands. */
    '    float lo = 0.5 - uB * 0.5, hi = 0.5 + uB * 0.5;',
    '    float t = clamp((l - lo) / max(hi - lo, 0.001), 0.0, 1.0);',
    '    if (uC > 0.01) {',
    '      float steps = mix(3.0, 14.0, uC);',
    '      t = floor(t * steps) / (steps - 1.0);',
    '    }',
    '    out3 = mix(c, ramp(t), uA);',

    '  } else if (uMode == 2) {',
    /* Motion heat: the charge, ramped, over a dimmed plate. Ghost mixes the
       frame back in so the subject stays readable under its own heat. */
    '    float heat = clamp(st.g * (0.4 + uA * 2.6), 0.0, 1.0);',
    '    vec3 plate = vec3(l * 0.22);',
    '    out3 = mix(plate, c, uC) + ramp(heat) * heat;',

    '  } else if (uMode == 3) {',
    /* Dither: posterise, then an ordered threshold in screen pixels. */
    '    float levels = mix(2.0, 12.0, 1.0 - uB);',
    '    float cell = mix(1.0, 4.0, uC);',
    '    vec2 p = floor(vUV * uRes / cell);',
    '    int i = int(mod(p.y, 8.0)) * 8 + int(mod(p.x, 8.0));',
    '    float thr = (BAYER[i] + 0.5) / 64.0 - 0.5;',
    '    vec3 q = floor(c * levels + thr + 0.5) / levels;',
    '    out3 = mix(c, q, uA);',

    '  } else if (uMode == 4) {',
    /* Edges: ink on the page itself, so this look belongs to the site. */
    '    float g = sobel(vUV, uPx * mix(1.0, 3.0, uC));',
    '    float e = smoothstep(uB, uB + 0.25, g);',
    '    out3 = mix(c, mix(uPaper, uInk, e), uA);',

    '  } else {',
    /* Bleed: channels split and smeared along the motion charge, so the frame
       only tears where something actually moved. */
    '    float m = st.g;',
    '    vec2 dir = vec2(1.0, 0.25);',
    '    vec2 off = dir * uPx * (2.0 + m * 90.0 * uA);',
    '    float r = src(vUV + off).r;',
    '    float g = src(vUV).g;',
    '    float b = src(vUV - off).b;',
    '    vec3 split = vec3(r, g, b);',
    '    vec3 smear = vec3(0.0);',
    '    for (int k = 1; k <= 6; k++) {',
    '      float f = float(k) / 6.0;',
    '      smear += src(vUV - dir * uPx * f * 40.0 * uB * m).rgb;',
    '    }',
    '    smear /= 6.0;',
    '    out3 = mix(split, max(split, smear), uC * m * 1.6);',
    '  }',

    '  oCol = vec4(clamp(out3, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'shader');
    }
    return s;
  }

  function program(gl, frag) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || 'link');
    }
    return p;
  }

  function rgb(str) {
    var el = document.createElement('span');
    el.style.color = str;
    document.body.appendChild(el);
    var m = getComputedStyle(el).color.match(/[\d.]+/g);
    el.remove();
    if (!m) return [0, 0, 0];
    return [m[0] / 255, m[1] / 255, m[2] / 255];
  }

  function mount(root) {
    var canvas = root.querySelector('canvas');
    var video  = root.querySelector('video');
    /* The frame is the mount point, but the controls sit beside it rather than
       inside it, so the UI is looked up from the figure that holds both. */
    var ui     = root.closest('figure') || root.parentNode;
    var bar    = ui.querySelector('[data-looks]');
    var knobs  = Array.prototype.slice.call(ui.querySelectorAll('[data-knob]'));
    if (!canvas || !video || !bar || knobs.length < 3) return;

    var gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false });
    if (!gl) { root.setAttribute('data-fallback', 'no-webgl2'); video.style.visibility = 'visible'; return; }

    var look = 0;
    var vals = LOOKS[0].defs.slice();

    /* Geometry: one full screen triangle pair, attribute 0. */
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    var pLook  = program(gl, LOOK_FRAG);
    var pState = program(gl, STATE_FRAG);

    var uL = {};
    ['uVid', 'uState', 'uPx', 'uRes', 'uMode', 'uA', 'uB', 'uC', 'uPaper', 'uInk'].forEach(function (n) {
      uL[n] = gl.getUniformLocation(pLook, n);
    });
    var uS = {};
    ['uVid', 'uPrev', 'uGain', 'uDecay', 'uFloor'].forEach(function (n) {
      uS[n] = gl.getUniformLocation(pState, n);
    });

    var vidTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, vidTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    /* Half res state, float if the driver has it. Charge decay at 8 bits
       stalls, so that path subtracts a floor instead of trusting the multiply. */
    var float16 = !!gl.getExtension('EXT_color_buffer_float');
    var stateFloor = float16 ? 0.0 : 1.0 / 255.0;
    var sw = 1, sh = 1;
    var fb = [gl.createFramebuffer(), gl.createFramebuffer()];
    var tex = [gl.createTexture(), gl.createTexture()];
    var cur = 0;

    function allocState(w, h) {
      sw = Math.max(2, Math.round(w / 2));
      sh = Math.max(2, Math.round(h / 2));
      for (var i = 0; i < 2; i++) {
        gl.bindTexture(gl.TEXTURE_2D, tex[i]);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        if (float16) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, sw, sh, 0, gl.RGBA, gl.HALF_FLOAT, null);
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb[i]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex[i], 0);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    var w = 0, h = 0;
    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (!cw || !ch) return;
      var pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw; canvas.height = ph;
        w = cw; h = ch;
        allocState(pw, ph);
      }
    }

    var paper = rgb(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#f4f3f1');
    var ink   = rgb(getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#16150f');

    var haveFrame = false;
    function uploadVideo() {
      if (video.readyState < 2 || !video.videoWidth) return haveFrame;
      gl.bindTexture(gl.TEXTURE_2D, vidTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      haveFrame = true;
      return true;
    }

    function draw() {
      resize();
      if (!uploadVideo()) return;

      /* State pass. Gain and decay come from the Motion sliders when that look
         is up, and sit at a neutral middle otherwise so Bleed always has a
         usable charge without its own controls. */
      var gain  = look === 2 ? 0.5 + vals[0] * 5.0 : 2.4;
      var decay = look === 2 ? 0.80 + vals[1] * 0.19 : 0.90;

      gl.bindFramebuffer(gl.FRAMEBUFFER, fb[1 - cur]);
      gl.viewport(0, 0, sw, sh);
      gl.useProgram(pState);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, vidTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex[cur]);
      gl.uniform1i(uS.uVid, 0);
      gl.uniform1i(uS.uPrev, 1);
      gl.uniform1f(uS.uGain, gain);
      gl.uniform1f(uS.uDecay, decay);
      gl.uniform1f(uS.uFloor, stateFloor);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cur = 1 - cur;

      /* Look pass. */
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(pLook);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, vidTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex[cur]);
      gl.uniform1i(uL.uVid, 0);
      gl.uniform1i(uL.uState, 1);
      gl.uniform2f(uL.uPx, 1 / video.videoWidth, 1 / video.videoHeight);
      gl.uniform2f(uL.uRes, w, h);
      gl.uniform1i(uL.uMode, look);
      gl.uniform1f(uL.uA, vals[0]);
      gl.uniform1f(uL.uB, vals[1]);
      gl.uniform1f(uL.uC, vals[2]);
      gl.uniform3f(uL.uPaper, paper[0], paper[1], paper[2]);
      gl.uniform3f(uL.uInk, ink[0], ink[1], ink[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /* UI. The look row is buttons so it is keyboard reachable; the sliders are
       real range inputs for the same reason. */
    LOOKS.forEach(function (lk, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = lk.name;
      b.className = 'treat-look';
      b.setAttribute('aria-pressed', String(i === 0));
      b.addEventListener('click', function () { select(i); });
      bar.appendChild(b);
    });

    function syncKnobs() {
      var lk = LOOKS[look];
      knobs.forEach(function (k, i) {
        var input = k.querySelector('input');
        var label = k.querySelector('[data-knob-label]');
        var read  = k.querySelector('[data-knob-value]');
        label.textContent = lk.labels[i];
        input.value = String(Math.round(vals[i] * 100));
        read.textContent = String(Math.round(vals[i] * 100)).padStart(3, '0');
      });
    }

    function select(i) {
      look = i;
      vals = LOOKS[i].defs.slice();
      Array.prototype.forEach.call(bar.children, function (b, k) {
        b.setAttribute('aria-pressed', String(k === i));
      });
      syncKnobs();
      if (!running) draw();
    }

    knobs.forEach(function (k, i) {
      var input = k.querySelector('input');
      input.addEventListener('input', function () {
        vals[i] = Number(input.value) / 100;
        k.querySelector('[data-knob-value]').textContent =
          String(input.value).padStart(3, '0');
        if (!running) draw();
      });
    });
    syncKnobs();

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var running = false, raf = 0;

    function frame() {
      draw();
      if (reduced.matches) { running = false; return; }
      raf = requestAnimationFrame(frame);
    }
    function start() {
      if (running) return;
      running = true;
      if (!reduced.matches) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
      raf = requestAnimationFrame(frame);
    }
    function stop() { running = false; cancelAnimationFrame(raf); video.pause(); }

    /* Reduced motion: hold one frame rather than animate. Seek a little way in
       so the held frame is not the black head of the file. */
    if (reduced.matches) {
      video.addEventListener('loadeddata', function () {
        try { video.currentTime = Math.min(2, video.duration || 2); } catch (e) {}
      }, { once: true });
      video.addEventListener('seeked', draw, { once: true });
      video.addEventListener('canplay', draw, { once: true });
    } else {
      video.addEventListener('canplay', start, { once: true });
      start();
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) {
        if (e[0].isIntersecting) { if (!reduced.matches) start(); else draw(); }
        else stop();
      }, { threshold: 0 }).observe(canvas);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else if (!reduced.matches) start();
    });

    window.addEventListener('resize', function () { if (!running) { resize(); draw(); } });
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-treat]'), mount);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
