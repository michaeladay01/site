/* slider.js
 *
 * The App Store screens, travelling. A remake of SLIDER-1-02, which had the
 * right idea and gave it a tenth of the frame: the cards sat small near the
 * top of a 4:5 artboard with two thirds of it empty black underneath.
 *
 * What changed:
 *
 *   The screens are the subject. A card is 62% of the frame's width here
 *   against roughly 27% in the original, so three cards fill the frame edge
 *   to edge rather than floating in it, and the phone UI is legible instead
 *   of implied.
 *
 *   The focus falloff is a real lens, not a fixed blur on the neighbours. The
 *   original blurred everything that was not centred by the same amount, so a
 *   card snapped from soft to sharp as it crossed the middle. Blur, scale,
 *   brightness and lift are all continuous functions of distance from the
 *   centre line, so a card comes INTO focus as it travels and the transition
 *   is the motion rather than a state change.
 *
 *   It never stops and never repeats. The strip is drawn twice and wrapped by
 *   modulo, so the loop has no seam and no point where the eye can catch the
 *   cycle restarting.
 *
 * Everything is sized in cqw off the frame, like temp.js and globe.js, so the
 * piece drops into any container that declares one and keeps its proportions.
 * The container is the site's own 4:5 - the .stage ratio every portrait frame
 * on a case study already uses.
 */
(function () {
  'use strict';

  var SCREENS = [
    's01', 's02', 's03', 's04', 's05', 's06',
    's07', 's08', 's09', 's10', 's11', 's12'
  ];
  var DIR = 'v4-media/eightsleep/screens/';

  /* Geometry, as fractions of the frame width. */
  /* A 393x852 screen at 0.55 of a 4:5 frame's width stands 1.19 frame widths
     tall against the frame's own 1.25, so the whole screen is in shot with a
     margin top and bottom. Anything wider and the cards are cropped at both
     ends - which is bigger, but you stop being able to read a screen, which
     was the thing wrong with the original. */
  var CARD_W  = 0.55;
  var PITCH   = 0.65;   /* centre to centre, so the gap is 0.10 */
  var SPEED   = 0.055;  /* frame widths per second: one card every ~13s */

  /* The lens. d is distance from the centre line in frame widths. */
  function lens(d) {
    var t = Math.min(Math.abs(d) / (PITCH * 1.25), 1);
    var e = t * t;                          /* falls off slowly near centre */
    return {
      blur:  e * 7.5,                       /* px at a 1000px-wide frame */
      scale: 1 - e * 0.16,
      dim:   1 - e * 0.45,
      lift:  e * 0.035                      /* the soft ones sit lower */
    };
  }

  function mount(root) {
    root.classList.add('sl-piece');

    var strip = document.createElement('div');
    strip.className = 'sl-strip';
    root.appendChild(strip);

    /* Drawn twice: the second pass is what the first wraps into. */
    var cards = [];
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < SCREENS.length; i++) {
        var el = document.createElement('div');
        el.className = 'sl-card';
        var img = document.createElement('img');
        img.src = DIR + SCREENS[i] + '.jpg';
        img.alt = '';
        img.decoding = 'async';
        img.loading = pass === 0 ? 'eager' : 'lazy';
        el.appendChild(img);
        strip.appendChild(el);
        cards.push({ el: el, slot: pass * SCREENS.length + i });
      }
    }

    var SPAN = SCREENS.length * PITCH;       /* one full pass, in frame widths */
    var offset = 0;
    var last = 0;
    var raf = 0;
    var stopped = false;
    var running = true;

    function layout(now) {
      if (stopped) return;
      var dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      if (running) offset += dt * SPEED;
      if (offset > SPAN) offset -= SPAN;

      var w = root.clientWidth || 1;

      for (var i = 0; i < cards.length; i++) {
        var c = cards[i];
        /* Position of this card's centre, in frame widths from the frame's
           own centre. Wrapped so a card leaving the left edge reappears on
           the right without the strip ever being reset. */
        var x = c.slot * PITCH - offset;
        x = ((x % SPAN) + SPAN) % SPAN;
        if (x > SPAN / 2) x -= SPAN;

        var L = lens(x);
        var el = c.el;
        /* Off-frame cards are not drawn at all: at 24 cards that is most of
           them, and a blurred offscreen layer still costs a composite. */
        if (Math.abs(x) > 1.1) { el.style.visibility = 'hidden'; continue; }
        el.style.visibility = 'visible';
        el.style.transform =
          'translate(-50%,-50%) translate(' + (x * w) + 'px,' + (L.lift * w) + 'px) ' +
          'scale(' + L.scale + ')';
        el.style.filter = L.blur > 0.05 ? 'blur(' + (L.blur * w / 1000) + 'px)' : 'none';
        el.style.opacity = L.dim;
        el.style.zIndex = String(100 - Math.round(Math.abs(x) * 100));
      }

      raf = requestAnimationFrame(layout);
    }

    raf = requestAnimationFrame(layout);

    /* Offscreen or in a hidden tab it should not be animating at all. */
    var io = null;
    if (window.IntersectionObserver) {
      io = new IntersectionObserver(function (es) {
        running = es[0].isIntersecting;
      }, { rootMargin: '150px 0px' });
      io.observe(root);
    }
    function onVisibility() {
      if (document.hidden) { running = false; }
      else { running = true; last = 0; }
    }
    document.addEventListener('visibilitychange', onVisibility);

    /* Reduced motion gets the strip, held still, centred on a card. */
    var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    function onMotion() { if (mq.matches) running = false; }
    onMotion();
    if (mq.addEventListener) mq.addEventListener('change', onMotion);

    return function teardown() {
      stopped = true;
      cancelAnimationFrame(raf);
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      if (mq.removeEventListener) mq.removeEventListener('change', onMotion);
    };
  }

  window.Pieces = window.Pieces || {};
  window.Pieces.slider = { mount: mount };
}());
