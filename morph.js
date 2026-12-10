/* morph.js
 *
 * Icon morphing bench. Pick two icons, scrub between them, and take the two
 * rewritten path strings away.
 *
 * The whole problem is correspondence. Two icons drawn by hand share nothing:
 * different numbers of subpaths, different command counts, different start
 * points, often opposite winding. Nothing interpolates until that is fixed, so
 * this file does one thing - it rewrites both icons as the same structure -
 * and the animation afterwards is a straight lerp.
 *
 * Five steps, in this order, because each depends on the one before:
 *
 *  1. Split each icon into subpaths and pair them by where they sit and how
 *     big they are, not by source order and not by area alone. Area alone
 *     pairs a bell's clapper with a phone's earpiece because both are small;
 *     adding position pairs each contour with the one it is nearest to, which
 *     is almost always the one a person would say it becomes.
 *  2. Pad the shorter side with degenerate contours - every point sitting on
 *     the centroid of the partner it is matched to, so an extra piece grows
 *     out of its own middle rather than flying in from the origin.
 *  3. Resample every contour to SAMPLES points spaced by arc length. Equal
 *     spacing is what makes the lerp look like motion instead of a shuffle: a
 *     point halfway along A's perimeter travels to the point halfway along B's.
 *  4. Roll each contour, and flip the whole icon's direction if that is
 *     cheaper, so the two point orders sit closest. Without the roll, two
 *     circles whose `d` happens to start at different o'clock positions spin a
 *     full turn on the way across.
 *  5. Separate pose from shape. With the points matched, solve the single
 *     rotation, uniform scale and translation that best takes A onto B, pull
 *     B back through it into A's frame, and animate the two apart: the pose
 *     turns while the shape interpolates inside it. This is the step that
 *     makes an arrow rotate instead of collapsing and regrowing - the same
 *     argument as the named-parts bench next door, where a rotation is never
 *     a tween, except here the rotation is measured rather than declared.
 *     Both ends are still exactly the icons that went in: at nought the pose
 *     is identity and the shape is A, and at one the pose is the full solve
 *     and the shape is B pulled back through it, which is B again.
 *
 * The output is deliberately a flat run of L commands and no curves. Fitting
 * beziers back through the samples rounds off exactly the corners the icons
 * are made of, and at 24px nothing is gained: at SAMPLES=128 a segment is
 * well under a device pixel. It also means the two strings share a command
 * structure, which is the condition CSS puts on interpolating `d` - so the
 * export runs as a plain transition with no script at all.
 *
 * No dependencies. Reduced motion stops the clock and leaves the scrub.
 */
(function () {
  'use strict';

  var SAMPLES = 128;        /* points per subpath, both sides */
  var COARSE  = 24;         /* points compared when hunting the best roll */

  /* Icons are filled silhouettes on a 24 grid, absolute commands only, every
     subpath closed. Strokes would need outlining first and that is a different
     tool. */
  var ICONS = {
    circle:   'M12 2C17.523 2 22 6.477 22 12C22 17.523 17.523 22 12 22C6.477 22 2 17.523 2 12C2 6.477 6.477 2 12 2Z',
    square:   'M3 3H21V21H3Z',
    triangle: 'M12 3L22 20H2Z',
    plus:     'M10 3H14V10H21V14H14V21H10V14H3V10H10Z',
    cross:    'M12 9.17L17.66 3.51L20.49 6.34L14.83 12L20.49 17.66L17.66 20.49L12 14.83L6.34 20.49L3.51 17.66L9.17 12L3.51 6.34L6.34 3.51Z',
    play:     'M7 4L20 12L7 20Z',
    pause:    'M6 4H10V20H6Z M14 4H18V20H14Z',
    /* The hole is wound against the ring, because the page fills nonzero. */
    ring:     'M12 2C17.52 2 22 6.48 22 12C22 17.52 17.52 22 12 22C6.48 22 2 17.52 2 12C2 6.48 6.48 2 12 2Z M12 7C14.76 7 17 9.24 17 12C17 14.76 14.76 17 12 17C9.24 17 7 14.76 7 12C7 9.24 9.24 7 12 7Z',
    menu:     'M3 5H21V8H3Z M3 10.5H21V13.5H3Z M3 16H21V19H3Z',
    arrow:    'M3 10H14V5L21 12L14 19V14H3Z',
    chevron:  'M8 3L17 12L8 21L5.5 18.5L12 12L5.5 5.5Z',
    heart:    'M12 21C12 21 3 14.5 3 8.5C3 5.46 5.46 3 8.5 3C10.2 3 11.4 3.9 12 4.8C12.6 3.9 13.8 3 15.5 3C18.54 3 21 5.46 21 8.5C21 14.5 12 21 12 21Z',
    star:     'M12 2L15.09 8.6L22 9.6L17 14.6L18.18 22L12 18.4L5.82 22L7 14.6L2 9.6L8.91 8.6Z'
  };

  /* The page's three curves, as coefficients. A named curve on :root cannot be
     read back as a function, so the clock solves the same beziers itself and
     the scrub shows the eased position rather than linear time. */
  var EASES = {
    'ease-out':    [0.16, 1, 0.3, 1],
    'ease-in-out': [0.65, 0, 0.35, 1],
    'ease-snap':   [0.34, 1.4, 0.64, 1],
    linear:        null
  };

  function bezier(p, t) {
    if (!p) return t;
    /* x(u) is monotone in u, so a few Newton steps then a bisection fallback
       lands u for this t; y(u) is the eased value. --ease-snap overshoots, so
       the result is allowed outside 0..1. */
    var x1 = p[0], y1 = p[1], x2 = p[2], y2 = p[3];
    function cx(u) { return 3 * u * (1 - u) * (1 - u) * x1 + 3 * u * u * (1 - u) * x2 + u * u * u; }
    function cy(u) { return 3 * u * (1 - u) * (1 - u) * y1 + 3 * u * u * (1 - u) * y2 + u * u * u; }
    function dx(u) { return 3 * (1 - u) * (1 - u) * x1 + 6 * u * (1 - u) * (x2 - x1) + 3 * u * u * (1 - x2); }
    var u = t, i, d;
    for (i = 0; i < 6; i++) {
      d = dx(u);
      if (Math.abs(d) < 1e-6) break;
      var e = cx(u) - t;
      if (Math.abs(e) < 1e-6) return cy(u);
      u -= e / d;
    }
    var lo = 0, hi = 1;
    u = t;
    for (i = 0; i < 24; i++) {
      u = (lo + hi) / 2;
      if (cx(u) < t) lo = u; else hi = u;
    }
    return cy(u);
  }

  /* One hidden path element does all the measuring. Rebuilding it per subpath
     costs more than setting its `d`. */
  var scratchSvg = null, scratchPath = null;
  function scratch() {
    if (!scratchPath) {
      var NS = 'http://www.w3.org/2000/svg';
      scratchSvg = document.createElementNS(NS, 'svg');
      scratchSvg.setAttribute('width', '0');
      scratchSvg.setAttribute('height', '0');
      scratchSvg.style.position = 'absolute';
      scratchSvg.style.visibility = 'hidden';
      scratchPath = document.createElementNS(NS, 'path');
      scratchSvg.appendChild(scratchPath);
      document.body.appendChild(scratchSvg);
    }
    return scratchPath;
  }

  function subpaths(d) {
    return d.split(/(?=M)/).map(function (s) { return s.trim(); })
            .filter(function (s) { return s.length > 1; });
  }

  function sample(d, n) {
    var p = scratch();
    p.setAttribute('d', d);
    var len = p.getTotalLength();
    var pts = [];
    for (var i = 0; i < n; i++) {
      var pt = p.getPointAtLength(len * i / n);
      pts.push([pt.x, pt.y]);
    }
    return pts;
  }

  function area(pts) {
    var a = 0;
    for (var i = 0, n = pts.length; i < n; i++) {
      var q = pts[(i + 1) % n];
      a += pts[i][0] * q[1] - q[0] * pts[i][1];
    }
    return Math.abs(a) / 2;
  }

  function centroid(pts) {
    var x = 0, y = 0;
    for (var i = 0; i < pts.length; i++) { x += pts[i][0]; y += pts[i][1]; }
    return [x / pts.length, y / pts.length];
  }

  function dot(c, n) {
    var pts = [];
    for (var i = 0; i < n; i++) pts.push([c[0], c[1]]);
    return pts;
  }

  /* Cheapest roll of b against a. Cost is summed on COARSE evenly spread
     points: the full set picks the same winner and costs SAMPLES/COARSE times
     as much. */
  function bestRoll(a, b) {
    var n = a.length;
    var step = Math.max(1, Math.round(n / COARSE));
    var bestK = 0, bestCost = Infinity;
    for (var k = 0; k < n; k++) {
      var cost = 0;
      for (var i = 0; i < n; i += step) {
        var q = b[(i + k) % n];
        var dx = a[i][0] - q[0], dy = a[i][1] - q[1];
        cost += dx * dx + dy * dy;
        if (cost >= bestCost) break;
      }
      if (cost < bestCost) { bestCost = cost; bestK = k; }
    }
    return { k: bestK, cost: bestCost };
  }

  function roll(b, k) {
    var out = [], n = b.length;
    for (var i = 0; i < n; i++) out.push(b[(i + k) % n]);
    return out;
  }

  /* Procrustes: the rotation, uniform scale and translation that best carries
     one point list onto another, in closed form - in two dimensions it is a
     sum of dots and a sum of crosses and nothing more. Returns the fit and
     what it could not explain, as a share of the target's own spread. */
  function fit(P, Q) {
    var n = Math.min(P.length, Q.length), i;
    if (!n) return null;
    var mpx = 0, mpy = 0, mqx = 0, mqy = 0;
    for (i = 0; i < n; i++) { mpx += P[i][0]; mpy += P[i][1]; mqx += Q[i][0]; mqy += Q[i][1]; }
    mpx /= n; mpy /= n; mqx /= n; mqy /= n;
    var dotSum = 0, crossSum = 0, pp = 0, qq = 0;
    for (i = 0; i < n; i++) {
      var px = P[i][0] - mpx, py = P[i][1] - mpy;
      var qx = Q[i][0] - mqx, qy = Q[i][1] - mqy;
      dotSum += px * qx + py * qy;
      crossSum += px * qy - py * qx;
      pp += px * px + py * py;
      qq += qx * qx + qy * qy;
    }
    if (pp < 1e-6 || qq < 1e-6) return null;
    var ang = Math.atan2(crossSum, dotSum);
    var sc = (dotSum * Math.cos(ang) + crossSum * Math.sin(ang)) / pp;
    if (!isFinite(sc) || Math.abs(sc) < 1e-4) sc = 1;
    /* residual = qq - 2 s (dot cos + cross sin) + s^2 pp, over qq */
    var explained = sc * (dotSum * Math.cos(ang) + crossSum * Math.sin(ang));
    var res = Math.max(0, qq - 2 * explained + sc * sc * pp) / qq;
    return { angle: ang, scale: sc, from: [mpx, mpy], to: [mqx, mqy], residual: Math.sqrt(res) };
  }

  function poseFns(f) {
    function make(angle, scale, from, to) {
      var c = Math.cos(angle), s2 = Math.sin(angle);
      return function (p) {
        var x = (p[0] - from[0]) * scale, y = (p[1] - from[1]) * scale;
        return [x * c - y * s2 + to[0], x * s2 + y * c + to[1]];
      };
    }
    f.at = make(f.angle, f.scale, f.from, f.to);
    f.inv = make(-f.angle, 1 / f.scale, f.to, f.from);
    f.part = function (e) {
      return make(f.angle * e, 1 + (f.scale - 1) * e, f.from,
                  [f.from[0] + (f.to[0] - f.from[0]) * e,
                   f.from[1] + (f.to[1] - f.from[1]) * e]);
    };
    return f;
  }

  var IDENTITY = {
    angle: 0, scale: 1, from: [0, 0], to: [0, 0], residual: 1,
    at: function (p) { return p; },
    inv: function (p) { return p; },
    part: function () { return function (p) { return p; }; }
  };

  /* The two unknowns - where B's point order starts, and how the icon is
     turned - cannot be solved one after the other. Rolling by raw distance
     picks the wrong start for anything rotated (an arrow turned a quarter
     turn has no two points near each other), and a pose solved on a wrong
     correspondence is noise: that is exactly how a quarter turn came out as
     -44 degrees at a third of the size. So they are solved together: try
     every start, fit a pose to each, and keep the start whose pose explains
     the most. One contour's worth of arithmetic, a hundred and twenty eight
     times, which is nothing. */
  function fitRolled(a, b) {
    var n = a.length, cands = [];
    [0, 1].forEach(function (flip) {
      var cand = flip ? b.slice().reverse() : b;
      for (var k = 0; k < n; k++) {
        var f = fit(a, roll(cand, k));
        if (f) cands.push({ residual: f.residual, k: k, flip: flip, pose: f });
      }
    });
    if (!cands.length) return null;
    var best = cands.reduce(function (x, y) { return y.residual < x.residual ? y : x; });

    /* A symmetrical shape fits equally well at several angles, and the solver
       has no reason to prefer any of them - which is how a square became a
       circle by way of a 118 degree turn nobody asked for. So among the
       starts that fit as well as the best one, take the one that turns least.
       A square to a circle then stays still, and a square to a diamond still
       turns the 45 degrees that are really there. */
    var tol = best.residual + 0.015;
    var calm = cands.filter(function (c) { return c.residual <= tol; });
    return calm.reduce(function (x, y) {
      return Math.abs(y.pose.angle) < Math.abs(x.pose.angle) ? y : x;
    }, calm[0]);
  }

  /* How badly one contour would serve as another: how far apart they sit,
     plus how differently sized they are. Both terms are in the icon's own 24
     units, so they can simply be added - a contour the same size a long way
     off and one the same place at a very different size are both bad matches,
     and the sum says so. */
  function cost(a, b) {
    var ca = centroid(a), cb = centroid(b);
    var d = Math.hypot(ca[0] - cb[0], ca[1] - cb[1]);
    var sa = Math.sqrt(Math.abs(area(a))), sb = Math.sqrt(Math.abs(area(b)));
    return d + Math.abs(sa - sb) * 1.5;
  }

  /* Greedy assignment, cheapest pair first. Proper optimal assignment is a
     different algorithm for a difference nobody can see at these counts -
     icons have a handful of contours, not hundreds. */
  function assign(A, B) {
    var pairs = [];
    for (var i = 0; i < A.length; i++) {
      for (var j = 0; j < B.length; j++) pairs.push({ i: i, j: j, c: cost(A[i], B[j]) });
    }
    pairs.sort(function (p, q) { return p.c - q.c; });
    var takenA = {}, takenB = {}, out = [];
    pairs.forEach(function (p) {
      if (takenA[p.i] || takenB[p.j]) return;
      takenA[p.i] = takenB[p.j] = 1;
      out.push([p.i, p.j]);
    });
    for (var k = 0; k < A.length; k++) if (!takenA[k]) out.push([k, -1]);
    for (var m = 0; m < B.length; m++) if (!takenB[m]) out.push([-1, m]);
    return out;
  }

  /* Rewrite both icons as the same structure. Returns matched point rings.
   *
   * The direction decision is taken once for the whole icon, not per contour.
   * Reversing a contour reverses its winding, and these shapes fill nonzero -
   * an SF Symbol is drawn as overlapping pieces, where evenodd would punch a
   * hole through every overlap. Reversing every contour together leaves the
   * nonzero result identical; reversing one of them turns that one from solid
   * into hole.
   */
  function pair(dA, dB, n) {
    var A = subpaths(dA).map(function (s) { return sample(s, n); });
    var B = subpaths(dB).map(function (s) { return sample(s, n); });
    var matched = assign(A, B).map(function (m) {
      var a = m[0] >= 0 ? A[m[0]] : null;
      var b = m[1] >= 0 ? B[m[1]] : null;
      if (!a) a = dot(centroid(b), n);
      if (!b) b = dot(centroid(a), n);
      return { a: a, b: b };
    });

    /* The biggest pair carries the icon: it decides the direction and the
       first guess at the pose, because a small contour's best fit says
       nothing about how the whole drawing is turned. */
    var lead = null, leadArea = -1;
    matched.forEach(function (m) {
      var ar = Math.abs(area(m.a)) + Math.abs(area(m.b));
      if (ar > leadArea) { leadArea = ar; lead = m; }
    });
    var seed = (lead && leadArea > 0.02) ? fitRolled(lead.a, lead.b) : null;
    var flip = seed ? seed.flip : 0;
    var pose = seed ? poseFns(seed.pose) : IDENTITY;

    /* With a pose in hand, every other contour is rolled in the posed frame,
       where the two icons are already the same way up - so the roll is now
       answering only the question it is good at. */
    var rings = matched.map(function (m) {
      var cand = flip ? m.b.slice().reverse() : m.b;
      var posed = m.a.map(pose.at);
      var r = bestRoll(posed, cand);
      return { a: m.a, b: roll(cand, r.k) };
    });

    /* One more fit, now over every matched point rather than the lead alone. */
    var all = { P: [], Q: [] };
    rings.forEach(function (r) {
      if (Math.abs(area(r.a)) < 0.01 || Math.abs(area(r.b)) < 0.01) return;
      for (var i = 0; i < r.a.length; i++) { all.P.push(r.a[i]); all.Q.push(r.b[i]); }
    });
    var f = all.P.length ? fit(all.P, all.Q) : null;
    rings.pose = f ? poseFns(f) : pose;

    /* Then the same solve again, per contour. One pose for the whole icon
       carries the drawing as a body, but inside it every piece is still
       sliding in a straight line - which is the blob this bench kept coming
       back as. A bell's clapper becoming a handset's earpiece is its own
       small rigid move: it turns and travels as a thing, and only what is
       left over after that is interpolated. A contour too small or too
       featureless to fit on its own keeps the icon's pose rather than
       inventing one. */
    rings.forEach(function (r) {
      var own = (Math.abs(area(r.a)) > 0.3 && Math.abs(area(r.b)) > 0.3)
        ? fit(r.a, r.b) : null;
      r.pose = own ? poseFns(own) : rings.pose;
      r.local = r.b.map(r.pose.inv);
    });
    return rings;
  }

  function toPath(rings, pick) {
    var out = '';
    for (var r = 0; r < rings.length; r++) {
      var pts = pick(rings[r]);
      for (var i = 0; i < pts.length; i++) {
        out += (i ? 'L' : 'M') + pts[i][0].toFixed(2) + ' ' + pts[i][1].toFixed(2);
      }
      out += 'Z';
    }
    return out;
  }

  var STAGGER = 0.12;   /* share of the run each contour waits behind the one before */

  function lerpPath(rings, t) {
    /* Largest contour first, so the body of the icon leads and its details
       follow. Without this everything arrives at once, which is the single
       biggest reason a correct morph still looks like nothing. */
    var order = rings.map(function (r, i) { return i; }).sort(function (x, y) {
      return Math.abs(area(rings[y].a)) - Math.abs(area(rings[x].a));
    });
    var span = Math.max(0.2, 1 - STAGGER * (rings.length - 1));
    var out = '';
    rings.forEach(function (r, i) {
      var slot = order.indexOf(i);
      var e = Math.max(0, Math.min(1, (t - slot * STAGGER) / span));
      /* Each contour rides its own pose, on its own clock. */
      var pose = (r.pose && r.pose.part) ? r.pose.part(e) : function (p) { return p; };
      for (var k = 0; k < r.a.length; k++) {
        var local = [
          r.a[k][0] + (r.local[k][0] - r.a[k][0]) * e,
          r.a[k][1] + (r.local[k][1] - r.a[k][1]) * e
        ];
        var p = pose(local);
        out += (k ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2);
      }
      out += 'Z';
    });
    return out;
  }

  window.Morph = {
    icons: ICONS,
    eases: EASES,
    pair: pair,
    lerpPath: lerpPath,
    endpoints: function (rings) {
      return {
        from: toPath(rings, function (r) { return r.a; }),
        to:   toPath(rings, function (r) { return r.b; })
      };
    }
  };

  /* ---- the symbol library -------------------------------------------- */

  /* source/sf-symbols.json, if it has been extracted - see tools/sf-symbols.swift.
     It is gitignored and about 10MB, so it is fetched once, on demand, and the
     bench works without it. Everything in it is already fitted to the same 24
     box the built-in icons use, so the two sets mix freely. */
  var LIB = Object.create(null);
  var libState = 'cold';            /* cold | loading | ready | absent */
  var libWaiting = [];

  function loadLibrary(done) {
    if (libState === 'ready' || libState === 'absent') { done(libState); return; }
    libWaiting.push(done);
    if (libState === 'loading') return;
    libState = 'loading';
    fetch('source/sf-symbols.json')
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) { LIB = data; libState = 'ready'; })
      .catch(function () { libState = 'absent'; })
      .then(function () {
        var w = libWaiting; libWaiting = [];
        w.forEach(function (f) { f(libState); });
      });
  }

  function lookup(name) { return ICONS[name] || LIB[name] || null; }
  function allNames() { return Object.keys(ICONS).concat(Object.keys(LIB)); }

  /* ---- the bench ---------------------------------------------------- */

  function mount(root) {
    var el = function (sel) { return root.querySelector(sel); };
    var shape = el('[data-shape]');
    var pins = el('[data-pins]');
    var selA = el('[data-from]');
    var selB = el('[data-to]');
    var scrub = el('[data-scrub]');
    var easeSel = el('[data-ease]');
    var durIn = el('[data-duration]');
    var playBtn = el('[data-play]');
    var swapBtn = el('[data-swap]');
    var pinsBtn = el('[data-show-pins]');
    var copyBtn = el('[data-copy]');
    var out = el('[data-out]');
    var readout = el('[data-readout]');
    if (!shape || !selA || !selB) return null;

    var list = el('[data-names]');
    var status = el('[data-status]');

    /* The field is a plain input against a datalist rather than a select: with
       the library loaded there are eight thousand names, and typing two
       letters is the only way to find one. */
    function fillList(names) {
      var frag = document.createDocumentFragment();
      names.forEach(function (name) {
        var o = document.createElement('option');
        o.value = name;
        frag.appendChild(o);
      });
      list.textContent = '';
      list.appendChild(frag);
    }
    fillList(Object.keys(ICONS));
    selA.value = 'play';
    selB.value = 'pause';

    function say(msg) { if (status) status.textContent = msg; }

    say('Built-in icons. Loading SF Symbols\u2026');
    loadLibrary(function (state) {
      if (state === 'ready') {
        fillList(allNames());
        say(Object.keys(LIB).length.toLocaleString() + ' SF Symbols + ' +
            Object.keys(ICONS).length + ' built in');
      } else {
        say('Built-in icons only \u2014 run tools/sf-symbols.swift for the SF set');
      }
    });

    Object.keys(EASES).forEach(function (name) {
      var o = document.createElement('option');
      o.value = name;
      o.textContent = name;
      easeSel.appendChild(o);
    });
    easeSel.value = 'ease-out';

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var rings = null;
    var raf = 0, t0 = 0, dir = 1, playing = false;

    function rebuild() {
      var a = lookup(selA.value.trim()), b = lookup(selB.value.trim());
      if (!a || !b) { say('No symbol named ' + (a ? selB.value : selA.value)); return; }
      rings = pair(a, b, SAMPLES);
      draw(Number(scrub.value) / 1000);
      writeOut();
    }

    function draw(t) {
      shape.setAttribute('d', lerpPath(rings, t));
      if (pins.dataset.on === 'yes') drawPins(t);
      /* The pose line is the useful one: it says how much of this morph is a
         turn and how much is a change of shape. */
      var pose = rings.pose;
      var deg = Math.round(pose.angle * 180 / Math.PI);
      readout.textContent = 't ' + t.toFixed(3) + ' \u00b7 ' + rings.length +
        (rings.length === 1 ? ' contour \u00b7 ' : ' contours \u00b7 ') + SAMPLES + ' pts \u00b7 pose ' +
        deg + '\u00b0 \u00d7' + pose.scale.toFixed(2) + ' \u00b7 ' +
        (pose.residual < 0.08 ? 'rigid: one drawing, moved'
                              : 'shape ' + Math.round(pose.residual * 100) + '%')
        ;
    }

    /* Every eighth matched pair, drawn as the segment it travels along, with a
       tick at where it currently sits. This is the view that tells you whether
       a morph is wrong or just ugly. */
    function drawPins(t) {
      var d = '';
      for (var r = 0; r < rings.length; r++) {
        var ring = rings[r];
        for (var i = 0; i < ring.a.length; i += 8) {
          var a = ring.a[i], b = ring.b[i];
          var x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
          d += 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) +
               'L' + b[0].toFixed(2) + ' ' + b[1].toFixed(2) +
               'M' + (x - 0.35).toFixed(2) + ' ' + y.toFixed(2) +
               'L' + (x + 0.35).toFixed(2) + ' ' + y.toFixed(2);
        }
      }
      pins.setAttribute('d', d);
    }

    function writeOut() {
      var e = Morph.endpoints(rings);
      var curve = easeSel.value === 'linear' ? 'linear' : 'var(--' + easeSel.value + ')';
      out.value =
        '/* ' + selA.value + ' → ' + selB.value + '. Same command structure both\n' +
        '   sides, so CSS interpolates `d` on its own. */\n' +
        '.icon path { d: path("' + e.from + '");\n' +
        '  transition: d ' + durIn.value + 'ms ' + curve + '; }\n' +
        '.icon.is-to path { d: path("' + e.to + '"); }\n';
    }

    function stop() {
      playing = false;
      cancelAnimationFrame(raf);
      playBtn.textContent = 'Play';
      playBtn.setAttribute('aria-pressed', 'false');
    }

    function tick(now) {
      if (!t0) t0 = now;
      var dur = Math.max(80, Number(durIn.value) || 600);
      var p = Math.min(1, (now - t0) / dur);
      var e = bezier(EASES[easeSel.value], p);
      var t = dir > 0 ? e : 1 - e;
      scrub.value = String(Math.round(Math.max(0, Math.min(1, t)) * 1000));
      draw(t);
      if (p < 1) { raf = requestAnimationFrame(tick); return; }
      /* One press shows the morph both ways. An asymmetric curve does not look
         the same reversed, and that is the thing worth seeing. */
      if (dir > 0) { dir = -1; t0 = 0; raf = requestAnimationFrame(tick); return; }
      stop();
    }

    function onPlay() {
      if (playing) { stop(); return; }
      if (reduced.matches) {
        scrub.value = scrub.value === '1000' ? '0' : '1000';
        draw(Number(scrub.value) / 1000);
        return;
      }
      playing = true;
      dir = 1;
      t0 = 0;
      playBtn.textContent = 'Stop';
      playBtn.setAttribute('aria-pressed', 'true');
      raf = requestAnimationFrame(tick);
    }

    function onScrub() { stop(); if (rings) draw(Number(scrub.value) / 1000); }
    function onPick() { stop(); rebuild(); }
    function onSwap() {
      stop();
      var a = selA.value;
      selA.value = selB.value;
      selB.value = a;
      rebuild();
    }
    function onPins() {
      var on = pins.dataset.on !== 'yes';
      pins.dataset.on = on ? 'yes' : 'no';
      pinsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (!on) pins.setAttribute('d', '');
      draw(Number(scrub.value) / 1000);
    }
    function onCopy() {
      out.select();
      var done = function (ok) { copyBtn.textContent = ok ? 'Copied' : 'Copy failed';
        setTimeout(function () { copyBtn.textContent = 'Copy CSS'; }, 1400); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(out.value).then(function () { done(true); }, function () { done(false); });
      } else { done(false); }
    }

    selA.addEventListener('change', onPick);
    selB.addEventListener('change', onPick);
    selA.addEventListener('input', onPick);
    selB.addEventListener('input', onPick);
    scrub.addEventListener('input', onScrub);
    easeSel.addEventListener('change', writeOut);
    durIn.addEventListener('input', writeOut);
    playBtn.addEventListener('click', onPlay);
    swapBtn.addEventListener('click', onSwap);
    pinsBtn.addEventListener('click', onPins);
    copyBtn.addEventListener('click', onCopy);

    rebuild();

    return function teardown() {
      stop();
      selA.removeEventListener('change', onPick);
      selB.removeEventListener('change', onPick);
      selA.removeEventListener('input', onPick);
      selB.removeEventListener('input', onPick);
      scrub.removeEventListener('input', onScrub);
      easeSel.removeEventListener('change', writeOut);
      durIn.removeEventListener('input', writeOut);
      playBtn.removeEventListener('click', onPlay);
      swapBtn.removeEventListener('click', onSwap);
      pinsBtn.removeEventListener('click', onPins);
      copyBtn.removeEventListener('click', onCopy);
    };
  }

  window.Morph.mount = mount;

  var host = document.querySelector('[data-morph]');
  if (host) mount(host);
})();
