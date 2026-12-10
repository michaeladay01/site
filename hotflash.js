/* hotflash.js
 *
 * Hot Flash mode, rebuilt in code. Reference: Animation_3_IG.mov (Eight Sleep,
 * 2026) — a near-black frame with heat rising out of the bottom edge, breathing
 * once per loop, and two lines of copy crossing over it.
 *
 * WebGL rather than a CSS gradient, for the same reason starfield.js is:
 * this ramp runs from #020000 to about #7F2210 over the whole height, and at
 * eight bits per channel a red that dark quantises into visible bands - the
 * green and blue channels are only moving through about thirty steps across
 * 1300 pixels. Mixing in linear light at float precision and dithering one
 * step before the framebuffer rounds is what makes it smooth. A noise overlay
 * on a CSS gradient only prints the bands through the noise.
 *
 * The heat is not a straight vertical ramp either. It is a wide ember sitting
 * just below the bottom edge with two slower blobs drifting through it, so the
 * brightest point wanders a little instead of sitting dead centre - which is
 * what stops it reading as a gradient and starts it reading as heat.
 *
 * Colours come off --ember-deep / --ember-hot in the page's CSS, not out of
 * this file.
 *
 * No dependencies. If WebGL is missing the CSS fallback on .hf-scene stands in
 * and the copy still turns over.
 */
(function () {
  'use strict';

  /* The clip is 5.3167s and holds exactly one breath and one turn of the copy,
     so everything below is a fraction of this. The CSS that fades the two
     lines uses the same number; if it changes here it changes there. */
  var LOOP = 5.3167;

  var VERT = 'attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';

  var FRAG = [
    'precision highp float;',
    'uniform vec2  uRes;',
    'uniform float uT;',       /* 0..1 through the loop */
    'uniform vec3  uBase;',    /* the black the frame sits on */
    'uniform vec3  uDeep;',    /* the body red */
    'uniform vec3  uMid;',     /* where it starts turning */
    'uniform vec3  uHot;',     /* the orange core */

    /* Interleaved gradient noise (Jimenez): evenly distributed, no clumping,
       invisible at one 255th. */
    'float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056,0.00583715)))); }',

    /* A gaussian, so there is no stop list anywhere in the image to band on. */
    'float blob(vec2 p, vec2 c, vec2 r){ vec2 d=(p-c)/r; return exp(-dot(d,d)); }',

    /* The ramp is NOT one colour scaled. That was the old rule here and the
       reference disproves it: sampling the board, B/R falls from 0.50 in the
       dark to 0.09 at the core while G/R turns back up to 0.38, so the hue
       travels from a neutral dark through red into orange. Scaling one vector
       cannot do that - it holds the hue fixed by definition, which is exactly
       why the piece could never reach the orange and came out brown.
       Four measured stops, mixed in sRGB (the board was authored in sRGB, so
       mixing in linear light overshoots the middle). */
    'vec3 ramp(float h){',
    '  if (h < 0.55) return mix(uBase, uDeep, h / 0.55);',
    '  if (h < 0.72) return mix(uDeep, uMid, (h - 0.55) / 0.17);',
    '  return mix(uMid, uHot, clamp((h - 0.72) / 0.28, 0.0, 1.0));',
    '}',

    'void main(){',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  float a = uRes.x / uRes.y;',
    '  vec2  p = vec2(uv.x * a, uv.y);',   /* aspect-corrected, y up */

    '  float tau = 6.2831853;',
    '  float q1 = uT*tau;',
    '  float q2 = uT*tau*2.0;',
    '  float q3 = uT*tau*3.0;',

    /* One breath per loop, eased so it hangs at the top rather than running a
       sine straight through. Shallower than it was: the board is a bright
       frame and dropping it to 0.60 took the red out of half the loop. */
    '  float br = 0.5 - 0.5*cos(q1);',
    '  br = br*br*(3.0-2.0*br);',
    '  float breath = mix(0.87, 1.0, br);',

    '  float b = 1.0 - uv.y;',            /* 0 at the top, 1 at the bottom */

    /* The vertical ramp, fitted to the left-hand column of the board, which
       is the part no core reaches: flat black for the top fifth, a smoothstep
       through the body, topping out at 0.66 rather than 1. The top of the
       frame is FLAT black on the board, not a long thin ramp, and the flat is
       what makes the core read as bright. */
    '  float t = clamp((b - 0.19) / 0.76, 0.0, 1.0);',
    '  float rampH = 0.66 * (t*t*(3.0-2.0*t));',

    /* The core: one source, low and to the right, just off the bottom edge.
       The board has exactly one and it is what the whole frame is about, so
       this is a blob again - several of them, or a band of harmonics, is what
       made the last two versions read as weather rather than as a hot spot.
       It drifts across the lower third and swells on a second clock, so the
       brightest point is never twice in the same place. */
    '  float cx   = 0.80 + 0.07*sin(q1 + 0.4);',
    '  float cy   = -0.02 + 0.05*cos(q2 + 1.1);',
    '  float core = (0.40 + 0.06*sin(q2 + 0.7))',
    '             * blob(p, vec2(cx*a, cy), vec2((0.30 + 0.05*cos(q1))*a, 0.20));',

    /* And a cool pocket above it. The board is measurably DARKER at mid height
       on the core side than on the far side - the glow is low and tight, and
       the space over it falls away. Without this the frame reads as lit from
       the corner all the way up. */
    '  float lean = -(0.10 + 0.03*cos(q3 + 2.2))',
    '             * blob(p, vec2((0.80 + 0.10*cos(q2 + 1.7))*a, 0.48 + 0.07*sin(q1 + 2.2)), vec2(0.35*a, 0.22));',

    /* Two smaller embers either side of the core, and a cool one drifting
       between them. These replace a band of sine harmonics that used to live
       here: harmonics undulate the whole line at once, which comes out as
       vertical streaks running up the frame. Round sources at round sizes
       give the same restlessness as lumps of heat instead. Each is on its own
       clock, all of them whole numbers of cycles per loop, so the field
       churns and the clip still joins to itself exactly. */
    '  float side = 0.0;',
    '  side += (0.115 + 0.035*sin(q2 + 1.1))',
    '        * blob(p, vec2((0.29 + 0.13*sin(q1 + 2.4))*a, 0.03 + 0.05*cos(q2)), vec2(0.27*a, 0.17));',
    '  side += (0.075 + 0.030*cos(q3 + 0.4))',
    '        * blob(p, vec2((0.55 + 0.17*cos(q2 + 0.9))*a, 0.11 + 0.06*sin(q3)), vec2(0.20*a, 0.14));',
    '  side -= (0.060 + 0.025*sin(q3 + 1.8))',
    '        * blob(p, vec2((0.42 + 0.20*sin(q2 + 2.7))*a, 0.14 + 0.05*cos(q1)), vec2(0.19*a, 0.15));',

    '  float h = clamp(rampH + core + side + lean, 0.0, 1.0) * breath;',
    '  vec3 col = ramp(h);',

    '  col += (ign(gl_FragCoord.xy) - 0.5) / 255.0;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  function rgb(str, fallback) {
    var m = /(-?[\d.]+)[,\s]+(-?[\d.]+)[,\s]+(-?[\d.]+)/.exec(str || '');
    if (!m) return fallback;
    return [+m[1] / 255, +m[2] / 255, +m[3] / 255];
  }

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }

  /* ---- the copy ------------------------------------------------------
     Driven from this file rather than from @keyframes so that the words and
     the field read one clock. The stylesheet used to carry its own copy of
     LOOP with a comment asking whoever changed it to change it in both
     places, which is not a plan.

     The behaviour is Cash App's, stated in their guidelines: revealed word
     by word, no fade in or out, and the type moves upward to enter and
     upward again to leave. So a word is hidden or it is shown - opacity is
     never a half-measure anywhere in here - and what moves is position: a
     word rises into its place as it arrives, and the stack rolls up a line
     at a time and then off the top.

     Times are fractions of the loop. The two gaps before a roll are the
     beats the line is read in. */
  var WORD  = [0.040, 0.065, 0.090,    /* Hot Flash mode */
               0.225, 0.250, 0.275,    /* Our first Women's */
               0.420, 0.445];          /* sleep initiative */
  var ROLL  = [ { at: 0.170, to: 1 },  /* up one line */
                { at: 0.370, to: 2 },
                { at: 0.840, to: 3.4 } ];  /* and off the top */
  var CLEAR = 0.950;   /* stack back to the top, with the window empty */

  /* One move, one curve, used by every moving thing in the copy. A word
     entering and the stack rolling are the same gesture at two sizes, so
     they take the same time and run on the same easing - if they do not,
     the second line arriving reads as a different animation from the line
     above it making room.

     The duration is off the hot flash source: it runs at 30fps and a line
     settles in about eight of those frames.

     The CURVE is off Animation_1_IG instead, where the incoming card's
     remaining travel measures 0.53 / 0.22 / 0.055 at a quarter, half and
     three quarters of the way through. This form hits that:

         ease(u) = 1 - (1-u)^b * (1 + b*u)        b = 3.7

     Its derivative is b(1+b)u(1-u)^(b-1), which is zero at BOTH ends, so the
     word eases in and eases out. The old 1-(1-u)^4 had its maximum speed at
     u=0: no ease in at all, straight to full pelt and then a hard stop. */
  var RISE = 0.26 / LOOP;                       /* 260ms, as a fraction */
  var EASE_B = 3.7;
  function ease(u) {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    return 1 - Math.pow(1 - u, EASE_B) * (1 + EASE_B * u);
  }

  /* How far a word drops before it rises in. The reference moves a line
     about 0.18 of its cap height, which is small on purpose: the word is
     arriving, not flying. */
  var DROP = 0.16;                              /* em */

  function copy(root) {
    var win = root.querySelector('.hf-copy');
    if (!win) return null;
    var roll = win.querySelector('.hf-roll');
    var words = [].slice.call(win.querySelectorAll('em'));
    var lh = 0, shown = -1, placed = -1;
    var at = [];                                /* last transform written */

    return function (t) {
      if (!lh) {
        var first = win.querySelector('.ln');
        lh = first ? first.offsetHeight : 0;
        if (!lh) return;
      }

      var i, u;

      /* Which words are out, and where each one is in its rise. Past CLEAR
         the stack is above the window, so putting them all away there is
         never seen. */
      var n = 0;
      if (t < CLEAR) { for (i = 0; i < WORD.length; i++) if (t >= WORD[i]) n++; }
      if (n !== shown) {
        for (i = 0; i < words.length; i++) {
          if ((i < n) !== (i < shown)) words[i].classList.toggle('on', i < n);
        }
        shown = n;
      }
      for (i = 0; i < n; i++) {
        u = (t - WORD[i]) / RISE;
        var d = u >= 1 ? 0 : DROP * (1 - ease(u));
        if (at[i] !== d) {
          at[i] = d;
          words[i].style.transform = d ? 'translateY(' + d.toFixed(4) + 'em)' : '';
        }
      }

      /* Where the stack is - same curve, same duration. */
      var y = 0;
      for (i = 0; i < ROLL.length; i++) {
        u = (t - ROLL[i].at) / RISE;
        if (u <= 0) break;
        var from = i ? ROLL[i - 1].to : 0;
        y = u >= 1 ? ROLL[i].to : from + (ROLL[i].to - from) * ease(u);
      }
      if (t >= CLEAR) y = 0;
      if (y !== placed) {
        placed = y;
        roll.style.transform = 'translateY(' + (-y * lh).toFixed(2) + 'px)';
      }
    };
  }

  function mount(root) {
    var scene = root.querySelector('.hf-scene');
    if (!scene) return;
    var canvas = scene.querySelector('.hf-canvas');
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    /* All four measured off the reference board. Fallbacks are the same
       numbers, so a missing stylesheet changes nothing but the tokens. */
    var cs = getComputedStyle(scene);
    var base = rgb(cs.getPropertyValue('--ember-base'), [10/255, 10/255, 10/255]);
    var deep = rgb(cs.getPropertyValue('--ember-deep'), [129/255, 39/255, 22/255]);
    var mid  = rgb(cs.getPropertyValue('--ember-mid'),  [163/255, 53/255, 15/255]);
    var hot  = rgb(cs.getPropertyValue('--ember-hot'),  [221/255, 84/255, 21/255]);

    var say = copy(scene);

    var gl = canvas && (canvas.getContext('webgl', { antialias: false, alpha: false })
                     || canvas.getContext('experimental-webgl', { antialias: false, alpha: false }));
    if (!gl) {
      /* The CSS ground stands in, but the copy still turns over: it is the
         piece's content, not its decoration. */
      scene.setAttribute('data-fallback', '');
      if (!say) return function () {};
      var fr = 0, t0f = 0, live = true;
      (function step(now) {
        if (!live) return;
        if (!t0f) t0f = now;
        say((now - t0f) / 1000 % LOOP / LOOP);
        fr = requestAnimationFrame(step);
      })(performance.now());
      return function () { live = false; cancelAnimationFrame(fr); };
    }

    var prog = gl.createProgram();
    var vs = compile(gl, gl.VERTEX_SHADER, VERT);
    var fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) { scene.setAttribute('data-fallback', ''); return function () {}; }
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    gl.useProgram(prog);

    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    var uRes = gl.getUniformLocation(prog, 'uRes');
    var uT   = gl.getUniformLocation(prog, 'uT');
    gl.uniform3fv(gl.getUniformLocation(prog, 'uBase'), base);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uDeep'), deep);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uMid'),  mid);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uHot'),  hot);

    var w = 0, h = 0;
    function size() {
      /* Capped at 2 — on a 3x phone the extra pixels buy nothing on a ramp
         this soft and cost three times the fill. */
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var cw = Math.round(scene.clientWidth * dpr);
      var ch = Math.round(scene.clientHeight * dpr);
      if (!cw || !ch || (cw === w && ch === h)) return;
      w = cw; h = ch;
      canvas.width = w; canvas.height = h;
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uRes, w, h);
    }

    var raf = 0, running = false, stopped = false, t0 = 0;

    function draw(t) {
      if (say) say(t);
      size();
      if (!w) return;
      gl.uniform1f(uT, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function frame(now) {
      if (!running) return;
      if (!t0) t0 = now;
      draw(((now - t0) / 1000 % LOOP) / LOOP);
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (running || stopped || reduced.matches) return;
      running = true; t0 = 0;
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      running = false;
      cancelAnimationFrame(raf);
    }

    if (reduced.matches) {
      /* The peak of the breath, which is the frame the piece is for, and the
         point in the turn where the whole second line is up. */
      size(); draw(0.62);
    } else {
      start();
    }

    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (e) {
        if (e[0].isIntersecting && !document.hidden) start(); else stop();
      }, { threshold: 0 });
      io.observe(scene);
    }
    function onVis() { if (document.hidden) stop(); else start(); }
    function onResize() { if (scene.clientWidth) { size(); start(); } }
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('resize', onResize);

    return function teardown() {
      stopped = true;
      stop();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('resize', onResize);
      /* See starfield.js: no loseContext(), a lost context cannot be remounted. */
    };
  }

  window.Pieces = window.Pieces || {};
  window.Pieces.hotflash = { mount: mount };
})();
