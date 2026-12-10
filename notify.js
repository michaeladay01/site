/* notify.js
 *
 * Lock screen notifications arriving, rebuilt in code. The notification is
 * Notifications.svg (Eight Sleep, 2026) measured rather than used: that file
 * is one pill, 70KB, and its copy is outlined paths, so nothing in it can be
 * re-set or repeated. Everything below is from it, or from the 393x852 board
 * it was placed on:
 *
 *   pill      354 x 80, radius 16, 19.5 clear each side of a 393 screen
 *             #F5F5F5 at half, over a 40px backdrop blur
 *   icon      38 x 38, radius 8, black, 10 in and 21 down from the pill
 *   text      58 in, 12 down, 286 x 56
 *   title     15px semibold, cap top 15 from the pill
 *   body      15px regular on a 19px pitch, first line 36 from the pill
 *
 * Those are the only numbers in here; the stylesheet turns them into cqw off
 * the screen's width so the piece holds its proportions at any size.
 *
 * The arrival is iOS's, which is worth being exact about because everyone
 * has watched it a thousand times: the pill comes up from under the bottom
 * edge, decelerating hard, and the ones already there are pushed up a slot
 * on the same curve at the same moment. Nothing fades in. A notification
 * leaves only by being pushed off the top of the stack.
 *
 * No dependencies.
 */
(function () {
  'use strict';

  /* The deck. A lock screen does not keep a list of full-size cards: the
     newest one sits at the bottom at full size and the older ones go BEHIND
     it, each a little smaller and peeking a few points above the one in
     front. That is the whole character of the thing and it was the part
     missing - stacking them as separate cards reads as a notification
     centre, or as Android, not as a lock screen.
   
     Behind each other by: */
  var PEEK   = 8;        /* board px of the card behind showing above */
  var SHRINK = 0.045;    /* and how much narrower it gets */
  var DEEP   = 3;        /* cards kept in the deck; past this they are gone */

  /* Scaling about the bottom edge pulls the card's top down by its own
     height times the shrink, so the lift has to pay that back before it can
     buy any peek. 80 is the card height. */
  var LIFT   = 80 * SHRINK + PEEK;

  /* It arrives from under the bottom edge. The card rests 157 up from the
     foot of a 852 screen, so 240 puts it fully outside. */
  var ENTER  = 240;

  /* The arrival, in seconds. iOS springs this; the overshoot is small and
     worth keeping, because without it the card lands dead and the deck
     behind it looks like it was redrawn rather than pushed. */
  var RIDE   = 0.58;
  var GAP    = 2.1;    /* between arrivals */
  var HOLD   = 2.8;    /* after the last one, before the screen clears */
  var FADE   = 0.12;   /* the clear: quick enough to read as a cut, not a fade */

  /* A light spring: ~3% over, settled by the end. */
  function ease(u) {
    if (u >= 1) return 1;
    return 1 - Math.exp(-6.2 * u) * Math.cos(5.0 * u);
  }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function mount(root) {
    var stage = root.querySelector('.nt-screen');
    if (!stage) return function () {};
    var layer = stage.querySelector('.nt-layer');
    var pills = [].slice.call(stage.querySelectorAll('.nt'));
    if (!pills.length) return function () {};
    /* Document order is oldest first, so the newest must sit on top. */
    pills.forEach(function (el, i) { el.style.zIndex = String(i + 1); });

    /* The layer is built at the board's own 393x852 and scaled to the frame
       here rather than in the stylesheet: scale() takes a number and CSS
       cannot divide a container unit down to one, so calc(100cqw / 393)
       silently yields nothing. Doing it in script also means notify.js's
       numbers stay board pixels, which is the point of them. */
    var fit = 0;
    function size() {
      var w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h) return;
      /* Cover, not fit: the screen box is the phone's inner rectangle and
         its aspect is a little squarer than the 393x852 board, so fitting
         would leave a strip of nothing under the plate. Centred, so what
         gets lost is a few pixels off each side rather than all off one. */
      var k = Math.max(w / 393, h / 852);
      if (k === fit) return;
      fit = k;
      layer.style.transform =
        'translateX(' + ((w - 393 * k) / 2).toFixed(2) + 'px) scale(' + k.toFixed(5) + ')';
    }

    var n = pills.length;
    var LOOP = GAP * n + HOLD + FADE;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var last = [];

    /* Board pixels, and a depth in the deck. Depth is fractional on
       purpose: as a card arrives, every card already there travels from
       depth d to d+1 on that same arriving card's curve, so the deck is
       pushed back by the thing pushing it rather than animating after it. */
    function place(t) {
      var i, k;
      for (i = 0; i < n; i++) {
        var u = clamp01((t - GAP * i) / RIDE);

        var depth = 0;
        for (k = i + 1; k < n; k++) depth += ease(clamp01((t - GAP * k) / RIDE));

        var y = (1 - ease(u)) * ENTER - depth * LIFT;
        var sc = 1 - depth * SHRINK;
        var out = t > GAP * n + HOLD
          ? clamp01((t - (GAP * n + HOLD)) / FADE) : 0;

        /* Cards that have fallen out of the back of the deck are gone, the
           way the real one drops them rather than shrinking them away. */
        if (depth > DEEP) out = 1;

        write(i, y, sc, u > 0 ? 1 : 0, out);
      }
    }

    function write(i, y, sc, on, out) {
      var key = y.toFixed(2) + '|' + sc.toFixed(4) + '|' + on + '|' + out.toFixed(3);
      if (last[i] === key) return;
      last[i] = key;
      var el = pills[i];
      el.style.visibility = on ? 'visible' : 'hidden';
      /* The clear at the end of the loop is the only thing in the piece
         that uses opacity, and it is the screen going quiet, not a
         notification fading - they never do that. */
      el.style.opacity = out ? (1 - out).toFixed(3) : '1';
      el.style.transform =
        'translate3d(0,' + y.toFixed(2) + 'px,0) scale(' + sc.toFixed(4) + ')';
    }

    var raf = 0, running = false, stopped = false, t0 = 0;

    function frame(now) {
      if (!running) return;
      if (!t0) t0 = now;
      size();
      place((now - t0) / 1000 % LOOP);
      raf = requestAnimationFrame(frame);
    }
    function start() {
      if (running || stopped || reduced.matches) return;
      running = true; t0 = 0; raf = requestAnimationFrame(frame);
    }
    function stop() { running = false; cancelAnimationFrame(raf); }

    if (reduced.matches) {
      /* all of them in, which is the frame the piece is for */
      size();
      place(GAP * (n - 1) + RIDE);
    } else {
      start();
    }

    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (e) {
        if (e[0].isIntersecting && !document.hidden) start(); else stop();
      }, { threshold: 0 });
      io.observe(stage);
    }
    function onVis() { if (document.hidden) stop(); else start(); }
    function onResize() { size(); }
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('resize', onResize);

    return function teardown() {
      stopped = true; stop();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('resize', onResize);
    };
  }

  window.Pieces = window.Pieces || {};
  window.Pieces.notify = { mount: mount };
})();
