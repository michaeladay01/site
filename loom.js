/* loom.js
 *
 * A warp of light. Vertical strings run the full height of the frame and bend
 * toward whatever passes behind them, bundling into a bright node and fanning
 * out again, the way a lit string wall behaves when someone walks the length
 * of it.
 *
 * Built after a large format LED piece seen in a phone recording, not copied
 * from it: the behaviour is the subject, not the artwork.
 *
 * How it reads the way it does:
 *
 *  - It is a sheet, not a set of lines. A dense fan of sample columns is warped
 *    and splatted into a low resolution density buffer, so brightness comes out
 *    of how tightly the sheet bunches: a caustic, the way light folds in a
 *    curtain. Drawing strokes instead gives you a harp, which is a different
 *    and much thinner thing.
 *  - The pull is separable. The gaussian in x depends only on the column and
 *    the one in y only on the row, so both are precomputed per frame and the
 *    inner loop is a multiply and an add.
 *  - Three warps, not one: red, green and blue are pulled very slightly
 *    differently, so every fold splits into a prism edge the way real caustics
 *    do. This is where the colour comes from. There is no palette.
 *  - A braid term folds the sheet periodically on top of the node pull, so the
 *    frame fills with crossing caustic cells instead of one lobe. Take it out
 *    and you are back to a smooth and rather boring curtain.
 *  - Both nodes travel Lissajous figures, which close exactly, so the piece
 *    loops with no seam and no bookkeeping.
 *
 * No dependencies. Same lifecycle as starfield.js and grid.js.
 */
(function () {
  'use strict';

  var LOOP_MS  = 16000;
  var STRINGS  = 86;
  var SEGMENTS = 72;
  var PULL     = 1.0;    /* how completely a string gives in to a node */
  var SPREAD_X = 0.26;    /* node reach across the wall, of width */
  var SPREAD_Y = 0.95;    /* node reach up the wall, of height */

  function mount(canvas) {
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var w = 0, h = 0;

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var cw = canvas.clientWidth, chh = canvas.clientHeight;
      var pw = Math.round(cw * dpr), ph = Math.round(chh * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw; canvas.height = ph;
        w = cw; h = chh;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    }

    /* Closed figures: both return to their start at ph = 1 exactly. */
    function nodeA(ph) {
      var t = ph * Math.PI * 2;
      return { x: w * (0.5 + 0.40 * Math.sin(t)), y: h * (0.5 + 0.30 * Math.sin(t * 2 + 0.6)) };
    }
    function nodeB(ph) {
      var t = ph * Math.PI * 2;
      return { x: w * (0.5 + 0.30 * Math.cos(t * 2 + 1.1)), y: h * (0.5 + 0.22 * Math.cos(t * 3)) };
    }
    function nodeC(ph) {
      var t = ph * Math.PI * 2;
      return { x: w * (0.5 + 0.36 * Math.sin(t * 3 + 2.2)), y: h * (0.5 + 0.28 * Math.sin(t + 1.4)) };
    }

    /* The sheet is accumulated into a small density buffer, coloured, then
       scaled up. Working small is what makes a caustic affordable; the blur on
       the way up is doing real work, not hiding anything. */
    var BUF_W = 640, BUF_H = 360;
    var COLUMNS = 1500;

    var fc = document.createElement('canvas');
    var fx = fc.getContext('2d');
    var dens = new Float32Array(BUF_W * BUF_H * 3);
    var img = null;
    var wx = new Float32Array(COLUMNS), wxb = new Float32Array(COLUMNS), wxc = new Float32Array(COLUMNS);
    var wy = new Float32Array(BUF_H), wyb = new Float32Array(BUF_H), wyc = new Float32Array(BUF_H);

    function paintField(ms) {
      var ph = (ms % LOOP_MS) / LOOP_MS;
      var a = nodeA(ph), b = nodeB(ph), c3 = nodeC(ph);

      if (fc.width !== BUF_W || fc.height !== BUF_H) {
        fc.width = BUF_W; fc.height = BUF_H;
        img = fx.createImageData(BUF_W, BUF_H);
      }
      dens.fill(0);

      var ax = a.x / w * BUF_W, ay = a.y / h * BUF_H;
      var bx = b.x / w * BUF_W, by = b.y / h * BUF_H;
      var cx3 = c3.x / w * BUF_W, cy3 = c3.y / h * BUF_H;

      var sx = BUF_W * SPREAD_X, sy = BUF_H * SPREAD_Y;
      var sx2 = 2 * sx * sx, sy2 = 2 * sy * sy;

      for (var i = 0; i < COLUMNS; i++) {
        var x0 = (i + 0.5) * BUF_W / COLUMNS;
        var da = x0 - ax, db = x0 - bx, dc = x0 - cx3;
        wx[i]  = Math.exp(-(da * da) / sx2);
        wxb[i] = Math.exp(-(db * db) / sx2) * 0.78;
        wxc[i] = Math.exp(-(dc * dc) / sx2) * 0.62;
      }
      for (var r = 0; r < BUF_H; r++) {
        var ea = r - ay, eb = r - by, ec = r - cy3;
        wy[r]  = Math.exp(-(ea * ea) / sy2);
        wyb[r] = Math.exp(-(eb * eb) / sy2);
        wyc[r] = Math.exp(-(ec * ec) / sy2);
      }

      /* the braid: a periodic fold whose amplitude follows the nodes, which is
         what turns one gather into a field of crossing cells */
      var braidAmp = BUF_W * 0.055;
      var braidFreq = Math.PI * 2 * 7 / BUF_W;
      var braidSkew = Math.PI * 2 * 1.6 / BUF_H;
      var braidPhase = ph * Math.PI * 2;

      var energy0 = BUF_W / COLUMNS;
      var tone = 0.30;

      for (var col = 0; col < COLUMNS; col++) {
        var cx = (col + 0.5) * BUF_W / COLUMNS;
        var energy = energy0 * (0.45 + 0.55 * Math.abs(Math.sin(col * 2.3994)));
        var pa = wx[col], pb = wxb[col], pc = wxc[col];
        var toA = ax - cx, toB = bx - cx, toC = cx3 - cx;

        for (var row = 0; row < BUF_H; row++) {
          var gA = pa * wy[row], gB = pb * wyb[row], gC = pc * wyc[row];
          var pull = toA * gA + toB * gB + toC * gC;
          var near = gA + gB + gC;
          var braid = braidAmp * Math.sin(cx * braidFreq + row * braidSkew + braidPhase) *
                      (0.22 + 0.78 * Math.min(1, near));

          /* three slightly different warps: the prism edge on every fold */
          for (var ch = 0; ch < 3; ch++) {
            var k = 1 + (ch - 1) * 0.022;
            var x = cx + pull * PULL * k + braid * k;
            if (x < 0 || x >= BUF_W - 1) continue;
            var xi = x | 0, f = x - xi;
            var o = (row * BUF_W + xi) * 3 + ch;
            dens[o]     += energy * (1 - f);
            dens[o + 3] += energy * f;
          }
        }
      }

      var px = img.data;
      for (var p = 0, q = 0; p < BUF_W * BUF_H; p++, q += 3) {
        var er = 1 - Math.exp(-dens[q]     * tone);
        var eg = 1 - Math.exp(-dens[q + 1] * tone);
        var eb2 = 1 - Math.exp(-dens[q + 2] * tone);

        /* the sheet's own colour: blue leaning at rest, warming as it crowds */
        var lum = (er + eg + eb2) / 3;
        var warm = Math.min(1, Math.pow(lum, 2.0) * 1.7);
        var rr = (er * (0.26 + warm * 0.74)) * 255;
        var gg = (eg * (0.36 + warm * 0.52)) * 255;
        var bb = (eb2 * (0.92 - warm * 0.42)) * 255;

        var o4 = p * 4;
        px[o4]     = Math.min(255, rr * 1.35 + warm * 70);
        px[o4 + 1] = Math.min(255, gg * 1.25 + warm * 45);
        px[o4 + 2] = Math.min(255, bb * 1.25);
        px[o4 + 3] = 255 * Math.min(1, lum * 1.45 + 0.04);
      }
      fx.putImageData(img, 0, 0);
    }

    function draw(ms) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.filter = 'none';
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      var bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.42, 0,
                                            w * 0.5, h * 0.42, Math.max(w, h) * 0.78);
      bgGrad.addColorStop(0, '#0a1140');
      bgGrad.addColorStop(0.55, '#060a26');
      bgGrad.addColorStop(1, '#03040f');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      paintField(ms);

      var floorY = h * 0.78;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, floorY, w, h - floorY);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.32;
      ctx.filter = 'blur(8px)';
      ctx.translate(0, floorY * 2);
      ctx.scale(1, -1);
      ctx.drawImage(fc, 0, 0, w, h);
      ctx.restore();

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.filter = 'none';
      var fade = ctx.createLinearGradient(0, floorY, 0, h);
      fade.addColorStop(0, 'rgba(3,4,15,0.25)');
      fade.addColorStop(1, 'rgba(3,4,15,0.92)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, floorY, w, h - floorY);

      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1;
      ctx.drawImage(fc, 0, 0, w, h);
      ctx.globalAlpha = 0.34;
      ctx.filter = 'blur(12px)';
      ctx.drawImage(fc, 0, 0, w, h);
      ctx.globalAlpha = 0.14;
      ctx.filter = 'blur(30px)';
      ctx.drawImage(fc, 0, 0, w, h);

      ctx.filter = 'none';
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      var vig = ctx.createRadialGradient(w / 2, h * 0.46, Math.min(w, h) * 0.2,
                                         w / 2, h * 0.46, Math.max(w, h) * 0.76);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.5)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var running = false, raf = 0, t0 = performance.now();

    function frame(now) {
      resize();
      draw(reduced.matches ? LOOP_MS * 0.17 : now - t0);
      if (reduced.matches) { running = false; return; }
      raf = requestAnimationFrame(frame);
    }
    function start() { if (!running) { running = true; raf = requestAnimationFrame(frame); } }
    function stop() { running = false; cancelAnimationFrame(raf); }

    resize();
    start();

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) {
        if (e[0].isIntersecting && !reduced.matches) start(); else stop();
      }, { threshold: 0 }).observe(canvas);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else if (!reduced.matches) start();
    });
  }

  function init() { mount(document.querySelector('.loom-canvas')); }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
