/* lines.js
 *
 * Three lines, and every icon is made of them.
 *
 * The morph bench next door takes arbitrary icons and tries to find a
 * correspondence between them after the fact. It can only ever guess, because
 * two icons drawn independently have no shared parts - which is why an SF
 * Symbol pair collapses and regrows rather than turning into anything. This
 * file takes the opposite position, after benji.org/morphing-icons-with-claude:
 * constrain the icons so the correspondence is authored, not inferred.
 *
 * Every icon is exactly three segments, in a fixed order. Line 1 of any icon
 * becomes line 1 of any other. An icon that needs fewer collapses the spare
 * ones to the centre at zero opacity, so they are still there, still being
 * animated, just not visible - the menu's third bar does not vanish on the way
 * to equals, it shrinks into the middle and waits.
 *
 * Two things that are not in the source article, and are the reason this does
 * not look like a tween:
 *
 *  - Rotation is rotation. Icons that are the same drawing at a different
 *    angle share one definition and differ by a number, and a morph inside
 *    that group animates the angle while the geometry stays rigid. Four
 *    chevrons are one chevron. Plus and close are one cross, 45 degrees apart.
 *    Interpolating those coordinates instead gives the mush this whole file
 *    exists to avoid: the two arms shorten, pass through a blurred X, and grow
 *    back.
 *  - Across groups, each side's angle is baked into its coordinates before
 *    anything moves, so a morph from a rotated icon travels from where it
 *    actually is rather than spinning back to its definition first.
 *
 * The lines stagger. They are one clock with an offset per line, which is the
 * difference between three things moving and one thing moving.
 *
 * Where this leaves the article behind: a segment here carries a fifth number,
 * its bend. Straight segments can only ever draw the same generic set - every
 * three-line alphabet lands on menus, chevrons and arrows, because that is all
 * straight lines say. A bend is the signed distance from the chord's middle to
 * the curve's, so zero is the article's straight line and the rest is new
 * vocabulary: circles, lids, waves, an easing curve. It costs one lerp, and it
 * buys the move nothing line-based can do - a flat bar bowing into an arc
 * without ever breaking.
 *
 * Arc geometry is derived, never typed. Every curved icon here is a call to
 * arc(), so a circle is three 120 degree sweeps of one radius rather than six
 * hand-placed coordinates and a control point nobody can check.
 *
 * No dependencies: the source article reaches for Motion, and this is a dozen
 * lines of lerp against the page's own easing curves.
 */
(function () {
  'use strict';

  var C = [12, 12, 12, 12, 0];       /* collapsed: the centre of the 24 box */

  /* A segment is [x1, y1, x2, y2, bend]. `bend` is the sagitta - how far the
     curve's middle sits off the chord's middle, measured along the chord's
     left normal - so a bend of 0 is a straight line and the sign says which
     way it bows. Rendering it is one quadratic: a quadratic's midpoint is a
     quarter of each end plus half the control, so the control point has to sit
     at twice the bend to land the curve where the bend says. */
  function bendOf(seg) { return seg.length > 4 ? seg[4] : 0; }

  function segPath(s) {
    var x1 = s[0], y1 = s[1], x2 = s[2], y2 = s[3], b = bendOf(s);
    var d = 'M' + x1.toFixed(2) + ' ' + y1.toFixed(2);
    if (!b) return d + 'L' + x2.toFixed(2) + ' ' + y2.toFixed(2);
    var dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len;                 /* left normal */
    var cx = (x1 + x2) / 2 + nx * 2 * b;
    var cy = (y1 + y2) / 2 + ny * 2 * b;
    return d + 'Q' + cx.toFixed(2) + ' ' + cy.toFixed(2) +
           ' ' + x2.toFixed(2) + ' ' + y2.toFixed(2);
  }

  /* A circular arc, as a segment. The bend is measured rather than reasoned
     about: take the real arc's midpoint, drop it onto the chord's left normal,
     and whatever signed distance comes back is the number. */
  var MID = 12;
  function arc(r, a0, a1, cx, cy) {
    cx = cx === undefined ? MID : cx;
    cy = cy === undefined ? MID : cy;
    /* Always sweep forwards. Written the other way round, 270 to 20 is
       read as the long way back through the bottom, and its midpoint -
       which is where the bend is measured - lands on the far side of the
       circle from the arc actually wanted. */
    while (a1 < a0) a1 += 360;
    var P = function (a) {
      var t = a * Math.PI / 180;
      return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    };
    var p0 = P(a0), p1 = P(a1), pm = P((a0 + a1) / 2);
    var dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len;
    var mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
    var bend = (pm[0] - mx) * nx + (pm[1] - my) * ny;
    return [p0[0], p0[1], p1[0], p1[1], bend];
  }

  /* An icon is `lines` (three segments, drawn in this order) or `like` (the
     same drawing as another icon) plus `turn`, its angle in degrees. Order is
     the contract: whatever is first here is what the first line of the next
     icon becomes. */
  var ICONS = {
    menu:      { lines: [[5, 7, 19, 7], [5, 12, 19, 12], [5, 17, 19, 17]] },
    equals:    { lines: [[5, 9, 19, 9], [5, 15, 19, 15], C] },
    minus:     { lines: [[5, 12, 19, 12], C, C] },

    /* One cross. Plus is it upright, close is it at 45 - the pair the article
       calls out, and the clearest case for rotating rather than tweening. */
    plus:      { lines: [[12, 5, 12, 19], [5, 12, 19, 12], C] },
    close:     { like: 'plus', turn: 45 },

    /* One chevron, four ways. */
    'chevron.right': { lines: [[9, 5, 16, 12], [16, 12, 9, 19], C] },
    'chevron.down':  { like: 'chevron.right', turn: 90 },
    'chevron.left':  { like: 'chevron.right', turn: 180 },
    'chevron.up':    { like: 'chevron.right', turn: 270 },

    /* One arrow, four ways. Shaft first, then the two head strokes, so the
       shaft of an arrow becomes the bar of a minus and the head folds away. */
    'arrow.right':   { lines: [[4, 12, 19, 12], [13, 6, 19, 12], [19, 12, 13, 18]] },
    'arrow.down':    { like: 'arrow.right', turn: 90 },
    'arrow.left':    { like: 'arrow.right', turn: 180 },
    'arrow.up':      { like: 'arrow.right', turn: 270 },

    check:     { lines: [[5, 12, 10, 18], [10, 18, 19, 6], C] },

    /* Everything below needs the bend, and none of it is possible in the
       article's alphabet. */
    circle:    { lines: [arc(7, -90, 30), arc(7, 30, 150), arc(7, 150, 270)] },
    /* Two lids meeting at the corners. The pupil is left out on purpose: a
       quadratic with both ends in the same place is a lens, not a dot, and a
       fake one reads worse than none. */
    eye:       { lines: [arc(9, 215, 325, 12, 18.5), arc(9, 35, 145, 12, 5.5), C] },
    /* A crescent: the left rim, and a terminator bowing back into the disc.
       Both ends are shared, so the two curves meet at a point rather than
       crossing - the whole shape is two numbers away from a circle. */
    moon:      { lines: [arc(8, 60, 300), [16, 5.07, 16, 18.93, 3.6], C] },
    /* Three half-cycles, alternating, which is the only icon here that reads
       as a motion rather than an object. */
    wave:      { lines: [arc(2.4, 180, 360, 7.6, 12), arc(2.4, 0, 180, 12.4, 12), arc(2.4, 180, 360, 17.2, 12)] },
    /* An easing curve, drawn: two halves bowing opposite ways through the
       middle. One segment cannot make an S - a quadratic has one bend - which
       is exactly why the alphabet is three of them. */
    ease:      { lines: [[5, 19, 12, 12, -2.2], [12, 12, 19, 5, 2.2], C] },
    play:      { lines: [[8, 5, 19, 12], [19, 12, 8, 19], [8, 19, 8, 5]] },
    pause:     { lines: [[9, 5, 9, 19], [15, 5, 15, 19], C] }
  };

  var EASES = {
    'ease-out':    [0.16, 1, 0.3, 1],
    'ease-in-out': [0.65, 0, 0.35, 1],
    'ease-snap':   [0.34, 1.4, 0.64, 1],
    linear:        null
  };

  var STAGGER = 0.14;   /* share of the run each line waits behind the one before */

  function bezier(p, t) {
    if (!p) return t;
    var x1 = p[0], y1 = p[1], x2 = p[2], y2 = p[3];
    function cx(u) { return 3 * u * (1 - u) * (1 - u) * x1 + 3 * u * u * (1 - u) * x2 + u * u * u; }
    function cy(u) { return 3 * u * (1 - u) * (1 - u) * y1 + 3 * u * u * (1 - u) * y2 + u * u * u; }
    var lo = 0, hi = 1, u = t;
    for (var i = 0; i < 20; i++) {
      u = (lo + hi) / 2;
      if (cx(u) < t) lo = u; else hi = u;
    }
    return cy(u);
  }

  /* Resolve to the drawing and the angle it is held at. */
  function def(name) {
    var ic = ICONS[name];
    if (!ic) return null;
    var base = ic.like ? ICONS[ic.like] : ic;
    return { lines: base.lines, turn: ic.turn || 0, group: ic.like || name };
  }

  function spin(line, deg) {
    if (!deg) return line.slice();
    var r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    function T(x, y) {
      var dx = x - 12, dy = y - 12;
      return [12 + dx * c - dy * s, 12 + dx * s + dy * c];
    }
    var a = T(line[0], line[1]), b = T(line[2], line[3]);
    /* The bend rides along untouched: it is measured against the chord, and
       turning the chord turns the curve with it. */
    return [a[0], a[1], b[0], b[1], bendOf(line)];
  }

  function isCollapsed(l) {
    return l[0] === l[2] && l[1] === l[3] && !bendOf(l);
  }

  /* Shortest way round, so close -> plus unwinds 45 rather than going 315. */
  function shortest(from, to) {
    var d = (to - from) % 360;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  }

  /* The whole decision. Same drawing at two angles: hold the geometry and move
     the angle. Different drawings: bake both angles down and move the points. */
  function plan(fromName, toName) {
    var a = def(fromName), b = def(toName);
    if (!a || !b) return null;
    if (a.group === b.group) {
      return {
        rigid: true,
        lines: a.lines,
        from: a.turn,
        to: a.turn + shortest(a.turn, b.turn)
      };
    }
    return {
      rigid: false,
      pairs: a.lines.map(function (l, i) {
        return { a: spin(l, a.turn), b: spin(b.lines[i], b.turn) };
      })
    };
  }

  window.Lines = { icons: ICONS, eases: EASES, plan: plan, def: def };

  /* ---- the bench ------------------------------------------------------ */

  function mount(root) {
    var svg = root.querySelector('[data-stage]');
    var group = root.querySelector('[data-group]');
    var segs = Array.prototype.slice.call(root.querySelectorAll('[data-line]'));
    var strip = root.querySelector('[data-strip]');
    var easeSel = root.querySelector('[data-ease]');
    var durIn = root.querySelector('[data-duration]');
    var readout = root.querySelector('[data-readout]');
    var cycleBtn = root.querySelector('[data-cycle]');
    if (!svg || segs.length < 3) return null;

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var names = Object.keys(ICONS);
    var current = 'menu';
    var raf = 0, cycling = false, cycleTimer = null;

    Object.keys(EASES).forEach(function (n) {
      var o = document.createElement('option');
      o.value = n; o.textContent = n;
      easeSel.appendChild(o);
    });
    easeSel.value = 'ease-out';

    /* The strip doubles as the icon list and the control: each button draws
       its own icon with the same three lines, so what you click is what you
       get. */
    var buttons = {};
    names.forEach(function (name) {
      var d = def(name);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'lines-pick';
      b.title = name;
      b.setAttribute('aria-label', name);
      var s = '<svg viewBox="0 0 24 24" aria-hidden="true">';
      d.lines.forEach(function (l) {
        if (isCollapsed(l)) return;
        s += '<path d="' + segPath(spin(l, d.turn)) + '"/>';
      });
      b.innerHTML = s + '</svg>';
      b.addEventListener('click', function () { stopCycle(); go(name); });
      strip.appendChild(b);
      buttons[name] = b;
    });

    function mark(name) {
      names.forEach(function (n) {
        buttons[n].setAttribute('aria-pressed', n === name ? 'true' : 'false');
      });
    }

    function paint(lines, turn) {
      group.setAttribute('transform', 'rotate(' + turn.toFixed(2) + ' 12 12)');
      segs.forEach(function (el, i) {
        var l = lines[i];
        el.setAttribute('d', segPath(l));
        /* A collapsed segment is a zero-length one; round caps would leave a
           dot sitting in the middle of the icon, so opacity carries it out.
           A bent segment with coincident ends is a real loop, though - the
           eye's pupil is exactly that - so the bend counts towards the size. */
        var len = Math.hypot(l[2] - l[0], l[3] - l[1]) + Math.abs(bendOf(l)) * 2;
        el.setAttribute('opacity', Math.max(0, Math.min(1, len / 1.5)).toFixed(3));
      });
    }

    function show(name) {
      var d = def(name);
      paint(d.lines, d.turn);
      current = name;
      mark(name);
      readout.textContent = name + ' · ' + d.lines.filter(function (l) {
        return !isCollapsed(l);
      }).length + ' of 3 lines' + (d.turn ? ' · ' + d.turn + '°' : '');
    }

    function go(name) {
      if (name === current) return;
      cancelAnimationFrame(raf);
      var p = plan(current, name);
      if (!p) return;
      var to = def(name);
      if (reduced.matches) { show(name); return; }

      var dur = Math.max(80, Number(durIn.value) || 600);
      var curve = EASES[easeSel.value];
      var t0 = 0;

      readout.textContent = current + ' → ' + name + ' · ' +
        (p.rigid ? 'rotating ' + Math.round(p.to - p.from) + '°, geometry held'
                 : 'tweening 3 lines, staggered');

      function frame(now) {
        if (!t0) t0 = now;
        var raw = Math.min(1, (now - t0) / dur);
        if (p.rigid) {
          /* One body, one angle. Nothing is interpolated but the number. */
          var e = bezier(curve, raw);
          paint(p.lines, p.from + (p.to - p.from) * e);
        } else {
          /* Each line runs the same curve, started later than the last, and
             the run is squeezed so the last one still lands on time. */
          var span = 1 - STAGGER * (p.pairs.length - 1);
          paint(p.pairs.map(function (pr, i) {
            var local = (raw - i * STAGGER) / span;
            var e = bezier(curve, Math.max(0, Math.min(1, local)));
            /* Five numbers, the bend among them: this is what lets a flat
               bar bow into an arc on the way across. */
            return [0, 1, 2, 3, 4].map(function (k) {
              var from = k === 4 ? bendOf(pr.a) : pr.a[k];
              var to   = k === 4 ? bendOf(pr.b) : pr.b[k];
              return from + (to - from) * e;
            });
          }), 0);
        }
        if (raw < 1) { raf = requestAnimationFrame(frame); return; }
        show(name);
      }
      raf = requestAnimationFrame(frame);
    }

    function stopCycle() {
      cycling = false;
      clearTimeout(cycleTimer);
      cycleBtn.setAttribute('aria-pressed', 'false');
      cycleBtn.textContent = 'Cycle';
    }

    function cycle() {
      if (cycling) { stopCycle(); return; }
      cycling = true;
      cycleBtn.setAttribute('aria-pressed', 'true');
      cycleBtn.textContent = 'Stop';
      (function step() {
        if (!cycling) return;
        var next = names[(names.indexOf(current) + 1) % names.length];
        go(next);
        cycleTimer = setTimeout(step, Math.max(80, Number(durIn.value) || 600) + 420);
      })();
    }

    cycleBtn.addEventListener('click', cycle);
    show('menu');

    return function teardown() {
      stopCycle();
      cancelAnimationFrame(raf);
      cycleBtn.removeEventListener('click', cycle);
    };
  }

  window.Lines.mount = mount;

  var host = document.querySelector('[data-lines]');
  if (host) mount(host);
})();
