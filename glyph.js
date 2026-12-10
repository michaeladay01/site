/* glyph.js
 *
 * Eight named parts, each one a chain of two cubics.
 *
 * The line of argument this file is the end of: lines.js constrains every icon
 * to three straight segments in a fixed order, after
 * benji.org/morphing-icons-with-claude. The correspondence is authored rather
 * than guessed, so the morph is exact - and the alphabet can only draw menus,
 * chevrons and arrows, because that is all three straight segments say.
 *
 * Three changes get from there to a bell that holds up against Apple's:
 *
 * 1. Parts are named, not numbered. An icon declares shell, shellB, shellC,
 *    shellD, cap, base, core, mark, and a morph pairs shell with shell. The
 *    first four are the outer form - a rounded rectangle uses all four, a bell
 *    uses two sides and two dome halves - and the rest are what sits on top,
 *    what closes the bottom, the one interior feature, and the leftover
 *    accent. Pairing by index instead would hand a bell's clapper to a side
 *    wall the moment two icons have different anatomy.
 *
 * 2. A part is two cubics, always. Not one, and never three. One cubic cannot
 *    hold a rounded corner and the side it runs into, which is why the first
 *    pass at a camera had hard corners and a lens shaped like an eye: four
 *    sides and four corners is eight curves, and six single-cubic parts could
 *    not pay for them. Two cubics per part buys a side with its corner, a true
 *    circle anywhere - a quarter turn is where a cubic is near exact - and
 *    twice as much to say along a part's length. Because every part on both
 *    sides of a morph has exactly the same structure, the correspondence stays
 *    as exact as it was with straight lines.
 *
 * 3. Geometry is derived and reference-checked. Arcs come from a radius and
 *    two angles, rounded rectangles from a box and a corner radius, and the
 *    halves of a symmetrical icon are mirrors of each other rather than two
 *    sets of numbers that drift apart. The Ghost button draws the real SF
 *    Symbol behind the glyph so proportion and weight are tuned onto it rather
 *    than guessed - reference only, read from a gitignored file, and none of
 *    Apple's geometry survives into ours.
 *
 * A part the icon does not use collapses onto the icon's own centre of mass,
 * so an absent clapper grows out of the bell rather than flying in from the
 * middle of the box. Icons that are one drawing at another angle share a
 * definition and animate the angle rigidly - a rotation is never a tween.
 * Parts stagger in role order, so the shell moves before its details.
 *
 * No dependencies.
 */
(function () {
  'use strict';

  var MID = 12;
  var BOX = 24;

  /* Outer form first, details last: a detail arriving before the shape it
     belongs to reads as a mistake. */
  var ROLES = ['shell', 'shellB', 'shellC', 'shellD', 'cap', 'base', 'core', 'mark'];

  /* A part is seven points - P0 C1 C2 P1 C3 C4 P2 - flat, fourteen numbers.
     Control points are absolute rather than offsets from a chord: a morph is
     then a straight lerp of all fourteen, and mirroring or rotating a part is
     the same operation applied to every point, with nothing to keep in sync. */

  function part(p0, c1, c2, p1, c3, c4, p2) {
    return [p0[0], p0[1], c1[0], c1[1], c2[0], c2[1], p1[0], p1[1],
            c3[0], c3[1], c4[0], c4[1], p2[0], p2[1]];
  }

  function lerpPt(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }

  /* A straight run, split at its middle so it is two cubics like everything
     else. Controls sit at the thirds, which is what makes a straight line a
     cubic rather than a special case. */
  function line(a, b) {
    var m = lerpPt(a, b, 0.5);
    return part(a, lerpPt(a, m, 1 / 3), lerpPt(a, m, 2 / 3), m,
                   lerpPt(m, b, 1 / 3), lerpPt(m, b, 2 / 3), b);
  }

  /* A circular arc as two cubics of half the sweep each. The control arm is
     the standard 4/3 tan(d/4) r along the tangent, which is exact to about a
     ten-thousandth of the radius at a quarter turn - well under a pixel at any
     size an icon is read. */
  function arc(r, a0, a1, cx, cy) {
    cx = cx === undefined ? MID : cx;
    cy = cy === undefined ? MID : cy;
    while (a1 < a0) a1 += 360;          /* always sweep forwards */
    var mid = (a0 + a1) / 2;
    var P = function (a) {
      var t = a * Math.PI / 180;
      return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    };
    var T = function (a) {
      var t = a * Math.PI / 180;
      return [-Math.sin(t), Math.cos(t)];
    };
    var d = (mid - a0) * Math.PI / 180;
    var k = (4 / 3) * Math.tan(d / 4) * r;
    var p0 = P(a0), p1 = P(mid), p2 = P(a1);
    var t0 = T(a0), t1 = T(mid), t2 = T(a1);
    return part(p0, [p0[0] + k * t0[0], p0[1] + k * t0[1]],
                    [p1[0] - k * t1[0], p1[1] - k * t1[1]], p1,
                    [p1[0] + k * t1[0], p1[1] + k * t1[1]],
                    [p2[0] - k * t2[0], p2[1] - k * t2[1]], p2);
  }

  /* A rounded rectangle as four parts, each one corner and the side it runs
     into, going clockwise from the top left. The corner is the first cubic and
     the side is the second, so the four parts chain into a closed shape and
     each is a legitimate single stroke. */
  function box(x0, y0, x1, y1, r) {
    function side(cx, cy, a0, to) {
      /* One part: a quarter-turn corner, then a straight run to `to`. */
      var c = arc(r, a0, a0 + 90, cx, cy);
      var p0 = [c[0], c[1]], pm = [c[12], c[13]];
      var k = (4 / 3) * Math.tan((Math.PI / 2) / 4) * r;
      var T = function (a) {
        var t = a * Math.PI / 180;
        return [-Math.sin(t), Math.cos(t)];
      };
      var t0 = T(a0), t1 = T(a0 + 90);
      return part(p0,
                  [p0[0] + k * t0[0], p0[1] + k * t0[1]],
                  [pm[0] - k * t1[0], pm[1] - k * t1[1]],
                  pm,
                  lerpPt(pm, to, 1 / 3), lerpPt(pm, to, 2 / 3), to);
    }
    return [
      side(x0 + r, y0 + r, 180, [x1 - r, y0]),   /* top left corner, top side */
      side(x1 - r, y0 + r, 270, [x1, y1 - r]),   /* top right, right side */
      side(x1 - r, y1 - r, 0,   [x0 + r, y1]),   /* bottom right, bottom side */
      side(x0 + r, y1 - r, 90,  [x0, y0 + r])    /* bottom left, left side */
    ];
  }

  /* A circle as two parts: each is a half turn built from two quarters. */
  function circle(r, cx, cy) {
    return [arc(r, 180, 360, cx, cy), arc(r, 0, 180, cx, cy)];
  }

  /* Mirror across the vertical centre. Every point, nothing else to keep in
     step - which is how a symmetrical icon stays symmetrical. */
  function mirror(p) {
    var out = p.slice();
    for (var i = 0; i < out.length; i += 2) out[i] = BOX - out[i];
    return out;
  }

  function spin(p, deg) {
    if (!deg) return p.slice();
    var r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    var out = p.slice();
    for (var i = 0; i < out.length; i += 2) {
      var dx = out[i] - MID, dy = out[i + 1] - MID;
      out[i] = MID + dx * c - dy * s;
      out[i + 1] = MID + dx * s + dy * c;
    }
    return out;
  }

  function partPath(p) {
    var n = function (i) { return p[i].toFixed(2); };
    return 'M' + n(0) + ' ' + n(1) +
           'C' + n(2) + ' ' + n(3) + ' ' + n(4) + ' ' + n(5) + ' ' + n(6) + ' ' + n(7) +
           'C' + n(8) + ' ' + n(9) + ' ' + n(10) + ' ' + n(11) + ' ' + n(12) + ' ' + n(13);
  }

  function size(p) {
    var d = 0;
    for (var i = 0; i < 12; i += 2) {
      d += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    }
    return d;
  }

  /* Icons. Anything with a centre and a radius is derived; anything
     symmetrical is drawn once and mirrored. Proportions are tuned against the
     reference ghost, not invented. */
  function bodyRoles(parts) {
    return { shell: parts[0], shellB: parts[1], shellC: parts[2], shellD: parts[3] };
  }

  function withBody(parts, extra) {
    var o = bodyRoles(parts);
    Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
    return o;
  }


  var bellSide = part([4.7, 17.0], [4.7, 15.2], [4.55, 13.6], [4.75, 11.9],
                      [4.9, 10.8], [5.1, 10.3], [5.2, 10.0]);

  var ICONS = {

    /* ---- things with anatomy ---------------------------------------- */

    /* Flared sides under a round dome, a rim that overhangs them both, a
       clapper under it and a nub on top. Drawn onto the ghost: the ink fills
       the box, the dome is a true half circle, and the sides lean out - a bell
       drawn with upright sides reads as a lampshade. */
    bell: {
      shell:  bellSide,
      shellB: mirror(bellSide),
      shellC: arc(6.8, 180, 270, 12, 10.0),
      shellD: arc(6.8, 270, 360, 12, 10.0),
      base:   line([3.2, 17.1], [20.8, 17.1]),
      core:   arc(2.7, 0, 180, 12, 17.4),
      mark:   arc(1.35, 180, 360, 12, 3.2)
    },

    /* A handset: the body is one arc of a circle centred in the box, running
       corner to corner through the lower left, and each cup is a half turn of
       a small circle centred exactly on the body's own end point - so ear and
       mouth match by construction. */
    /* A handset: a bowed body, and a cup flared across each of its ends. The
       cups are placed from the body's own end points and swept 150 degrees
       rather than a full half turn - a semicircle closes into a curl and the
       whole thing reads as a hook. */

    mobile: withBody(box(7.2, 2.4, 16.8, 21.6, 2.6), {
      core: line([10.6, 5.4], [13.4, 5.4]),
      cap:  arc(1.0, 180, 360, 12, 18.9),
      base: arc(1.0, 0, 180, 12, 18.9)
    }),

    camera: withBody(box(2.4, 6.6, 21.6, 19.4, 3.2), {
      core: arc(3.9, 180, 360, 12, 13.0),
      mark: arc(3.9, 0, 180, 12, 13.0),
      cap:  line([8.6, 6.6], [10.4, 4.2])
    }),

    /* Two flanks meeting at the point, a lobe on each shoulder. Widened
       against the ghost: a heart drawn tall reads as a spade. */
    heart: {
      shell:  part([12, 21.0], [9.0, 18.4], [5.0, 15.4], [3.0, 12.4],
                   [2.3, 11.3], [2.0, 10.4], [2.0, 9.6]),
      shellB: mirror(part([12, 21.0], [9.0, 18.4], [5.0, 15.4], [3.0, 12.4],
                          [2.3, 11.3], [2.0, 10.4], [2.0, 9.6])),
      cap:    arc(5.0, 180, 360, 7.0, 9.6),
      mark:   arc(5.0, 180, 360, 17.0, 9.6)
    },

    /* Two puffs on one base, each arc stopped exactly where the two circles
       cross - solved, not eyeballed. Drawn as full bumps they overlap and
       leave a stroke running through the middle of the cloud, which is what
       the first pass did. */
    cloud: {
      shell:  arc(4.6, 180, 292.5, 8.6, 16.4),
      shellB: arc(6.0, 225.1, 360, 14.6, 16.4),
      base:   line([4.0, 16.4], [20.6, 16.4])
    },

    /* The shackle's feet land exactly on the body's top corners, so it is part
       of the outline rather than something sitting on it. That is the whole
       difference in the move: joined, it stretches up out of the top edge and
       folds back down into it; a tenth of a unit short and it is a fixture
       that has to grow from nothing. The radius is not chosen - it is half the
       top edge, because the feet are the corners. */
    lock: withBody(box(4.2, 9.8, 19.8, 20.0, 2.6), {
      cap:  arc(5.2, 180, 360, 12, 9.8),
      core: arc(1.3, 180, 540, 12, 14.9)
    }),

    user: {
      shell:  arc(3.8, 180, 360, 12, 8.0),
      shellB: arc(3.8, 0, 180, 12, 8.0),
      base:   arc(7.6, 202, 338, 12, 20.6)
    },

    message: withBody(box(2.6, 3.8, 21.4, 16.6, 3.4), {
      mark: part([8.8, 16.6], [8.6, 18.2], [8.2, 19.6], [7.6, 21.0],
                 [9.0, 20.0], [10.6, 18.6], [11.8, 16.6])
    }),

    /* ---- the plainer half ------------------------------------------- */

    circle: { shell: circle(8.2)[0], shellB: circle(8.2)[1] },

    /* A lens: two lids that share their corners. Each is the arc through
       (3,12), its own apex and (21,12), so the radius and centre are solved
       from the chord and the rise rather than picked - lids drawn from two
       unrelated circles cross near the corners and the eye becomes a bowtie. */
    eye: {
      shell:  arc(10.6, 211.9, 328.1, 12, 17.6),
      shellB: arc(10.6, 31.9, 148.1, 12, 6.4),
      core:   circle(2.6)[0],
      mark:   circle(2.6)[1]
    },

    /* A crescent: the rim, and a terminator that starts and ends on the rim's
       own corners and bows back into the disc. Solved from those corners, so
       the two curves meet at a point instead of leaving a gap. */
    moon: {
      shell:  arc(8.6, 58, 302),
      shellB: arc(9.34, 128.7, 231.3, 22.4, 12)
    },

    wave: {
      shell:  arc(2.8, 180, 360, 6.8, 12),
      shellB: arc(2.8, 0, 180, 12.4, 12),
      core:   arc(2.8, 180, 360, 18.0, 12)
    },

    /* The page's own ease-in-out, drawn as the S it is. */
    ease: {
      shell: part([3.6, 20.4], [8.0, 20.4], [9.2, 12.0], [12, 12],
                  [14.8, 12.0], [16.0, 3.6], [20.4, 3.6])
    },

    menu:   { cap: line([4, 7], [20, 7]), core: line([4, 12], [20, 12]), base: line([4, 17], [20, 17]) },
    equals: { cap: line([4, 9], [20, 9]), base: line([4, 15], [20, 15]) },
    minus:  { core: line([4, 12], [20, 12]) },

    plus:   { shell: line([12, 4], [12, 20]), shellB: line([4, 12], [20, 12]) },
    close:  { like: 'plus', turn: 45 },

    'chevron.right': { shell: line([8.6, 3.8], [16.8, 12]), shellB: line([16.8, 12], [8.6, 20.2]) },
    'chevron.down':  { like: 'chevron.right', turn: 90 },
    'chevron.left':  { like: 'chevron.right', turn: 180 },
    'chevron.up':    { like: 'chevron.right', turn: 270 },

    'arrow.right': {
      shell: line([3.2, 12], [20.2, 12]),
      cap:   line([13.4, 5.2], [20.4, 12]),
      base:  line([20.4, 12], [13.4, 18.8])
    },
    'arrow.down':  { like: 'arrow.right', turn: 90 },
    'arrow.left':  { like: 'arrow.right', turn: 180 },
    'arrow.up':    { like: 'arrow.right', turn: 270 },

    check: { shell: line([3.8, 12.4], [9.6, 18.4]), shellB: line([9.6, 18.4], [20.2, 5.6]) },
    play:  { shell: line([7.2, 3.6], [20.0, 12]), shellB: line([20.0, 12], [7.2, 20.4]), base: line([7.2, 20.4], [7.2, 3.6]) },
    pause: { shell: line([8.6, 4.0], [8.6, 20.0]), shellB: line([15.4, 4.0], [15.4, 20.0]) }
  };

  var EASES = {
    'ease-out':    [0.16, 1, 0.3, 1],
    'ease-in-out': [0.65, 0, 0.35, 1],
    'ease-snap':   [0.34, 1.4, 0.64, 1],
    linear:        null
  };

  var STAGGER = 0.07;   /* share of the run each part waits behind the last */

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

  /* ---- the reference ghost -------------------------------------------- */

  var GHOST = {
    bell: 'bell', mobile: 'iphone', camera: 'camera',
    heart: 'heart', cloud: 'cloud', lock: 'lock', user: 'person',
    message: 'message', circle: 'circle', eye: 'eye', moon: 'moon',
    play: 'play', pause: 'pause', menu: 'line.3.horizontal',
    plus: 'plus', close: 'xmark', check: 'checkmark', minus: 'minus',
    equals: 'equal', wave: 'waveform.path',
    'chevron.right': 'chevron.right', 'chevron.left': 'chevron.left',
    'chevron.up': 'chevron.up', 'chevron.down': 'chevron.down',
    'arrow.right': 'arrow.right', 'arrow.left': 'arrow.left',
    'arrow.up': 'arrow.up', 'arrow.down': 'arrow.down'
  };

  var SF = null, sfState = 'cold';

  function loadGhosts(done) {
    if (sfState === 'ready' || sfState === 'absent') { done(sfState); return; }
    sfState = 'loading';
    fetch('source/sf-symbols.json')
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { SF = d; sfState = 'ready'; })
      .catch(function () { sfState = 'absent'; })
      .then(function () { done(sfState); });
  }

  /* ---- resolving ------------------------------------------------------ */

  function centre(parts) {
    var n = 0, x = 0, y = 0;
    ROLES.forEach(function (role) {
      var p = parts[role];
      if (!p) return;
      x += p[0] + p[6] + p[12]; y += p[1] + p[7] + p[13]; n += 3;
    });
    return n ? [x / n, y / n] : [MID, MID];
  }

  function collapsed(c) {
    var out = [];
    for (var i = 0; i < 7; i++) { out.push(c[0], c[1]); }
    return out;
  }

  function def(name) {
    var ic = ICONS[name];
    if (!ic) return null;
    var base = ic.like ? ICONS[ic.like] : ic;
    var parts = {};
    ROLES.forEach(function (role) { if (base[role]) parts[role] = base[role]; });
    var c = centre(parts);
    return {
      parts: parts,
      turn: ic.turn || 0,
      group: ic.like || name,
      full: ROLES.map(function (role) { return parts[role] || collapsed(c); })
    };
  }

  /* ---- splitting a stroke, rather than growing a new one -------------- */

  /* A cubic cut in half, exactly, by de Casteljau. The two halves together
     are the same curve - nothing moves, nothing is approximated. */
  function halve(x0, y0, x1, y1, x2, y2, x3, y3) {
    var ax = (x0 + x1) / 2, ay = (y0 + y1) / 2;
    var bx = (x1 + x2) / 2, by = (y1 + y2) / 2;
    var cx = (x2 + x3) / 2, cy = (y2 + y3) / 2;
    var dx = (ax + bx) / 2, dy = (ay + by) / 2;
    var ex = (bx + cx) / 2, ey = (by + cy) / 2;
    var mx = (dx + ex) / 2, my = (dy + ey) / 2;
    return [[x0, y0, ax, ay, dx, dy, mx, my], [mx, my, ex, ey, cx, cy, x3, y3]];
  }

  /* One part becomes two, covering exactly the same ground. A part is two
     cubics, so each half-part is one of them, halved again to keep the two
     cubic shape every part has. This is the whole answer to an icon with
     fewer strokes becoming one with more: the stroke is divided, not
     supplemented. Nothing is born at a point, nothing dies at one, and the
     line stays a line the whole way across. */
  function splitPart(p) {
    function asPart(c) {
      var h = halve(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]);
      return [h[0][0], h[0][1], h[0][2], h[0][3], h[0][4], h[0][5], h[0][6], h[0][7],
              h[1][2], h[1][3], h[1][4], h[1][5], h[1][6], h[1][7]];
    }
    return [
      asPart([p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7]]),
      asPart([p[6], p[7], p[8], p[9], p[10], p[11], p[12], p[13]])
    ];
  }

  /* The same stroke drawn the other way round. Free, because a curve is the
     same curve backwards - and it keeps a stroke from having to twist end over
     end to meet its partner, which was half of what looked like tangling. */
  function reversePart(p) {
    var out = [];
    for (var k = 6; k >= 0; k--) out.push(p[k * 2], p[k * 2 + 1]);
    return out;
  }

  function partLength(p) {
    var d = 0;
    for (var i = 0; i < 12; i += 2) d += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    return d;
  }

  /* Split the longest parts until there are `want` of them, keeping the order
     they run in. The longest first, so the pieces stay even - splitting the
     short one twice gives one stroke doing most of the work and two slivers
     doing none, and the morph then pivots around the slivers. */
  function divide(parts, want) {
    var out = parts.slice();
    while (out.length < want) {
      var at = 0, best = -1;
      out.forEach(function (p, i) {
        var len = partLength(p);
        if (len > best) { best = len; at = i; }
      });
      var two = splitPart(out[at]);
      out.splice(at, 1, two[0], two[1]);
    }
    return out;
  }

  /* The outer form in the order it is drawn, found by following end points
     rather than trusting the order the roles happen to be written in - a
     bell's two sides are authored either side of its dome, and a ring that
     believes the role order crosses itself. */
  /* Which roles make up the form. Normally the four shells - but an icon
     made only of bars has no shell at all, and treating its bars as fixtures
     means a menu reaching a circle grows four new arcs out of nothing while
     three perfectly good strokes shrink away. They are the form, so they are
     the ring, and they divide and stretch into it instead. */
  function ringRoles(d) {
    var live = ROLES.filter(function (r) {
      return d.parts[r] && size(d.parts[r]) > 0.05;
    });
    var isShell = function (r) { return r.indexOf('shell') === 0; };
    var shells = live.filter(isShell);
    if (!shells.length) return live;

    /* The form is the shells plus anything joined to them. An arrow's two
       head strokes are named cap and base, but they meet the shaft end to
       end, so they are the drawing - treat them as fixtures and the head
       appears out of nothing every time an arrow is reached. A bell's rim is
       named base too and touches nothing, so it stays a fixture and is right
       to arrive. Connection decides it, not the name. */
    var ends = function (r) {
      var q = spin(d.parts[r], d.turn);
      return [[q[0], q[1]], [q[12], q[13]]];
    };
    var touching = function (r, set) {
      var e = ends(r);
      return set.some(function (o) {
        var f = ends(o);
        return e.some(function (x) {
          return f.some(function (y) { return Math.hypot(x[0] - y[0], x[1] - y[1]) < 0.6; });
        });
      });
    };

    var inRing = shells.slice();
    var added = true;
    while (added) {
      added = false;
      live.forEach(function (r) {
        if (inRing.indexOf(r) >= 0) return;
        if (touching(r, inRing)) { inRing.push(r); added = true; }
      });
    }
    return ROLES.filter(function (r) { return inRing.indexOf(r) >= 0; });
  }

  function ring(d) {
    var left = ringRoles(d).map(function (r) { return spin(d.parts[r], d.turn); });
    if (left.length < 2) return left;
    var out = [left.shift()];
    var near = function (ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by) < 0.5; };
    while (left.length) {
      var tailX = out[out.length - 1][12], tailY = out[out.length - 1][13];
      var found = -1, flip = false;
      for (var i = 0; i < left.length && found < 0; i++) {
        if (near(tailX, tailY, left[i][0], left[i][1])) found = i;
        else if (near(tailX, tailY, left[i][12], left[i][13])) { found = i; flip = true; }
      }
      if (found < 0) { out.push(left.shift()); continue; }
      var next = left.splice(found, 1)[0];
      if (flip) {
        var rev = [];
        for (var k = 6; k >= 0; k--) rev.push(next[k * 2], next[k * 2 + 1]);
        next = rev;
      }
      out.push(next);
    }
    return out;
  }

  function shortest(from, to) {
    var d = (to - from) % 360;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  }

  /* ---- how a part gets from here to there ----------------------------- */

  /* Procrustes over a part's seven points: the turn, the uniform scale and
     the travel that best carry one onto the other, in closed form. Straight
     interpolation of control points is what made these transitions ordinary -
     a dome becoming a lens shrank through an oval instead of turning, because
     nothing in a lerp knows the two are the same shape rotated. Solved this
     way, the part turns, and only what the turn cannot explain is interpolated
     on top. */
  function fitPart(a, b) {
    var n = 7, i, mpx = 0, mpy = 0, mqx = 0, mqy = 0;
    for (i = 0; i < n; i++) { mpx += a[i * 2]; mpy += a[i * 2 + 1]; mqx += b[i * 2]; mqy += b[i * 2 + 1]; }
    mpx /= n; mpy /= n; mqx /= n; mqy /= n;
    var dot = 0, cross = 0, pp = 0;
    for (i = 0; i < n; i++) {
      var px = a[i * 2] - mpx, py = a[i * 2 + 1] - mpy;
      var qx = b[i * 2] - mqx, qy = b[i * 2 + 1] - mqy;
      dot += px * qx + py * qy;
      cross += px * qy - py * qx;
      pp += px * px + py * py;
    }
    var ang = 0, sc = 1;
    if (pp > 1e-6) {
      ang = Math.atan2(cross, dot);
      sc = (dot * Math.cos(ang) + cross * Math.sin(ang)) / pp;
      if (!isFinite(sc) || Math.abs(sc) < 1e-4) sc = 1;
    }
    function make(angle, scale, fx, fy, tx, ty) {
      var c = Math.cos(angle), s2 = Math.sin(angle);
      return function (x, y) {
        var dx = (x - fx) * scale, dy = (y - fy) * scale;
        return [dx * c - dy * s2 + tx, dx * s2 + dy * c + ty];
      };
    }
    return {
      angle: ang, scale: sc,
      travel: Math.hypot(mqx - mpx, mqy - mpy),
      inv: make(-ang, 1 / sc, mqx, mqy, mpx, mpy),
      /* The pose partway. Rotation and scale ease from nothing to the full
         solve, so a quarter turn is a quarter turn and not a shortcut across
         the middle. */
      at: function (e) {
        return make(ang * e, 1 + (sc - 1) * e, mpx, mpy,
                    mpx + (mqx - mpx) * e, mpy + (mqy - mpy) * e);
      }
    };
  }

  function partSize(p) { return size(p); }

  function plan(fromName, toName) {
    var a = def(fromName), b = def(toName);
    if (!a || !b) return null;
    if (a.group === b.group) {
      return {
        rigid: true, full: a.full,
        from: a.turn, to: a.turn + shortest(a.turn, b.turn),
        weight: Math.abs(shortest(a.turn, b.turn)) / 90
      };
    }

    /* A part collapsed onto its own middle. A fixture with no counterpart -
       a lock's shackle, an eye's pupil - should grow out of the place it
       belongs and sink back into it. Standing it in at the icon's centre of
       mass instead, which is what def() does for want of anything better,
       flies it in from the middle of the drawing: the shackle arrives from
       inside the body and the whole thing looks assembled rather than drawn. */
    function collapseTo(p) {
      var cx = (p[0] + p[6] + p[12]) / 3, cy = (p[1] + p[7] + p[13]) / 3;
      var out = [];
      for (var i = 0; i < 7; i++) out.push(cx, cy);
      return out;
    }

    /* One pair of parts: how it gets from here to there. */
    function makePair(role, pa, pb) {
      var liveA = partSize(pa) > 0.05, liveB = partSize(pb) > 0.05;
      if (!liveA && liveB) pa = collapseTo(pb);
      else if (liveA && !liveB) pb = collapseTo(pa);
      var pose = (liveA && liveB) ? fitPart(pa, pb) : null;
      var local = pb.slice();
      if (pose) {
        for (var k = 0; k < 7; k++) {
          var q = pose.inv(pb[k * 2], pb[k * 2 + 1]);
          local[k * 2] = q[0]; local[k * 2 + 1] = q[1];
        }
      }
      var residual = 0;
      for (var j = 0; j < 14; j += 2) {
        residual += Math.hypot(local[j] - pa[j], local[j + 1] - pa[j + 1]);
      }
      return {
        role: role, a: pa, b: pb, local: local, pose: pose,
        shell: role === 'shell',
        grows: !liveA && liveB,
        shrinks: liveA && !liveB,
        move: pose ? pose.travel + residual / 7 : 0
      };
    }

    function mid(part) {
      return [(part[0] + part[6] + part[12]) / 3, (part[1] + part[7] + part[13]) / 3];
    }

    /* Every live stroke of one icon, in drawing order: the outline first,
       walked end to end, then anything standing apart from it. */
    function strokes(d) {
      var inRing = ringRoles(d);
      var out = ring(d).map(function (part) { return { part: part, form: true }; });
      ROLES.forEach(function (r) {
        if (inRing.indexOf(r) >= 0) return;
        if (!d.parts[r] || size(d.parts[r]) <= 0.05) return;
        out.push({ part: spin(d.parts[r], d.turn), form: false });
      });
      return out;
    }

    function mid(part) {
      return [(part[0] + part[6] + part[12]) / 3, (part[1] + part[7] + part[13]) / 3];
    }

    var A = strokes(a), B = strokes(b);
    var pairs = [];

    if (A.length && B.length) {
      /* Both icons are divided until they carry the same number of strokes -
         by splitting, never by inventing. This now covers everything, not just
         the outline: a camera has a lens and a flash where a cloud has nothing
         spare, so the cloud's outline is cut into enough pieces to supply them.
         Nothing is born at a point and nothing dies at one, which is the whole
         of what was still reading as loose bits of line. */
      var want = Math.min(ROLES.length, Math.max(A.length, B.length));
      var partsA = divide(A.map(function (x) { return x.part; }), want);
      var partsB = divide(B.map(function (x) { return x.part; }), want);

      /* Which goes to which, decided on ends rather than middles. Two strokes
         whose middles coincide can still run at right angles to each other, and
         pairing those makes a stroke pivot through the body on the way over.
         Comparing start to start and end to end catches that, and either end
         of a stroke may serve as its start, so the cheaper reading wins. */
      function cost(pa, pb) {
        var rev = reversePart(pb);
        var fwd = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) +
                  Math.hypot(pa[12] - pb[12], pa[13] - pb[13]);
        var bwd = Math.hypot(pa[0] - rev[0], pa[1] - rev[1]) +
                  Math.hypot(pa[12] - rev[12], pa[13] - rev[13]);
        var pen = Math.abs(partLength(pa) - partLength(pb)) * 0.35;
        return bwd < fwd ? { c: bwd + pen, part: rev } : { c: fwd + pen, part: pb };
      }

      var table = partsA.map(function (pa) {
        return partsB.map(function (pb) { return cost(pa, pb); });
      });

      /* The cheapest whole assignment, not the cheapest stroke by stroke.
         Greedy matching takes the two obvious pairs first and leaves the rest
         to swap sides across the middle; rotating the list keeps order but
         hands a detail to whatever happens to land opposite it. With at most
         eight strokes a side, the exact answer is a short search with a cut
         whenever a partial run is already worse than the best complete one. */
      var bestPick = null, bestTotal = Infinity;
      (function search(i, used, running, pick) {
        if (running >= bestTotal) return;
        if (i === want) { bestTotal = running; bestPick = pick.slice(); return; }
        for (var j = 0; j < want; j++) {
          if (used[j]) continue;
          used[j] = 1;
          pick.push(j);
          search(i + 1, used, running + table[i][j].c, pick);
          pick.pop();
          used[j] = 0;
        }
      })(0, {}, 0, []);

      var formCount = ring(a).length;
      partsA.forEach(function (pa, i) {
        pairs.push(makePair(i < formCount ? 'shell' : 'mark', pa, table[i][bestPick[i]].part));
      });
    } else {
      ROLES.forEach(function (role, i) {
        pairs.push(makePair(role, spin(a.full[i], a.turn), spin(b.full[i], b.turn)));
      });
    }

    /* The furthest travelled leads - but the outer form moves as one body.
       It is a single closed outline; staggering its parts against each other
       pulls it apart and the first half of a heavy morph becomes a tangle of
       loose strokes. */
    var shellMove = 0;
    pairs.forEach(function (p) { if (p.shell) shellMove = Math.max(shellMove, p.move); });
    var rest = pairs.filter(function (p) { return !p.shell; })
                    .sort(function (x, y) { return y.move - x.move; });
    var queue = [{ move: shellMove, isShell: true }].concat(rest)
                    .sort(function (x, y) { return y.move - x.move; });
    var shellSlot = 0;
    queue.forEach(function (q, i) { if (q.isShell) shellSlot = i; });
    pairs.forEach(function (p) {
      p.slot = p.shell ? shellSlot : queue.indexOf(p);
    });

    var live = pairs.filter(function (p) { return p.move > 0; });
    var weight = live.length
      ? live.reduce(function (t, p) { return t + p.move; }, 0) / live.length / 6
      : 0.3;

    return { rigid: false, pairs: pairs, weight: Math.min(1.6, Math.max(0.25, weight)) };
  }

  /* Timing. These are the numbers the transitions live or die on, so they are
     named rather than buried: a part sets off behind the one before it, a part
     that is leaving goes early and is gone before the arrivals land, and a
     part that is arriving comes late, into the space the others have made. */
  var LEAVE  = 0.58;   /* a departing part is finished by here */
  var ARRIVE = 0.40;   /* an arriving part starts here */
  var DIP    = 0.03;   /* how far the whole mark draws breath, at full weight */

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /* A plan, at a moment: the parts to draw and the transform to draw them
     under. The bench and the piece both come through here, so there is one
     description of what a morph looks like partway.
     
     Everything moves on the page's ease-in-out: slowly out of rest, quickly
     through the middle, slowly back into rest. An asymmetric curve suits a
     thing arriving from somewhere else, and these are not arriving - it is
     one mark rearranging itself, and it should be still at both ends. The
     clocks stay separate, so a part's pose, its change of shape and its
     arrival still start and finish at different moments; they just share the
     one curve now. */
  function frameOf(p, raw, curve) {
    if (p.rigid) {
      var turn = p.from + (p.to - p.from) * bezier(curve || EASES['ease-in-out'], raw);
      return { parts: p.full, transform: 'rotate(' + turn.toFixed(2) + ' 12 12)' };
    }

    var span = 1 - STAGGER * 4;   /* the body, plus four followers */
    var parts = p.pairs.map(function (pr) {
      var e, shapeCurve;
      if (pr.shrinks) {
        e = clamp01(raw / LEAVE);
        shapeCurve = EASES['ease-in-out'];
      } else if (pr.grows) {
        e = clamp01((raw - ARRIVE) / (1 - ARRIVE));
        shapeCurve = EASES['ease-in-out'];
      } else {
        e = clamp01((raw - pr.slot * STAGGER) / span);
        shapeCurve = EASES['ease-in-out'];
      }

      var eShape = bezier(shapeCurve, e);
      var ePose  = bezier(EASES['ease-in-out'], e);
      var at = pr.pose ? pr.pose.at(ePose) : null;

      var out = new Array(14);
      for (var k = 0; k < 7; k++) {
        var x = pr.a[k * 2] + (pr.local[k * 2] - pr.a[k * 2]) * eShape;
        var y = pr.a[k * 2 + 1] + (pr.local[k * 2 + 1] - pr.a[k * 2 + 1]) * eShape;
        if (at) {
          var q = at(x, y);
          out[k * 2] = q[0]; out[k * 2 + 1] = q[1];
        } else {
          out[k * 2] = x; out[k * 2 + 1] = y;
        }
      }
      return out;
    });

    /* The mark draws breath: a shallow dip in scale across the move, deepest
       where the most is happening. Three hundredths at full weight - nobody
       reads it as a scale, they read it as the icon gathering itself. */
    var dip = 1 - DIP * p.weight * Math.sin(Math.PI * raw);
    return {
      parts: parts,
      transform: 'translate(12 12) scale(' + dip.toFixed(4) + ') translate(-12 -12)'
    };
  }

  window.Glyph = {
    icons: ICONS, roles: ROLES, eases: EASES,
    def: def, plan: plan, partPath: partPath, size: size, frame: frameOf
  };

  /* ---- the bench ------------------------------------------------------ */

  function mount(root) {
    var group = root.querySelector('[data-group]');
    var slots = Array.prototype.slice.call(root.querySelectorAll('[data-part]'));
    var strip = root.querySelector('[data-strip]');
    var easeSel = root.querySelector('[data-ease]');
    var durIn = root.querySelector('[data-duration]');
    var readout = root.querySelector('[data-readout]');
    var cycleBtn = root.querySelector('[data-cycle]');
    var ghostBtn = root.querySelector('[data-ghost]');
    var ghostPath = root.querySelector('[data-ghost-path]');
    if (!group || slots.length < ROLES.length) return null;

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var names = Object.keys(ICONS);
    var current = 'bell';
    var raf = 0, cycling = false, timer = null;

    Object.keys(EASES).forEach(function (n) {
      var o = document.createElement('option');
      o.value = n; o.textContent = n;
      easeSel.appendChild(o);
    });
    easeSel.value = 'ease-out';

    var buttons = {};
    names.forEach(function (name) {
      var d = def(name);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'glyph-pick';
      b.title = name;
      b.setAttribute('aria-label', name);
      var s = '<svg viewBox="0 0 24 24" aria-hidden="true">';
      ROLES.forEach(function (role) {
        if (!d.parts[role]) return;
        s += '<path d="' + partPath(spin(d.parts[role], d.turn)) + '"/>';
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

    function paint(parts, transform) {
      group.setAttribute('transform', transform || '');
      slots.forEach(function (el, i) {
        var p = parts[i];
        /* A morph can use fewer slots than the alphabet allows - the outline
           divides to whatever both sides need, and the spares stay empty. */
        if (!p) { el.setAttribute('d', ''); el.setAttribute('opacity', '0'); return; }
        el.setAttribute('d', partPath(p));
        el.setAttribute('opacity', Math.max(0, Math.min(1, size(p) / 1.6)).toFixed(3));
      });
    }

    /* The ghost only ever shows the icon we have landed on: comparing a moving
       thing to a still one says nothing. */
    function ghost(name) {
      if (!ghostPath) return;
      var on = ghostBtn && ghostBtn.getAttribute('aria-pressed') === 'true';
      var d = (on && SF && name && GHOST[name]) ? SF[GHOST[name]] : '';
      ghostPath.setAttribute('d', d || '');
    }

    function show(name) {
      var d = def(name);
      paint(d.full, 'rotate(' + d.turn.toFixed(2) + ' 12 12)');
      ghost(name);
      current = name;
      mark(name);
      readout.textContent = name + ' · ' + Object.keys(d.parts).join(' ') +
        ' · ' + Object.keys(d.parts).length + ' of ' + ROLES.length +
        (d.turn ? ' · ' + d.turn + '°' : '');
    }

    function go(name) {
      if (name === current) return;
      cancelAnimationFrame(raf);
      var p = plan(current, name);
      if (!p) return;
      if (reduced.matches) { show(name); return; }

      var dur = Math.max(80, Number(durIn.value) || 700);
      var curve = EASES[easeSel.value];
      var t0 = 0;
      ghost(null);

      readout.textContent = current + ' → ' + name + ' · ' +
        (p.rigid ? 'rotating ' + Math.round(p.to - p.from) + '°, geometry held'
                 : 'by role: ' + p.pairs.filter(function (pr) {
                     return size(pr.a) > 0.01 && size(pr.b) > 0.01;
                   }).map(function (pr) { return pr.role; }).join(' '));

      function frame(now) {
        if (!t0) t0 = now;
        var raw = Math.min(1, (now - t0) / dur);
        var f = frameOf(p, raw, curve);
        paint(f.parts, f.transform);
        if (raw < 1) { raf = requestAnimationFrame(frame); return; }
        show(name);
      }
      raf = requestAnimationFrame(frame);
    }

    function stopCycle() {
      cycling = false;
      clearTimeout(timer);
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
        go(names[(names.indexOf(current) + 1) % names.length]);
        timer = setTimeout(step, Math.max(80, Number(durIn.value) || 700) + 500);
      })();
    }

    function toggleGhost() {
      var on = ghostBtn.getAttribute('aria-pressed') !== 'true';
      ghostBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (!on) { ghost(null); return; }
      loadGhosts(function (state) {
        if (state !== 'ready') {
          ghostBtn.setAttribute('aria-pressed', 'false');
          readout.textContent = 'No source/sf-symbols.json - run tools/sf-symbols.swift';
          return;
        }
        ghost(current);
      });
    }

    if (ghostBtn) ghostBtn.addEventListener('click', toggleGhost);
    cycleBtn.addEventListener('click', cycle);
    show('bell');

    return function teardown() {
      stopCycle();
      cancelAnimationFrame(raf);
      cycleBtn.removeEventListener('click', cycle);
      if (ghostBtn) ghostBtn.removeEventListener('click', toggleGhost);
    };
  }

  window.Glyph.mount = mount;

  var host = document.querySelector('[data-glyph]');
  if (host) mount(host);
})();
