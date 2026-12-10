/* chips.js — the goal picker, rebuilt from Animation_12_Web.
   ---------------------------------------------------------------------------
   Six chips wrap into four rows. Three of them select in order, hold, then
   deselect in reverse, and the loop restarts from empty.

   The source swaps its icon: a plus when the chip is off, a tick when it is
   on. Here the plus TURNS INTO the tick, through the cross.

   Interpolating four loose endpoints does not work: the plus's two strokes
   CROSS at their middles and the tick's two strokes MEET at an end, so a
   straight tween pulls them apart and the mark comes to pieces halfway.
   Instead both marks are described the same way — two arms at 45 degrees
   either side of a shared point, each with a length behind that point and a
   length in front of it. A cross is equal lengths both ways; a tick is the
   same pair with the two back lengths retracted to nothing and the front
   lengths made unequal. The strokes therefore never stop touching.

   The plus is that cross turned a further 45 degrees, so the whole thing is
   one rotation and one retraction: the turn leads and the arms begin to draw
   back before it finishes, which is what makes it read as a single gesture.
   The two arms turn on clocks a tenth of a span apart and the stroke thins
   as it travels, so the mark goes slightly out of square in flight and
   recovers — it behaves like something with weight rather than a shape being
   interpolated.

   Timings are measured off the source at 60fps, not invented: the three
   selections land at 0.60 / 1.25 / 2.20, the list holds complete for 1.8s,
   and the three releases run 4.00 / 5.15 / 6.05 before a short empty beat
   closes the 6.72s loop.

   The source fills the pill on one flat 220ms crossfade. Here the select is
   three things on three clocks, because they are three different events: the
   pill takes the touch, the mark confirms it, and the chip settles. The pill
   fills fastest and on Standard; the mark follows 40ms behind on Snap, so the
   tick lands into a pill that has already arrived and springs very slightly
   past; the whole chip swells 2.5% and comes back. Deselecting gets none of
   that — it is shorter, flat, and on Standard both ways. Things arriving earn
   a curve; things leaving should just go.

   This file owns the clock and writes opacity, colour mix and the icon's
   geometry. Everything else — size, wrap, padding — is CSS, so the piece
   scales to whatever it is dropped into. */
(function () {
  'use strict';

  var LABELS = [
    'Fall sleep faster',
    'Feel more rested',
    'Reduce night sweats',
    'Reduce snoring',
    'Stay asleep longer',
    'Other'
  ];

  /* Which chips take part, and when. Index into LABELS. */
  var SCRIPT = [
    { i: 0, on: 0.60, off: 6.05 },
    { i: 2, on: 1.25, off: 5.15 },
    { i: 3, on: 2.20, off: 4.00 }
  ];

  var LOOP = 6.72;

  /* Select, in seconds. The 220ms measured off the source is the pill; it is
     stretched a little so it is still filling while the mark overshoots,
     which couples the two instead of letting one finish before the other
     starts. The mark has no duration — a spring settles when it settles. */
  var IN  = { fill: 0.24, markLag: 0.03, pop: 0.38 };
  var OUT = { fill: 0.16, mark: 0.20 };
  var POP = 0.03;           /* the chip's own share of the settle */

  /* The site's Standard curve. Solved rather than approximated: the icon is
     drawn from this value and a cheap approximation shows as a wobble. */
  function bezier(x1, y1, x2, y2) {
    function cx(t, a, b) { return 3 * a * (1 - t) * (1 - t) * t +
                                  3 * b * (1 - t) * t * t + t * t * t; }
    return function (x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      var lo = 0, hi = 1, t = x, i, v;
      for (i = 0; i < 24; i++) {
        t = (lo + hi) / 2;
        v = cx(t, x1, x2);
        if (v < x) lo = t; else hi = t;
      }
      return cx(t, y1, y2);
    };
  }
  var STD  = bezier(0.65, 0, 0.35, 1);   /* between two settled states */

  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  /* Both arms, in a 24 box. D is the unit direction each arm runs in — up and
     to the right, up and to the left. CROSS and TICK hold how far a stroke
     reaches back behind the shared point and forward along D. A cross is
     equal both ways; a tick is the same pair with the back lengths retracted
     to nothing and the front lengths made unequal. The tick's vertex sits
     below the box centre, where the source puts it. */
  var R2 = Math.SQRT1_2;
  var D  = [[R2, -R2], [-R2, -R2]];
  var CROSS = { x: 12,   y: 12,   back: 8, fwd: [8, 8] };
  var TICK  = { x: 10.2, y: 17.6, back: 0, fwd: [13.5, 7.2] };

  /* A damped spring, in real seconds rather than normalised progress,
     because that is what a spring is. zeta under 1 overshoots; omega sets
     how quickly it gets there. These were tuned by rendering the chip — pill
     and mark together — at 36ms intervals and finding the point where no two
     adjacent frames were the same picture. A stiffer pair looked right as a
     curve and still died at 180ms. The turn peaks 13% past at about 220ms
     and is quiet by 450; the arms carry the form so they bounce half as far. */
  function spring(zeta, omega) {
    var wd = omega * Math.sqrt(1 - zeta * zeta);
    return function (t) {
      if (t <= 0) return 0;
      if (t > 1.2) return 1;
      return 1 - Math.exp(-zeta * omega * t) *
        (Math.cos(wd * t) + (zeta * omega / wd) * Math.sin(wd * t));
    };
  }
  var TURN = spring(0.54, 22);   /* the rotation */
  var DRAW = spring(0.70, 21);   /* the arms; less bounce, they carry the form */

  /* Peak speed is found by sampling rather than derived, so the curve can be
     retuned without the stretch silently going out of range. */
  var SPEED_MAX = (function () {
    var m = 0, h = 0.004, t, v;
    for (t = 0; t < 0.9; t += h) {
      v = Math.abs(TURN(t + h) - TURN(t)) / h;
      if (v > m) m = v;
    }
    return m;
  })();
  function turnSpeed(t) {
    var h = 0.004;
    return clamp01(Math.abs(TURN(t + h) - TURN(t)) / h / SPEED_MAX);
  }

  /* Two things were tried here and are worth not trying again. Anticipation
     — winding the mark back before the swing — is invisible on a plus,
     because a plus has four-fold symmetry and a few degrees backwards looks
     exactly like a few degrees forwards. And a bezier shaped to leave fast
     was finished a quarter of the way through its own duration, which is
     what left the tail dead. Hence the spring. */

  /* The two arms do not turn together. The second is 45ms behind the first,
     so through the middle of the move the mark is out of square and rights
     itself as it lands. Both arms pivot about the same point, so they stay
     joined however far their angles drift — the lag costs nothing and is
     most of what makes it feel liquid. In seconds, like the spring. */
  var LAG = [0, 0.045];



  function mount(host) {
    var doc = host.ownerDocument;
    /* the page supplies the stage so the CSS container lives in the sheet */
    var stage = host.querySelector('.ch-stage') || host;

    var cloud = doc.createElement('div');
    cloud.className = 'ch-cloud';

    var chips = LABELS.map(function (text) {
      var el = doc.createElement('span');
      el.className = 'ch-chip';

      var svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'ch-mark');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      var g = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
      var seg = [0, 1].map(function () {
        var p = doc.createElementNS('http://www.w3.org/2000/svg', 'line');
        g.appendChild(p);
        return p;
      });
      svg.appendChild(g);

      var label = doc.createElement('span');
      label.className = 'ch-label';
      label.textContent = text;

      el.appendChild(svg);
      el.appendChild(label);
      cloud.appendChild(el);
      return { el: el, g: g, seg: seg, last: -1, lastMark: -1, lastPop: -1, lastGoo: null };
    });

    stage.appendChild(cloud);

    /* --- drawing ---------------------------------------------------------
       p is 0 off, 1 on. Everything the frame writes is a function of p. */
    /* fill drives the pill and the ink, mark drives the icon, pop is the
       settle. They are separate because they are separately timed. */
    function paint(c, fill, mark, pop, goo) {
      if (Math.abs(fill - c.last) < 0.002 &&
          Math.abs(mark - c.lastMark) < 0.002 &&
          Math.abs(pop - c.lastPop) < 0.002 && goo === c.lastGoo) return;
      c.last = fill; c.lastMark = mark; c.lastPop = pop; c.lastGoo = goo;

      c.el.style.setProperty('--p', clamp01(fill).toFixed(4));
      c.el.style.setProperty('--s', (1 + POP * pop).toFixed(4));

      var p = mark;

      /* The turn owns the whole span; the arms only begin to retract a third
         of the way in, once it is already moving. The mark is therefore never
         parked as a cross — the cross is the shape it is passing through at
         the moment it is travelling fastest. */
      /* On the way in p is SECONDS since the mark started and the springs
         read it directly; on the way out it is already an eased 1..0. */
      var shape = goo ? DRAW(p) : STD(clamp01((p - 0.12) / 0.88));
      var v     = goo ? turnSpeed(p) : 0;

      var x = CROSS.x + (TICK.x - CROSS.x) * shape;
      var y = CROSS.y + (TICK.y - CROSS.y) * shape;
      var back = CROSS.back + (TICK.back - CROSS.back) * shape;

      /* Flung, not rotated: the arms draw out while the turn is quick and
         come back as it lands, and the stroke thins by the same amount it
         lengthens, so the mark keeps its mass throughout. */
      var stretch = 1 + 0.11 * v;
      back *= stretch;

      for (var i = 0; i < 2; i++) {
        /* Each arm carries its own clock, so each gets its own angle. Arms
           are authored at 45 degrees — the mark is a cross at rest — and
           holding one a further -45 is what makes it a plus. */
        var t = goo ? TURN(p - LAG[i]) : p;
        var a = -45 * (1 - t) * Math.PI / 180;
        var ca = Math.cos(a), sa = Math.sin(a);
        var dx = D[i][0] * ca - D[i][1] * sa;
        var dy = D[i][0] * sa + D[i][1] * ca;

        var f = (CROSS.fwd[i] + (TICK.fwd[i] - CROSS.fwd[i]) * shape) * stretch;
        c.seg[i].setAttribute('x1', (x - dx * back).toFixed(2));
        c.seg[i].setAttribute('y1', (y - dy * back).toFixed(2));
        c.seg[i].setAttribute('x2', (x + dx * f).toFixed(2));
        c.seg[i].setAttribute('y2', (y + dy * f).toFixed(2));
      }
      c.g.setAttribute('stroke-width', (2.1 * (1 - 0.16 * v)).toFixed(3));
    }

    function at(time) {
      for (var i = 0; i < SCRIPT.length; i++) {
        var s = SCRIPT[i], dt, fill = 0, mark = 0, pop = 0;

        if (time >= s.on && time < s.off) {
          dt = time - s.on;
          fill = STD(clamp01(dt / IN.fill));
          mark = Math.max(0, dt - IN.markLag);   /* seconds, for the springs */
          /* out and back on one curve, so the swell has the same ease as
             everything else rather than a sine's flat top. */
          var u = clamp01(dt / IN.pop);
          pop = u < 0.5 ? STD(u * 2) : 1 - STD((u - 0.5) * 2);
        } else if (time >= s.off) {
          dt = time - s.off;
          fill = 1 - STD(clamp01(dt / OUT.fill));
          mark = 1 - STD(clamp01(dt / OUT.mark));
        }
        paint(chips[s.i], fill, mark, pop, time >= s.on && time < s.off);
      }
    }

    /* every chip starts drawn as a plus */
    chips.forEach(function (c) { paint(c, 0, 0, 0, false); });

    var raf = 0, t0 = 0, running = false;

    function frame(now) {
      if (!running) return;
      if (!t0) t0 = now;
      at((((now - t0) / 1000) % LOOP + LOOP) % LOOP);
      raf = requestAnimationFrame(frame);
    }
    function start() {
      if (running || reduced.matches) return;
      running = true;
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    function apply() {
      stop();
      /* The still frame is the list complete, not frame zero: an empty picker
         says nothing about what the piece is. */
      if (reduced.matches) at(3.2); else { t0 = 0; start(); }
    }
    apply();
    (reduced.addEventListener ? reduced.addEventListener('change', apply)
                              : reduced.addListener(apply));

    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (e) {
        if (e[0].isIntersecting && !document.hidden) start(); else stop();
      }, { threshold: 0 });
      io.observe(cloud);
    }
    function onVis() { if (document.hidden) stop(); else start(); }
    document.addEventListener('visibilitychange', onVis);

    return function teardown() {
      stop();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      (reduced.removeEventListener ? reduced.removeEventListener('change', apply)
                                   : reduced.removeListener(apply));
      cloud.remove();
    };
  }

  window.Pieces = window.Pieces || {};
  window.Pieces.chips = { mount: mount };
})();
