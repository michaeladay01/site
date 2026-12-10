/* atlas.js
 *
 * Type an address and the camera flies to it, on a real map.
 *
 * The map is real tiles and the geocode is a real geocoder. Neither needs a
 * key, which is the whole reason they are the ones used here:
 *
 *  - Nominatim resolves the address. It is OpenStreetMap's own geocoder and it
 *    knows house numbers, so "46 rue Meslay" lands on 46 rue Meslay.
 *  - OpenStreetMap's own tiles draw it. CARTO's Positron was the first choice
 *    and is the closer match to Apple's muted standard, but it now serves an
 *    "API KEY REQUIRED" placeholder above about zoom fourteen, which looks
 *    like a map until you read it. OSM's rendering is louder than this page,
 *    so one grade quiets it on the way in.
 *
 * An earlier version drew its own city, because MapKit JS needs a token nobody
 * here can mint. It is in git history and it was wrong for one reason worth
 * keeping: a map that invents where a street is looks exactly like a map that
 * knows, and that is worse than no map at all. Nothing is invented now. If an
 * address cannot be found the piece says so and does not move.
 *
 * With a MapKit token in window.MAPKIT_TOKEN the piece uses Apple's own map and
 * geocoder instead. Same flight, same camera code, different ground.
 *
 * The flight is the point, and it is ours either way. MapKit's animated
 * setters - and every tile library's - run on a curve we do not control and
 * cannot stage, so the camera is driven frame by frame: centre, heading and
 * altitude set directly every tick against the page's own easing.
 *
 *  - The move is four legs, not one. Lift, run, turn in, descend. A single
 *    interpolation from A to B reads as a slide across a texture; separating
 *    the climb from the travel and the turn from the descent is what makes it
 *    read as going somewhere. The legs overlap at the seams, because a camera
 *    that comes to rest between legs looks like four moves.
 *  - The last leg approaches along a bearing, from about a quarter mile back,
 *    so you arrive up the road rather than dropping onto the roof. The approach
 *    bearing is the reverse of the travel bearing, so the run and the arrival
 *    are one line and the turn is a correction, not a pivot.
 *  - Altitude is eased in log space. Linear metres spend most of the leg near
 *    the ground and snap at the top, because what the eye reads is the ratio.
 *  - Heading interpolates the short way round. Raw lerp on degrees takes a 350
 *    degree turn to go ten.
 *  - There is no fixed start. The first flight invents one a couple of
 *    kilometres off, so there is always a run-in; after that each flight leaves
 *    from wherever the last one landed, which is why Paris to Tokyo actually
 *    crosses the map.
 *
 * Things in the tile layer that are easy to undo by tidying:
 *
 *  - Zoom is continuous and tiles are not. The fractional zoom picks the
 *    nearest integer level and scales it, so the camera descends through
 *    levels instead of stepping between them.
 *  - A level is only moved onto once its tiles have arrived, and the last good
 *    one is drawn underneath until then. Swapping on the zoom number alone
 *    leaves blank ground for a frame or two at every step, which on a descent
 *    this short is most of it.
 *  - Tiles are drawn half a pixel over their own edge. Exactly 256 leaves hair
 *    gaps between them once the map is rotated.
 *  - Nothing is fetched that is not on screen: the set comes from the four
 *    corners of the viewport, brought back into tile pixels.
 *
 * No dependencies and no tile library - the layer is Web Mercator and
 * drawImage. Same lifecycle as the other benches: mounts on its frame, parks
 * off screen, and reduced motion gets the destination without the flight.
 */
(function () {
  'use strict';

  var MAPKIT_SRC = 'https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.js';

  var GEOCODER = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=';

  /* OpenStreetMap's own tiles. CARTO's Positron is the closer match to Apple's
     muted standard and was the first choice, but it now serves an "API KEY
     REQUIRED" placeholder above about zoom fourteen - which looks like a map
     until you read it. These are keyless at every zoom, and the grade below
     does the quieting instead. */
  var TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  var MAXZ = 19;

  /* OSM's own rendering is louder than this page. One grade sits it in the
     palette; dark mode inverts rather than swapping source, because there is
     no keyless dark raster worth having and an inverted map at least stays
     accurate. */
  var GRADE = {
    light: 'saturate(0.55) contrast(0.94) brightness(1.04)',
    dark:  'invert(0.92) hue-rotate(180deg) saturate(0.55) brightness(0.92) contrast(1.05)'
  };

  /* The flight, in milliseconds. These are the piece. */
  var LEGS = { lift: 900, run: 2400, turn: 700, descend: 1800 };
  var OVERLAP = 180;     /* each leg starts this early, so the seams do not stall */

  var ARRIVAL = 220;     /* metres: altitude at the pin              */
  var RUN_IN  = 420;     /* metres: how far back the approach starts */
  var SEED_M  = 2400;    /* metres: where the first flight begins    */
  var CEILING = 900000;  /* metres: as far back as a long run pulls  */

  /* How much ground the frame shows, as a multiple of altitude. One number
     turns altitude into a scale, so the flight only ever talks about height. */
  var SPREAD = 2.2;

  var R = 6371000;
  var D2R = Math.PI / 180, R2D = 180 / Math.PI;

  /* The page's own curves as functions. style.css holds the same three as
     cubic-beziers; these read as the same hand without a solver per frame. */
  function easeOut(t)   { return 1 - Math.pow(1 - t, 3); }
  function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function clamp01(t)   { return t < 0 ? 0 : t > 1 ? 1 : t; }

  /* --- spherical helpers -------------------------------------------------- */

  function bearing(a, b) {
    var p1 = a.latitude * D2R, p2 = b.latitude * D2R;
    var dl = (b.longitude - a.longitude) * D2R;
    var y = Math.sin(dl) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) * R2D + 360) % 360;
  }

  function distance(a, b) {
    var p1 = a.latitude * D2R, p2 = b.latitude * D2R;
    var dp = p2 - p1, dl = (b.longitude - a.longitude) * D2R;
    var s = Math.sin(dp / 2) * Math.sin(dp / 2) +
            Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  function offset(from, deg, metres) {
    var p1 = from.latitude * D2R, l1 = from.longitude * D2R;
    var b = deg * D2R, d = metres / R;
    var p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
    var l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1),
                             Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return { latitude: p2 * R2D, longitude: ((l2 * R2D + 540) % 360) - 180 };
  }

  function along(a, b, t) {
    var p1 = a.latitude * D2R, l1 = a.longitude * D2R;
    var p2 = b.latitude * D2R, l2 = b.longitude * D2R;
    var d = distance(a, b) / R;
    if (d < 1e-9) return { latitude: a.latitude, longitude: a.longitude };
    var sd = Math.sin(d);
    var A = Math.sin((1 - t) * d) / sd, B = Math.sin(t * d) / sd;
    var x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    var y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    var z = A * Math.sin(p1) + B * Math.sin(p2);
    return { latitude: Math.atan2(z, Math.sqrt(x * x + y * y)) * R2D,
             longitude: Math.atan2(y, x) * R2D };
  }

  function turnTo(from, to, t) {
    var d = ((to - from + 540) % 360) - 180;
    return (from + d * t + 360) % 360;
  }

  function climb(from, to, t) {
    return Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * t);
  }

  function fmt(c) {
    return Math.abs(c.latitude).toFixed(4) + '° ' + (c.latitude >= 0 ? 'N' : 'S') +
      '   ' + Math.abs(c.longitude).toFixed(4) + '° ' + (c.longitude >= 0 ? 'E' : 'W');
  }

  function metres(m) {
    return m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' km'
                     : Math.round(m) + ' m';
  }

  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function token(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  /* --- Web Mercator -------------------------------------------------------
     Everything in the tile layer is in tile pixels at a given zoom: 256 to a
     tile, 256 * 2^z around the world. */

  function project(coord, z) {
    var s = 256 * Math.pow(2, z);
    var lat = Math.max(-85.05112878, Math.min(85.05112878, coord.latitude));
    var sin = Math.sin(lat * D2R);
    return {
      x: (coord.longitude + 180) / 360 * s,
      y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s
    };
  }

  /* --- the piece ----------------------------------------------------------- */

  function mount(root) {
    var frame   = root.querySelector('[data-atlas-map]');
    var form    = root.querySelector('[data-atlas-form]');
    var input   = root.querySelector('[data-atlas-input]');
    var button  = form && form.querySelector('button');
    var status  = root.querySelector('[data-atlas-status]');
    var readout = root.querySelector('[data-atlas-readout]');
    var place   = root.querySelector('[data-atlas-place]');
    if (!frame || !form || !input) return null;

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var dark = window.matchMedia('(prefers-color-scheme: dark)');

    var backend = null;
    var raf = null, flying = false, onScreen = true;
    var here = { latitude: 48.8566, longitude: 2.3522 };
    var heading = 0, altitude = 900;

    function say(text, kind) {
      if (!status) return;
      status.textContent = text || '';
      if (kind) status.setAttribute('data-kind', kind);
      else status.removeAttribute('data-kind');
    }

    function setBusy(on) {
      input.disabled = on;
      if (button) button.disabled = on;
      root.setAttribute('data-flying', on ? 'true' : 'false');
    }

    function report(centre, alt) {
      if (readout) readout.textContent = fmt(centre) + '   ' + metres(alt);
    }

    /* The flight. Four legs sharing one clock, each a slice of it, started
       OVERLAP early so the camera never comes to rest in the middle. */
    function fly(target, label) {
      var from = { latitude: here.latitude, longitude: here.longitude };
      var fromAlt = altitude;
      var fromHdg = heading;

      /* Nothing to fly, or nowhere to fly from: invent a start far enough out
         to have a run-in. */
      if (distance(from, target) < RUN_IN * 2) {
        from = offset(target, hash(label) % 360, SEED_M);
        fromAlt = SEED_M * 0.8;
        fromHdg = bearing(from, target);
      }

      var run = distance(from, target);
      var course = bearing(from, target);
      var gate = offset(target, (course + 180) % 360, RUN_IN);
      var approach = bearing(gate, target);
      var cruise = Math.max(ARRIVAL * 3, Math.min(CEILING, run * 0.62));

      var t0 = { start: 0, end: LEGS.lift };
      var t1 = { start: t0.end - OVERLAP, end: t0.end - OVERLAP + LEGS.run };
      var t2 = { start: t1.end - OVERLAP, end: t1.end - OVERLAP + LEGS.turn };
      var t3 = { start: t2.end - OVERLAP, end: t2.end - OVERLAP + LEGS.descend };
      var total = t3.end;

      function slice(leg, now) { return clamp01((now - leg.start) / (leg.end - leg.start)); }

      var began = null;
      flying = true;
      setBusy(true);

      function tick(now) {
        if (began === null) began = now;
        var ms = now - began;

        var a = easeOut(slice(t0, ms));
        var b = easeInOut(slice(t1, ms));
        var c = easeOut(slice(t2, ms));
        var d = easeInOut(slice(t3, ms));

        var centre = b < 1 ? along(from, gate, b) : along(gate, target, d);
        var hdg = turnTo(turnTo(fromHdg, course, a), approach, c);
        var alt = d > 0 ? climb(cruise, ARRIVAL, d) : climb(fromAlt, cruise, a);

        here = centre; heading = hdg; altitude = alt;
        backend.camera(centre, hdg, alt);
        report(centre, alt);

        if (ms < total) { raf = requestAnimationFrame(tick); return; }

        raf = null;
        flying = false;
        here = target; heading = approach; altitude = ARRIVAL;
        backend.camera(target, approach, ARRIVAL);
        backend.pin(target, label);
        report(target, ARRIVAL);
        setBusy(false);
        say(label, 'ok');
      }

      raf = requestAnimationFrame(tick);
    }

    function arrive(target, label) {
      here = target; heading = 0; altitude = ARRIVAL;
      backend.camera(target, 0, ARRIVAL);
      backend.pin(target, label);
      report(target, ARRIVAL);
      setBusy(false);
      say(label, 'ok');
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = input.value.trim();
      if (!q || flying || !backend) return;
      say('Looking it up…');
      setBusy(true);
      backend.lookup(q, function (hit, why) {
        if (!hit) {
          /* Nothing is guessed. A map that invents a street looks exactly like
             one that knows. */
          setBusy(false);
          if (place) place.textContent = '';
          say(why || 'No such address.', 'warn');
          return;
        }
        if (place) place.textContent = hit.detail || '';
        say('Flying…');
        if (reduced.matches || !onScreen) arrive(hit.coordinate, hit.label);
        else fly(hit.coordinate, hit.label);
      });
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) {
        onScreen = e[0].isIntersecting;
        if (!onScreen && raf !== null) {
          cancelAnimationFrame(raf); raf = null; flying = false; setBusy(false);
        }
        if (backend && backend.park) backend.park(!onScreen);
      }, { threshold: 0 }).observe(frame);
    }

    /* --- backend: real tiles, no key -------------------------------------- */

    function tileBackend() {
      var canvas = document.createElement('canvas');
      canvas.className = 'atlas-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      frame.appendChild(canvas);
      var ctx = canvas.getContext('2d');

      /* Both of these are required by the people whose map this is. */
      var credit = document.createElement('p');
      credit.className = 'atlas-credit';
      credit.innerHTML = '\u00a9 <a href="https://www.openstreetmap.org/copyright" ' +
        'target="_blank" rel="noopener">OpenStreetMap</a> contributors';
      frame.appendChild(credit);

      var w = 0, h = 0, dpr = 1;
      var cam = { coord: here, hdg: 0, alt: 900 };
      var marker = null;
      var tiles = Object.create(null);
      var order = [];
      var ready = null;          /* the last level known to be covered */
      var loop = null, parked = false;

      function resize() {
        var r = frame.getBoundingClientRect();
        dpr = Math.min(2, window.devicePixelRatio || 1);
        w = Math.max(1, Math.round(r.width));
        h = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
      }

      function url(z, x, y) {
        var n = Math.pow(2, z);
        x = ((x % n) + n) % n;              /* the world wraps; the tile grid does not */
        return TILES.replace('{z}', z).replace('{x}', x).replace('{y}', y);
      }

      function tile(z, x, y) {
        var n = Math.pow(2, z);
        if (y < 0 || y >= n) return null;   /* past the poles there is nothing to ask for */
        var key = z + '/' + x + '/' + y;
        var t = tiles[key];
        if (t) return t;
        var img = new Image();
        img.crossOrigin = 'anonymous';
        t = { img: img, ok: false };
        img.onload = function () { t.ok = true; };
        img.onerror = function () { t.failed = true; };
        img.src = url(z, x, y);
        tiles[key] = t;
        order.push(key);
        /* A long flight touches a lot of ground. Hold what a page can hold and
           drop the oldest. */
        while (order.length > 700) delete tiles[order.shift()];
        return t;
      }

      /* Altitude becomes a fractional zoom; the integer level is what gets
         drawn, and k is what it is drawn at. */
      function level() {
        var mpp = cam.alt * SPREAD / h;                 /* metres per css pixel */
        var zf = Math.log(156543.03392804097 * Math.cos(cam.coord.latitude * D2R) / mpp)
               / Math.LN2;
        zf = Math.max(1, Math.min(MAXZ, zf));
        return { zf: zf, z: Math.max(1, Math.min(MAXZ, Math.round(zf))) };
      }

      /* The four corners of the viewport, back in tile pixels. Nothing off
         screen is ever asked for. */
      function box(z, zf) {
        var k = Math.pow(2, zf - z);
        var a = cam.hdg * D2R, ca = Math.cos(a), sa = Math.sin(a);
        var c = project(cam.coord, z);
        var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (var i = 0; i < 4; i++) {
          var u = (i === 1 || i === 2 ? w : 0) - w / 2;
          var v = (i >= 2 ? h : 0) - h / 2;
          var px = c.x + (u * ca - v * sa) / k;
          var py = c.y + (u * sa + v * ca) / k;
          if (px < x0) x0 = px;
          if (px > x1) x1 = px;
          if (py < y0) y0 = py;
          if (py > y1) y1 = py;
        }
        return { x0: x0, x1: x1, y0: y0, y1: y1, k: k, c: c };
      }

      function place(z, b) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-cam.hdg * D2R);
        ctx.scale(b.k, b.k);
        ctx.translate(-b.c.x, -b.c.y);
      }

      /* Draw one level, and report how much of it had actually arrived - which
         is what decides whether the camera may move onto it. */
      function layer(z, zf) {
        var b = box(z, zf);
        var tx0 = Math.floor(b.x0 / 256), tx1 = Math.floor(b.x1 / 256);
        var ty0 = Math.floor(b.y0 / 256), ty1 = Math.floor(b.y1 / 256);
        if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 150) return 0;   /* a guard, not a budget */

        place(z, b);
        var want = 0, got = 0;
        for (var x = tx0; x <= tx1; x++) {
          for (var y = ty0; y <= ty1; y++) {
            var t = tile(z, x, y);
            if (!t || t.failed) continue;
            want++;
            if (!t.ok) continue;
            got++;
            /* Half a pixel over the edge: exactly 256 leaves hair gaps between
               tiles once the map is rotated. */
            ctx.drawImage(t.img, x * 256, y * 256, 256.5, 256.5);
          }
        }
        return want === 0 ? 0 : got / want;
      }

      function toScreen(coord, z, b) {
        var p = project(coord, z);
        var a = cam.hdg * D2R, ca = Math.cos(a), sa = Math.sin(a);
        var dx = (p.x - b.c.x) * b.k, dy = (p.y - b.c.y) * b.k;
        return { x: w / 2 + dx * ca - dy * sa, y: h / 2 + dx * sa + dy * ca };
      }

      /* The destination: a balloon standing above a dot. The dot is the only
         part of a pin that is actually true, so it is what stays put and the
         balloon is what lands on it. */
      function balloon(r, tail) {
        var a = Math.asin(0.34);
        ctx.beginPath();
        ctx.arc(0, 0, r, Math.PI / 2 - a, Math.PI / 2 + a, true);
        ctx.quadraticCurveTo(-r * 0.22, r * 0.86, 0, r + tail);
        ctx.quadraticCurveTo(r * 0.22, r * 0.86,
                             r * Math.cos(Math.PI / 2 - a), r * Math.sin(Math.PI / 2 - a));
        ctx.closePath();
      }

      function drawMarker(now, z, b) {
        if (!marker) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var p = toScreen(marker.coord, z, b);
        var e = easeOut(clamp01((now - marker.born) / 560));
        var r = 15, lift = 20 + r;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = e;

        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = token('--map-pin', '#f5842a');
        ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();

        ctx.translate(0, -lift * e - 18 * (1 - e));
        ctx.shadowColor = 'rgba(0,0,0,0.30)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 3;
        ctx.fillStyle = token('--map-pin-ring', '#7cb8ec');
        balloon(r + 4, r * 0.6);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = token('--map-pin', '#f5842a');
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.restore();

        if (e < 1) return;
        ctx.font = '600 12.5px ' + token('--sans', 'system-ui');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = token('--map-halo', '#ffffff');
        ctx.lineWidth = 3.5;
        ctx.strokeText(marker.label, p.x, p.y + 12);
        ctx.fillStyle = token('--ink', '#16150f');
        ctx.fillText(marker.label, p.x, p.y + 12);
      }

      function draw(now) {
        if (!w) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = token('--map-land', '#eceae6');
        ctx.fillRect(0, 0, w, h);

        var lv = level();

        /* The grade is on the ground only. The pin is ours and is drawn after
           it, or dark mode would invert the one orange on the page. */
        ctx.filter = GRADE[dark.matches ? 'dark' : 'light'];

        /* The level the camera is on is only swapped once its tiles are there;
           until then the last good one carries the frame underneath. */
        if (ready !== null && ready !== lv.z) layer(ready, lv.zf);
        var covered = layer(lv.z, lv.zf);
        if (covered > 0.98 || ready === null) ready = lv.z;

        ctx.filter = 'none';

        drawMarker(now, lv.z, box(lv.z, lv.zf));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      function frameLoop(now) {
        loop = requestAnimationFrame(frameLoop);
        if (parked) return;
        draw(now);
      }

      resize();
      window.addEventListener('resize', function () { resize(); draw(performance.now()); });
      loop = requestAnimationFrame(frameLoop);

      return {
        lookup: function (q, done) {
          fetch(GEOCODER + encodeURIComponent(q), { headers: { Accept: 'application/json' } })
            .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
            .then(function (j) {
              var hit = j && j[0];
              if (!hit) { done(null, 'Nothing found for that.'); return; }
              done({
                coordinate: { latitude: parseFloat(hit.lat), longitude: parseFloat(hit.lon) },
                label: q,
                detail: hit.display_name || ''
              });
            })
            .catch(function () { done(null, 'The geocoder did not answer.'); });
        },
        camera: function (coord, hdg, alt) { cam.coord = coord; cam.hdg = hdg; cam.alt = alt; },
        pin: function (coord, label) {
          marker = { coord: coord, label: label, born: performance.now() };
        },
        park: function (off) { parked = off; },
        destroy: function () {
          if (loop) cancelAnimationFrame(loop);
          canvas.remove();
          credit.remove();
        }
      };
    }

    /* --- backend: Apple's own map ----------------------------------------- */

    function mapkitBackend() {
      var map = new mapkit.Map(frame, {
        /* Standard, not MutedStandard. Muted is the right choice when a map is
           a backdrop for your own data; it desaturates the land and drops the
           category pins, which are exactly the two things the reference is
           made of. */
        mapType: mapkit.Map.MapTypes.Standard,
        colorScheme: dark.matches ? mapkit.Map.ColorSchemes.Dark
                                  : mapkit.Map.ColorSchemes.Light,
        showsCompass: mapkit.FeatureVisibility.Hidden,
        showsScale: mapkit.FeatureVisibility.Hidden,
        showsZoomControl: false,
        showsMapTypeControl: false,
        showsUserLocationControl: false,
        isRotationEnabled: true,
        /* Apple's own category pins are the look. Leave them on. */
        showsPointsOfInterest: true,
        isScrollEnabled: false,
        isZoomEnabled: false
      });
      var geocoder = new mapkit.Geocoder({ language: 'en', getsUserLocation: false });
      var annotation = null;

      dark.addEventListener('change', function (e) {
        map.colorScheme = e.matches ? mapkit.Map.ColorSchemes.Dark
                                    : mapkit.Map.ColorSchemes.Light;
      });

      return {
        lookup: function (q, done) {
          geocoder.lookup(q, function (err, data) {
            var hit = !err && data && data.results && data.results[0];
            if (!hit) { done(null, 'Nothing found for that.'); return; }
            done({
              coordinate: { latitude: hit.coordinate.latitude,
                            longitude: hit.coordinate.longitude },
              label: hit.name || q,
              detail: hit.formattedAddress || ''
            });
          });
        },
        camera: function (coord, hdg, alt) {
          map.center = new mapkit.Coordinate(coord.latitude, coord.longitude);
          map.rotation = -hdg;         /* MapKit turns the map, not the camera */
          map.cameraDistance = alt;
        },
        pin: function (coord, label) {
          if (annotation) map.removeAnnotation(annotation);
          annotation = new mapkit.MarkerAnnotation(
            new mapkit.Coordinate(coord.latitude, coord.longitude),
            { color: token('--map-pin', '#f5842a'), glyphColor: '#ffffff',
              title: label || '', animates: true }
          );
          map.addAnnotation(annotation);
        },
        park: function () {},
        destroy: function () { map.destroy(); }
      };
    }

    function loadMapKit() {
      return new Promise(function (resolve, reject) {
        if (window.mapkit) { resolve(); return; }
        var s = document.createElement('script');
        s.src = MAPKIT_SRC;
        s.crossOrigin = 'anonymous';
        s.onload = resolve;
        s.onerror = function () { reject(new Error('load')); };
        document.head.appendChild(s);
      }).then(function () {
        if (!mapkit.maps || !mapkit.maps.length) {
          mapkit.init({
            authorizationCallback: function (done) { done(window.MAPKIT_TOKEN); },
            language: 'en'
          });
        }
      });
    }

    /* --- start -------------------------------------------------------------- */

    function begin(b, note, source) {
      backend = b;
      root.setAttribute('data-atlas-source', source);
      setBusy(false);
      say(note);
      backend.camera(here, 0, altitude);
      report(here, altitude);
    }

    setBusy(true);
    say('Loading the map…');

    if (window.MAPKIT_TOKEN) {
      loadMapKit()
        .then(function () { begin(mapkitBackend(), 'Apple Maps. Type an address.', 'apple'); })
        .catch(function () {
          begin(tileBackend(), 'MapKit would not load — OpenStreetMap instead.', 'osm');
        });
    } else {
      begin(tileBackend(), 'Type an address — anywhere in the world.', 'osm');
    }

    return function () {
      if (raf !== null) cancelAnimationFrame(raf);
      if (backend) backend.destroy();
      backend = null;
    };
  }

  window.Pieces = window.Pieces || {};
  window.Pieces.atlas = { mount: mount };

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-atlas]'), mount);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
