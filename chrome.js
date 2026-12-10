/* chrome.js
 *
 * Six symbols in polished metal, each one melting into the next.
 *
 * What makes metal read as metal is not the shading, it is what it reflects.
 * A chrome surface is almost entirely mirror, so its colour at any point is
 * the environment in the direction the surface bounces the eye. There is no
 * light in this scene and no diffuse term. The shader builds a reflection
 * vector and looks the environment up along it, and everything that reads as
 * "polished" falls out of that.
 *
 * The shapes are not geometry. Each one is drawn once to an offscreen canvas,
 * turned into a signed distance field, and raymarched as a thin extruded
 * sheet. Two things fall out of that choice and both are the point:
 *
 *  - Rounding the edge costs one subtraction, and at this thickness almost the
 *    whole depth is roll. That is what gives a thin sheet its bright wire of
 *    an edge as it turns.
 *  - Two fields mixed together is a real morph, not a cross-fade. Halfway
 *    between a ring and a chevron is a shape that was never drawn: the surface
 *    pulls apart and rejoins as a surface, because what is being interpolated
 *    is distance rather than colour. A cross-dissolve would just show two
 *    ghosts. This is the whole reason to hold the shapes as fields.
 *
 * The fields are exact, not a blur of the coverage - a two pass Felzenszwalb
 * transform over the inside and the outside separately, one subtracted from
 * the other. An approximate field makes the rounding wobble and the morph
 * slide instead of flow.
 *
 * Every symbol here is drawn from primitives in this file. None of them is
 * anybody's trademark, which matters: the piece is a demonstration of a
 * material, and borrowing a famous mark to carry it would make it a
 * demonstration of somebody else's brand.
 *
 * No dependencies. Same lifecycle as the other pieces: mount(root) returns a
 * teardown and the loop parks itself when the piece is off screen.
 */
(function () {
  'use strict';

  var TURN_MS   = 15000;
  var HOLD_MS   = 2600;    /* how long a symbol holds before it starts to go */
  var MORPH_MS  = 1150;    /* and how long it takes to become the next one */
  var HALF      = 1.16;    /* half the symbol's size in object units */
  var THICK     = 0.020;   /* half depth - sheet metal, not a billet */
  var ROUND     = 0.013;   /* edge roll. Most of the depth is roll at this
                              thickness, which is what gives a thin sheet its
                              bright wire of an edge. */
  /* The field is a byte, so one level is SPREAD_PX/128 of a pixel. Against an
     edge roll this fine, a wide spread quantises the roll into steps and the
     silhouette comes back serrated - which is what 56 did. Keep the spread
     just wide enough to march on and spend the precision on the edge. */
  var SPREAD_PX = 26;
  var TILE      = 512;     /* one symbol, square */
  var PAD       = 104;     /* keep every shape clear of its tile edge, or the
                              field runs out before the distance does */

  /* ---- the symbols ------------------------------------------------------
   *
   * Drawn, not traced. Each takes a context already translated to the middle
   * of its tile, with r as the radius it may use. White on black; only the
   * coverage matters.
   */

  function star(ctx, r) {
    /* Her own four point star, the one the Eight Sleep piece draws, as four
       cubics on a 100 unit radius. */
    var k = r / 100;
    ctx.beginPath();
    ctx.moveTo(0, -100 * k);
    ctx.bezierCurveTo(4*k, -42*k, 42*k, -4*k, 100*k, 0);
    ctx.bezierCurveTo(42*k, 4*k, 4*k, 42*k, 0, 100*k);
    ctx.bezierCurveTo(-4*k, 42*k, -42*k, 4*k, -100*k, 0);
    ctx.bezierCurveTo(-42*k, -4*k, -4*k, -42*k, 0, -100*k);
    ctx.fill();
  }

  function ring(ctx, r) {
    ctx.lineWidth = r * 0.34;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
    ctx.stroke();
  }

  function arc(ctx, r) {
    ctx.lineCap = 'round';
    ctx.lineWidth = r * 0.34;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, -Math.PI * 0.62, Math.PI * 1.06);
    ctx.stroke();
  }

  function chevron(ctx, r) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = r * 0.34;
    ctx.beginPath();
    ctx.moveTo(-r * 0.58, -r * 0.44);
    ctx.lineTo(r * 0.24, r * 0.38);
    ctx.lineTo(-r * 0.58, r * 0.38);
    ctx.moveTo(r * 0.24, -r * 0.44);
    ctx.lineTo(r * 0.24, r * 0.38);
    ctx.stroke();
  }

  function spiral(ctx, r) {
    /* A quarter turn per step, each radius the sum of the two before it, which
       is the same rule the umbrella sheet is built on. */
    ctx.lineCap = 'round';
    ctx.lineWidth = r * 0.3;
    ctx.beginPath();
    var a = 0, R = r * 0.14, prev = r * 0.085;
    ctx.moveTo(R, 0);
    for (var i = 0; i < 260; i++) {
      var t = i / 260;
      var ang = t * Math.PI * 2.6;
      var rad = r * 0.1 * Math.pow(1.618, ang / (Math.PI / 2)) * 0.62;
      if (rad > r * 0.82) break;
      ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
    ctx.stroke();
    void a; void R; void prev;
  }

  function lens(ctx, r) {
    /* The overlap of two circles - a vesica. It is the one shape here with a
       point at each end, and the points are what the morph pulls on. */
    var d = r * 0.46, R = r * 0.86;
    ctx.save();
    ctx.beginPath();
    ctx.arc(-d, 0, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.beginPath();
    ctx.arc(d, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  var SYMBOLS = [star, ring, chevron, lens, spiral, arc];

  /* ---- your own symbols -------------------------------------------------
   *
   * Drop SVGs in media/symbols/ and list them here, and they replace the
   * drawn set above. Anything with a viewBox works; every <path>, <circle>,
   * <rect>, <ellipse>, <polygon> and <polyline> in the file is taken, scaled
   * to fit its tile and centred. Only the silhouette survives - the piece is
   * a solid sheet of metal in that shape, so fills, strokes and colours in
   * the file are ignored.
   *
   * Two things to know before you fill this in:
   *
   *  - A shape with a counter in it (a ring, a letter, anything with a hole)
   *    needs its hole wound the other way round, which is how a real SVG is
   *    normally authored. It is filled even-odd here, so a hole drawn the
   *    same direction as its outside will come out solid.
   *  - Hairlines vanish. The edge roll is about a fiftieth of the symbol's
   *    width, so anything thinner than that is all roll and no face, and it
   *    reads as a wire rather than as a cut shape.
   */
  var SVGS = [
    /* 'media/symbols/your-mark.svg', */
  ];

  function fromSvg(text) {
    var doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    var svg = doc.querySelector('svg');
    if (!svg || doc.querySelector('parsererror')) return null;

    var box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (box.length !== 4 || box.some(isNaN)) {
      box = [0, 0, parseFloat(svg.getAttribute('width')) || 100,
                   parseFloat(svg.getAttribute('height')) || 100];
    }

    /* Everything in the file becomes one path, because the shape wanted is
       the silhouette of the whole mark and not each piece of it. */
    var d = '';
    Array.prototype.forEach.call(svg.querySelectorAll('path'), function (el) {
      d += ' ' + (el.getAttribute('d') || '');
    });
    Array.prototype.forEach.call(svg.querySelectorAll('circle,ellipse'), function (el) {
      var cx = +el.getAttribute('cx') || 0, cy = +el.getAttribute('cy') || 0;
      var rx = +(el.getAttribute('rx') || el.getAttribute('r')) || 0;
      var ry = +(el.getAttribute('ry') || el.getAttribute('r')) || 0;
      d += ' M' + (cx - rx) + ',' + cy +
           'a' + rx + ',' + ry + ' 0 1,0 ' + (rx * 2) + ',0' +
           'a' + rx + ',' + ry + ' 0 1,0 ' + (-rx * 2) + ',0z';
    });
    Array.prototype.forEach.call(svg.querySelectorAll('rect'), function (el) {
      var x = +el.getAttribute('x') || 0, y = +el.getAttribute('y') || 0;
      var rw = +el.getAttribute('width') || 0, rh = +el.getAttribute('height') || 0;
      d += ' M' + x + ',' + y + 'h' + rw + 'v' + rh + 'h' + (-rw) + 'z';
    });
    Array.prototype.forEach.call(svg.querySelectorAll('polygon,polyline'), function (el) {
      var pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
      for (var i = 0; i + 1 < pts.length; i += 2) {
        d += (i ? 'L' : 'M') + pts[i] + ',' + pts[i + 1];
      }
      if (el.tagName.toLowerCase() === 'polygon') d += 'z';
    });
    if (!d.trim() || !window.Path2D) return null;

    var p2 = new Path2D(d);
    return function (ctx, r) {
      /* Fit the viewBox inside the tile and centre it, keeping the aspect. */
      var k = Math.min(r * 2 / box[2], r * 2 / box[3]);
      ctx.save();
      ctx.scale(k, k);
      ctx.translate(-box[0] - box[2] / 2, -box[1] - box[3] / 2);
      ctx.fill(p2, 'evenodd');
      ctx.restore();
    };
  }

  /* Hand back whatever is actually available: the files if they load, the
     drawn set if they do not. A symbol that 404s should cost a gap in the
     cycle, not a blank frame. */
  function load(done) {
    if (!SVGS.length || !window.fetch || !window.DOMParser) { done(SYMBOLS); return; }
    Promise.all(SVGS.map(function (url) {
      return fetch(url).then(function (r) {
        return r.ok ? r.text() : null;
      }).then(fromSvg, function () { return null; });
    })).then(function (drawn) {
      var ok = drawn.filter(Boolean);
      if (ok.length !== SVGS.length && window.console) {
        console.warn('chrome.js: ' + (SVGS.length - ok.length) + ' of ' +
                     SVGS.length + ' symbols did not load');
      }
      done(ok.length ? ok : SYMBOLS);
    }, function () { done(SYMBOLS); });
  }

  /* ---- the distance field ---------------------------------------------- */

  /* Exact squared euclidean distance transform, one row at a time. The lower
     envelope of a set of parabolas, which is linear in the length of the row
     rather than quadratic - the naive version is unusable at this size. */
  function edt1d(f, n, d, v, z) {
    var k = 0;
    v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (var q = 1; q < n; q++) {
      var s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
    }
    k = 0;
    for (q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  }

  function edt2d(mask, w, h) {
    var INF = 1e20;
    var f = new Float64Array(Math.max(w, h));
    var d = new Float64Array(Math.max(w, h));
    var v = new Int32Array(Math.max(w, h));
    var z = new Float64Array(Math.max(w, h) + 1);
    var out = new Float64Array(w * h);
    var x, y;

    for (x = 0; x < w; x++) {
      for (y = 0; y < h; y++) f[y] = mask[y * w + x] ? 0 : INF;
      edt1d(f, h, d, v, z);
      for (y = 0; y < h; y++) out[y * w + x] = d[y];
    }
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) f[x] = out[y * w + x];
      edt1d(f, w, d, v, z);
      for (x = 0; x < w; x++) out[y * w + x] = Math.sqrt(d[x]);
    }
    return out;
  }

  /* Every symbol into one atlas, stacked, so there is a single texture and the
     morph is two samples of it rather than two bound units. */
  function atlas(symbols) {
    var n = symbols.length;
    var w = TILE, h = TILE * n;
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    var r = TILE / 2 - PAD;
    for (var i = 0; i < n; i++) {
      ctx.save();
      ctx.translate(TILE / 2, TILE * i + TILE / 2);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#fff';
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'miter';
      symbols[i](ctx, r);
      ctx.restore();
    }

    var px = ctx.getImageData(0, 0, w, h).data;
    var bytes = new Uint8Array(w * h);

    /* Each tile gets its own transform. Running one over the whole atlas would
       let a shape measure its distance to its neighbour in the row above. */
    var inside = new Uint8Array(w * TILE), outside = new Uint8Array(w * TILE);
    for (i = 0; i < n; i++) {
      var base = i * TILE * w;
      for (var j = 0; j < w * TILE; j++) {
        var on = px[(base + j) * 4] > 127;
        inside[j] = on ? 1 : 0;
        outside[j] = on ? 0 : 1;
      }
      var dOut = edt2d(inside, w, TILE);    /* outside -> the shape */
      var dIn  = edt2d(outside, w, TILE);   /* inside  -> the edge  */
      for (j = 0; j < w * TILE; j++) {
        var sd = inside[j] ? -dIn[j] : dOut[j];
        var v = sd / SPREAD_PX * 0.5 + 0.5;
        bytes[base + j] = Math.max(0, Math.min(255, Math.round(v * 255)));
      }
    }
    return { bytes: bytes, w: w, h: h, n: n };
  }

  /* ---- shaders --------------------------------------------------------- */

  var VERT = [
    'attribute vec2 aPos;',
    'varying vec2 vNdc;',
    'void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }'
  ].join('\n');

  var FRAG = [
    'precision highp float;',
    'varying vec2 vNdc;',
    'uniform vec2 uRes;',
    'uniform float uAspect, uTanHalf;',
    'uniform vec3 uEye;',
    'uniform mat3 uInv;',           /* world -> object */
    'uniform mat3 uFwd;',           /* object -> world */
    'uniform sampler2D uSdf;',
    'uniform float uHalf;',         /* half extent of a tile, object units */
    'uniform float uSpread, uThick, uRound, uEps;',
    'uniform float uTiles, uA, uB, uMix;',
    'uniform vec3 uSky, uHorizon, uGround, uSun;',

    /* The word as a 2D distance, in object space. Outside the field's own
       rectangle the honest answer is the distance to that rectangle, which is
       always an underestimate of the distance to a letter - so the march can
       use it without ever stepping through anything. */
    /* One tile of the atlas, as a 2D distance in object space. */
    'float tile(vec2 p, float i) {',
    '  vec2 q = abs(p) - vec2(uHalf);',
    '  float out2 = length(max(q, 0.0));',
    /*  Always sample, clamped, and add the distance to the tile's own square.
        Bailing out early with that distance alone put a zero all the way round
        the border, and a zero is a surface - the march hit it and drew a box.
        The tiles are padded, so a clamped sample out there is already a large
        positive and the sum stays honest. */
    '  vec2 uv = clamp(p / (2.0 * uHalf) + 0.5, 0.0, 1.0);',
    '  uv.y = 1.0 - uv.y;',                 /* the canvas has y running down */
    '  uv.y = (i + uv.y) / uTiles;',
    '  return (texture2D(uSdf, uv).r - 0.5) * uSpread + out2;',
    '}',

    /* The morph. Mixing two distances is not mixing two pictures: the halfway
       surface is a real surface, and it tears and rejoins on its own. */
    'float sd2(vec2 p) {',
    '  return mix(tile(p, uA), tile(p, uB), uMix);',
    '}',

    /* Extrude it, and roll the edge where the face meets the wall. */
    'float map(vec3 p) {',
    '  vec2 w = vec2(sd2(p.xy), abs(p.z) - uThick) + uRound;',
    '  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - uRound;',
    '}',

    /* The step has to be wider than one texel of the field. Below that the
       gradient reads the byte quantisation instead of the shape, and the flat
       faces come back ribbed - which is exactly what the first build did. */
    'vec3 normalAt(vec3 p) {',
    '  vec2 e = vec2(uEps, 0.0);',
    '  return normalize(vec3(',
    '    map(p + e.xyy) - map(p - e.xyy),',
    '    map(p + e.yxy) - map(p - e.yxy),',
    '    map(p + e.yyx) - map(p - e.yyx)));',
    '}',

    'vec3 env(vec3 d, float blur) {',
    '  float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);',
    '  float band = smoothstep(0.5 - 0.06 - blur, 0.5 + 0.06 + blur, h);',
    '  vec3 below = mix(uGround * 0.35, uGround, smoothstep(0.0, 0.5, h));',
    '  vec3 above = mix(uHorizon, uSky, smoothstep(0.5, 1.0, h));',
    '  vec3 c = mix(below, above, band);',
    '  vec3 sun = normalize(vec3(-0.42, 0.26, 0.86));',
    '  float s = max(dot(d, sun), 0.0);',
    '  c += uSun * pow(s, mix(220.0, 14.0, blur)) * 1.6;',
    '  c += vec3(1.0) * pow(max(0.0, d.y), mix(46.0, 8.0, blur)) * 0.5;',
    '  c += vec3(1.0) * pow(max(0.0, -d.x * 0.6 + d.y * 0.8), mix(70.0, 12.0, blur)) * 0.3;',
    '  return c;',
    '}',

    'void main() {',
    '  vec3 rd = normalize(vec3(vNdc.x * uAspect * uTanHalf, vNdc.y * uTanHalf, -1.0));',
    /*  Into the word's own frame, so the march never has to rotate anything. */
    '  vec3 ro = uInv * uEye;',
    '  rd = uInv * rd;',

    '  float t = 0.0;',
    '  float hit = 0.0;',
    '  for (int i = 0; i < 128; i++) {',
    '    vec3 p = ro + rd * t;',
    '    float d = map(p);',
    '    if (d < 0.0009) { hit = 1.0; break; }',
    '    t += d;',
    '    if (t > 9.0) break;',
    '  }',

    '  if (hit < 0.5) { gl_FragColor = vec4(0.031, 0.035, 0.043, 1.0); return; }',

    '  vec3 p = ro + rd * t;',
    '  vec3 N = uFwd * normalAt(p);',
    '  vec3 V = uFwd * rd;',
    '  vec3 R = reflect(V, N);',

    '  float f = pow(1.0 - max(dot(-V, N), 0.0), 5.0);',
    '  float refl = mix(0.72, 1.0, f);',

    '  float spread = 0.016 * (0.25 + f);',
    '  vec3 c;',
    '  c.r = env(normalize(R + N * spread), 0.05).r;',
    '  c.g = env(R, 0.05).g;',
    '  c.b = env(normalize(R - N * spread), 0.05).b;',
    '  c += env(R, 0.42) * 0.22;',
    '  c *= refl;',
    /*  No tint. The only colour left on the object is the thread the
        dispersion puts on its edges. */

    /*  Filmic-ish roll off, so the hot reflections keep their shape rather
        than clipping to a flat white blob. */
    '  c = c / (c + vec3(0.86)) * 1.42;',
    '  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));',

    /*  Dither: these gradients are long and shallow and band badly on an 8 bit
        buffer without it. */
    '  float d8 = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);',
    '  c += (d8 - 0.5) / 255.0;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  /* ---- maths ----------------------------------------------------------- */

  /* Only ever a rotation, so the inverse is the transpose and there is no
     reason to invert anything. */
  function rot(yaw, pitch, roll) {
    var cy = Math.cos(yaw), sy = Math.sin(yaw);
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    var cr = Math.cos(roll), sr = Math.sin(roll);
    var ry = [cy,0,-sy, 0,1,0, sy,0,cy];
    var rx = [1,0,0, 0,cp,sp, 0,-sp,cp];
    var rz = [cr,sr,0, -sr,cr,0, 0,0,1];
    return m3(m3(ry, rx), rz);
  }
  function m3(a, b) {
    var o = new Float32Array(9);
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) {
      o[i * 3 + j] = a[j] * b[i * 3] + a[3 + j] * b[i * 3 + 1] + a[6 + j] * b[i * 3 + 2];
    }
    return o;
  }
  function transpose(m) {
    return new Float32Array([m[0],m[3],m[6], m[1],m[4],m[7], m[2],m[5],m[8]]);
  }

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      if (window.console) console.error(gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function rgb(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    var h = v.replace('#', '');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    var n = parseInt(h, 16);
    /* to linear, because the shader mixes light and not paint */
    return [((n>>16)&255)/255, ((n>>8)&255)/255, (n&255)/255].map(function (c) {
      return Math.pow(c, 2.2);
    });
  }

  function mount(root) {
    /* In the reel it turns on its own. In the interactive frame the cursor
       turns it, and it only drifts when nobody is holding it. */
    var hands = root.hasAttribute('data-interactive');
    var canvas = root.querySelector('.chrome-canvas');
    if (!canvas) return function () {};
    var gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false });
    if (!gl) return function () {};

    var vs = compile(gl, gl.VERTEX_SHADER, VERT);
    var fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return function () {};
    var prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (window.console) console.error(gl.getProgramInfoLog(prog));
      return function () {};
    }
    gl.useProgram(prog);

    var U = {};
    ['uRes','uAspect','uTanHalf','uEye','uInv','uFwd','uSdf','uHalf','uSpread',
     'uThick','uRound','uEps','uTiles','uA','uB','uMix',
     'uSky','uHorizon','uGround','uSun']
      .forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });

    var quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    var tex = gl.createTexture();
    var A = null;

    /* Declared up here because load() calls back synchronously when there is
       nothing to fetch, and that callback starts the loop. Left further down,
       these were still undefined when it ran and the whole piece threw on
       mount - with no symbols configured, which is the default. */
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var running = false, raf = 0, t0 = performance.now(), stopped = false;
    var last = 0;

    /* The symbols may have to be fetched, so nothing can be drawn until the
       atlas exists. Until then the piece is its own background, which is what
       it would be between two frames anyway. */
    load(function (symbols) {
      A = atlas(symbols);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, A.w, A.h, 0,
                    gl.LUMINANCE, gl.UNSIGNED_BYTE, A.bytes);
      /* Clamped and unmipped: the atlas is not tileable and a mipmap of a
         distance field is not a distance field. */
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      var unit = HALF * 2 / A.w;            /* object units per atlas pixel */
      gl.useProgram(prog);
      gl.uniform1i(U.uSdf, 0);
      gl.uniform1f(U.uHalf, HALF);
      gl.uniform1f(U.uSpread, SPREAD_PX * unit);
      gl.uniform1f(U.uThick, THICK);
      gl.uniform1f(U.uRound, ROUND);
      gl.uniform1f(U.uEps, Math.max(0.0016, unit * 1.8));
      gl.uniform1f(U.uTiles, A.n);
      if (!running && !stopped && !reduced.matches) start();
    });

    var sky, horizon, ground, sun;
    function readColours() {
      sky     = rgb('--chrome-sky',     '#9a9a9a');
      horizon = rgb('--chrome-horizon', '#f2f2f2');
      ground  = rgb('--chrome-ground',  '#2a2a2a');
      sun     = rgb('--chrome-sun',     '#ffffff');
    }
    readColours();

    /* The field texture is where the detail lives, so the buffer itself can
       sit below the display: a raymarch is per pixel and the cost is all in
       how many there are. */
    var w = 0, h = 0;
    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      var cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (!cw || !ch) return;                 /* hidden: keep the buffer */
      var pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw; canvas.height = ph;
      }
      w = cw; h = ch;
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    var EYE = [0, 0, 4.0];
    var TAN_HALF = Math.tan(0.46 / 2);

    var wantYaw = 0, wantPitch = 0, yaw = 0, pitch = 0;
    var holding = false;
    var fine = !window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    function onPointerMove(e) {
      if (!fine) return;
      var r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      /* Half a turn across the frame and a quarter up and down. Further than
         that and the word spends its time edge on, which is nothing to look at. */
      wantYaw = ((e.clientX - r.left) / r.width - 0.5) * Math.PI * 0.62;
      wantPitch = ((e.clientY - r.top) / r.height - 0.5) * Math.PI * 0.34;
      holding = true;
      if (!running && !stopped && !reduced.matches) start();
    }
    function onPointerLeave() { holding = false; }

    /* Smoothstep on the morph. Linear reads as a machine easing one shape into
       another; this one leaves and arrives at rest, which is what makes it
       look like the metal decided to move. */
    function ease(x) { return x * x * (3.0 - 2.0 * x); }

    function draw(now, dt) {
      if (!w || !h || !A) return;
      var t = now / TURN_MS * Math.PI * 2;
      var roll = 0;

      var step = HOLD_MS + MORPH_MS;
      var at = now / step;
      var from = Math.floor(at) % A.n;
      var into = (from + 1) % A.n;
      var within = (at - Math.floor(at)) * step;
      var mix = within <= HOLD_MS ? 0 : ease((within - HOLD_MS) / MORPH_MS);
      gl.uniform1f(U.uA, from);
      gl.uniform1f(U.uB, into);
      gl.uniform1f(U.uMix, mix);

      if (hands) {
        /* Let go and it keeps drifting rather than parking dead ahead - metal
           is only worth looking at while it is moving. */
        if (!holding) {
          wantYaw = Math.sin(t * 0.8) * 0.5;
          wantPitch = Math.sin(t * 0.53) * 0.16;
        }
        var k = Math.min(1, dt / (holding ? 220 : 900));
        yaw += (wantYaw - yaw) * k;
        pitch += (wantPitch - pitch) * k;
        roll = Math.sin(t * 0.31) * 0.05;
      } else {
        /* Two axes at rates that do not divide into each other, so the pose
           never repeats inside the time anyone watches. */
        yaw = Math.sin(t) * 0.72;
        pitch = Math.sin(t * 0.47) * 0.26;
        roll = Math.sin(t * 0.29) * 0.07;
      }

      var fwd = rot(yaw, pitch, roll);
      gl.uniformMatrix3fv(U.uFwd, false, fwd);
      gl.uniformMatrix3fv(U.uInv, false, transpose(fwd));
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uAspect, w / h);
      gl.uniform1f(U.uTanHalf, TAN_HALF);
      gl.uniform3fv(U.uEye, EYE);
      gl.uniform3fv(U.uSky, sky);
      gl.uniform3fv(U.uHorizon, horizon);
      gl.uniform3fv(U.uGround, ground);
      gl.uniform3fv(U.uSun, sun);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }


    function frame(now) {
      resize();
      /* Clamped: a tab handed back after a spell in the background reports one
         enormous gap, and the ease would jump the whole way in a frame. */
      var dt = (last && isFinite(now)) ? Math.min(64, Math.max(0, now - last)) : 16;
      last = now;
      draw(reduced.matches ? TURN_MS * 0.09 : now - t0, dt);
      if (reduced.matches) { running = false; return; }   /* one still pose */
      raf = requestAnimationFrame(frame);
    }
    function start() {
      if (running || stopped) return;
      running = true;
      raf = requestAnimationFrame(frame);
    }
    function stop() { running = false; last = 0; cancelAnimationFrame(raf); }

    resize();
    start();

    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (e) {
        if (e[0].isIntersecting && !reduced.matches) start(); else stop();
      }, { threshold: 0 });
      io.observe(canvas);
    }

    function onVisibility() {
      if (document.hidden) stop(); else if (!reduced.matches) start();
    }
    function onResize() {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      if (!running && !stopped) start();
      else if (!running) frame(performance.now());
    }
    var scheme = window.matchMedia('(prefers-color-scheme: dark)');
    function onScheme() { readColours(); }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);
    if (scheme.addEventListener) scheme.addEventListener('change', onScheme);
    if (hands) {
      root.addEventListener('pointermove', onPointerMove);
      root.addEventListener('pointerleave', onPointerLeave);
    }

    return function teardown() {
      stopped = true;
      stop();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      if (scheme.removeEventListener) scheme.removeEventListener('change', onScheme);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerleave', onPointerLeave);
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    };
  }

  window.Pieces = window.Pieces || {};
  window.Pieces.chrome = { mount: mount };
})();
