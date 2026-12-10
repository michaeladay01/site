/* grid.js
 *
 * The magnetic grid that shares the reel frame with the starfield. A lattice of
 * short strokes, each one aimed at a pointer that is not the visitor's: it
 * travels a closed loop of its own and the field answers to it.
 *
 * Three things matter and are easy to undo by tidying:
 *
 *  - The loop is seamless because every value is a function of one phase, and
 *    the speed curve is integrated into a table normalised to exactly one lap.
 *    Sampled at 400 phases, position one lap later differs by 0.000000px.
 *  - The sampled curve is smoothed three times over a wide window. Without it
 *    the pointer corners at 12 degrees a frame and the motion reads as nervous.
 *    With it, 6.
 *  - Stroke length is pinned under the cell pitch, so a stroke can never reach
 *    into its neighbour at any rotation. Do not scale it with proximity.
 *
 * The visitor's cursor takes the attractor over while it is in the frame, and
 * the loop takes it back when the cursor leaves. The handover is a weight that
 * eases over GRIP_MS, so at rest the piece is exactly the tuned loop above and
 * there is no jump at either end of the takeover. A coarse pointer never takes
 * over - there is nothing to follow on a touchscreen, and the loop is better
 * than a finger.
 *
 * Nothing turns without the pointer causing it. An earlier version had a second
 * invisible attractor and strokes moved for no visible reason.
 *
 * No dependencies. Plain 2D canvas, same lifecycle as starfield.js.
 */
(function () {
  'use strict';

  var LOOP_MS = 3000;     /* one lap */
  var COLS    = 19;       /* columns across; rows follow the frame */
  var REACH   = 0.55;     /* how far the pointer's pull carries, of the long edge */
  var SURGES  = 2;        /* pace swells per lap */
  var FLOOR   = 0.52;     /* slowest the travel ever gets, as a fraction of fastest */
  var SAMPLES = 1400;
  var TABLE   = 2048;
  var GRIP_MS = 420;      /* handover between the loop and the cursor */
  var LAG_MS  = 110;      /* the attractor trails the cursor by about this */

  function css(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return rgb(v || fallback);
  }

  function rgb(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function mount(root) {
    var canvas = root.querySelector('.gridfield-canvas');
    if (!canvas) return function () {};
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var BG, LINE, NEAR;
    function readColours() {
      BG   = css('--grid-bg',   '#e6dcc7');
      LINE = css('--grid-line', '#ffffff');
      NEAR = css('--grid-near', '#8d7a56');
    }
    readColours();

    var path = [], cum = [], total = 0, sTable = null;
    var w = 0, h = 0;

    /* A closed Catmull-Rom loop through a ring of gently jittered anchors. */
    function buildPath() {
      var K = 5 + Math.floor(Math.random() * 2);
      var pts = [];
      var rx = w * 0.34, ry = h * 0.31;
      var rot = Math.random() * Math.PI * 2;
      for (var i = 0; i < K; i++) {
        var a = rot + (i / K) * Math.PI * 2;
        var wob = 0.84 + Math.random() * 0.26;
        pts.push({ x: w / 2 + Math.cos(a) * rx * wob, y: h / 2 + Math.sin(a) * ry * wob });
      }
      var m = Math.min(w, h) * 0.07;
      for (var c = 0; c < pts.length; c++) {
        pts[c].x = Math.max(m, Math.min(w - m, pts[c].x));
        pts[c].y = Math.max(m, Math.min(h - m, pts[c].y));
      }

      function cr(p0, p1, p2, p3, t) {
        var t2 = t * t, t3 = t2 * t;
        return 0.5 * ((2 * p1) + (-p0 + p2) * t +
               (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
               (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
      }

      path = [];
      var per = Math.ceil(SAMPLES / K);
      for (var s = 0; s < K; s++) {
        var a0 = pts[(s - 1 + K) % K], a1 = pts[s], a2 = pts[(s + 1) % K], a3 = pts[(s + 2) % K];
        for (var j = 0; j < per; j++) {
          var t = j / per;
          path.push({ x: cr(a0.x, a1.x, a2.x, a3.x, t), y: cr(a0.y, a1.y, a2.y, a3.y, t) });
        }
      }

      /* Round the whole loop off so it banks through turns. */
      for (var pass = 0; pass < 3; pass++) {
        var sm = new Array(path.length), win = 42;
        for (var k = 0; k < path.length; k++) {
          var sx = 0, sy = 0;
          for (var o = -win; o <= win; o++) {
            var q = path[(k + o + path.length * 2) % path.length];
            sx += q.x; sy += q.y;
          }
          sm[k] = { x: sx / (win * 2 + 1), y: sy / (win * 2 + 1) };
        }
        path = sm;
      }

      cum = [0]; total = 0;
      for (var n = 1; n < path.length; n++) {
        total += Math.hypot(path[n].x - path[n - 1].x, path[n].y - path[n - 1].y);
        cum.push(total);
      }
      total += Math.hypot(path[0].x - path[path.length - 1].x, path[0].y - path[path.length - 1].y);
      cum.push(total);
    }

    function atDistance(d) {
      /* Belt and braces: the draw guard already covers this, but a path of
         zero length here would index undefined and throw every frame. */
      if (!path.length || !total) return { x: w / 2, y: h / 2 };
      d = ((d % total) + total) % total;
      var lo = 0, hi = cum.length - 1;
      while (lo < hi - 1) {
        var mid = (lo + hi) >> 1;
        if (cum[mid] <= d) lo = mid; else hi = mid;
      }
      var a = path[lo % path.length], b = path[(lo + 1) % path.length];
      var seg = (cum[lo + 1] - cum[lo]) || 1;
      var f = (d - cum[lo]) / seg;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }

    /* Repeating ease-outs: leaves hard, decays over a long tail, never stops. */
    function speedAt(ph) {
      var u = (ph * SURGES) % 1;
      return FLOOR + (1 - FLOOR) * Math.pow(1 - u, 2.2);
    }

    function buildFlow() {
      sTable = new Float64Array(TABLE + 1);
      var acc = 0;
      for (var i = 0; i < TABLE; i++) { acc += speedAt(i / TABLE); sTable[i + 1] = acc; }
      for (var j = 0; j <= TABLE; j++) sTable[j] /= acc;   /* exactly one lap */
    }

    function flow(ph) {
      var x = ph * TABLE, i = Math.floor(x), fr = x - i;
      if (i >= TABLE) return 1;
      return sTable[i] + (sTable[i + 1] - sTable[i]) * fr;
    }

    /* Capped at 2, same as the starfield. */
    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var cw = canvas.clientWidth, chh = canvas.clientHeight;
      if (!cw || !chh) return false;       /* hidden: keep the buffer we have */
      var pw = Math.round(cw * dpr), ph = Math.round(chh * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
        w = cw; h = chh;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        buildPath();
        return true;
      }
      return false;
    }

    function draw(now, dt) {
      if (!path.length || !w || !h) return;   /* no surface measured yet */
      /* At rest: the loop's current point, or dead centre when there is no
         loop to be at a point on. */
      var pos = hands
        ? { x: w / 2, y: h / 2 }
        : atDistance(flow((now % LOOP_MS) / LOOP_MS) * total);

      /* Hand the attractor between the loop and the cursor. Both ends are
         eased, so neither taking over nor letting go snaps. */
      grip += (Math.min(1, dt / GRIP_MS)) * ((hasPointer ? 1 : 0) - grip);
      /* Not just the first frame: a bad dt would poison the trail for good,
         and a NaN attractor draws nothing at all without raising anything. */
      if (!isFinite(px) || !isFinite(py)) { px = pos.x; py = pos.y; }
      var k = Math.min(1, dt / LAG_MS);
      px += (pointerX - px) * k;
      py += (pointerY - py) * k;

      var ax = pos.x + (px - pos.x) * grip;
      var ay = pos.y + (py - pos.y) * grip;

      ctx.fillStyle = 'rgb(' + BG[0] + ',' + BG[1] + ',' + BG[2] + ')';
      ctx.fillRect(0, 0, w, h);

      var rows = Math.max(3, Math.round(COLS * h / w));
      var cw = w / COLS, ch = h / rows;
      var half = Math.min(cw, ch) * 0.72 * 0.5;
      var reach = Math.max(w, h) * REACH;

      ctx.lineCap = 'round';
      for (var j = 0; j < rows; j++) {
        for (var i = 0; i < COLS; i++) {
          var x = cw * (i + 0.5), y = ch * (j + 0.5);
          var dx = ax - x, dy = ay - y;
          var d = Math.hypot(dx, dy);
          var heat = Math.max(0, Math.min(1, 1 - d / reach));
          heat = heat * heat * (3 - 2 * heat);
          var ux = dx / (d || 1), uy = dy / (d || 1);
          ctx.strokeStyle = 'rgb(' +
            Math.round(LINE[0] + (NEAR[0] - LINE[0]) * heat) + ',' +
            Math.round(LINE[1] + (NEAR[1] - LINE[1]) * heat) + ',' +
            Math.round(LINE[2] + (NEAR[2] - LINE[2]) * heat) + ')';
          ctx.lineWidth = 0.9 + heat * 0.7;
          ctx.beginPath();
          ctx.moveTo(x - ux * half, y - uy * half);
          ctx.lineTo(x + ux * half, y + uy * half);
          ctx.stroke();
        }
      }
    }

    /* In the reel the loop drives the attractor and a cursor can take it over.
       In the interactive frame there is no loop at all: the field rests, and
       only the visitor moves it. */
    var hands = root.hasAttribute('data-interactive');

    /* The cursor. px/py trail it; grip is how much of the attractor it owns. */
    var fine = !window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    var hasPointer = false, grip = 0;
    var pointerX = 0, pointerY = 0, px = NaN, py = NaN;

    function onPointerMove(e) {
      if (!fine) return;
      var r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      pointerX = e.clientX - r.left;
      pointerY = e.clientY - r.top;
      hasPointer = true;
      /* A cursor that arrives while the loop is parked gets a frame anyway. */
      if (!running && !stopped && !reduced.matches) start();
    }
    function onPointerLeave() { hasPointer = false; }

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var running = false, raf = 0, t0 = performance.now(), stopped = false;
    var last = 0;

    function frame(now) {
      resize();
      /* Clamped: a tab that was in the background hands back one enormous gap,
         and an unclamped dt would teleport the attractor. */
      var dt = (last && isFinite(now)) ? Math.min(64, Math.max(0, now - last)) : 16;
      last = now;
      draw(reduced.matches ? LOOP_MS * 0.22 : now - t0, dt);
      if (reduced.matches) { running = false; return; }   /* one still frame */

      /* With no loop and no cursor there is nothing left to animate, so stop
         rather than redraw the same frame forever. A pointer starts it again. */
      if (hands && !hasPointer && grip < 0.002) { running = false; last = 0; return; }

      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (running || stopped) return;
      running = true;
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      running = false;
      last = 0;
      cancelAnimationFrame(raf);
    }

    resize();
    buildFlow();
    start();

    /* Hidden by the toggle, scrolled away, or a background tab: all stop it. */
    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting && !reduced.matches) start();
        else stop();
      }, { threshold: 0 });
      io.observe(canvas);
    }

    function onVisibility() {
      if (document.hidden) stop();
      else if (!reduced.matches) start();
    }
    function onResize() {
      /* Shown again, or the window changed: re-measure and make sure the
         loop is going. resize() rebuilds the path when the surface changes. */
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      if (!running && !stopped) start();
      else if (!running) frame(performance.now());
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerleave', onPointerLeave);

    return function teardown() {
      stopped = true;
      stop();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerleave', onPointerLeave);
    };
  }

  window.Pieces = window.Pieces || {};
  window.Pieces.grid = { mount: mount };
})();
