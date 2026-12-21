/* overlay.js
 *
 * Clicking a project opens it over the index rather than navigating to it.
 * The index stays mounted the whole time, so closing restores the scroll
 * position for nothing and the panel animates in over a live page.
 *
 * The URL still carries the project (?project=eight-sleep), so a link into a
 * case study works, Back closes the panel, and nothing about the pages
 * themselves had to change: each is still a complete, self-contained document
 * that works on its own if you open it directly.
 *
 * Three things here are not obvious and are the whole job:
 *
 * 1. SCRIPTS ARE RE-RUN, NOT RE-FETCHED. Every one of these pages drives
 *    itself from an IIFE that queries the DOM the moment it loads. Loading
 *    such a file once and keeping it would leave injected content dead, so a
 *    fresh <script> element is created on each open; the browser serves the
 *    file from cache and runs it again against the new DOM.
 *
 * 2. TWO SCRIPTS MUST NOT RUN HERE. back.js and resume.js exist solely for
 *    full-page navigation - traversing history on "all work", and handing a
 *    clip's position into the view-transition morph. In an overlay there is
 *    no navigation to intercept and no morph to feed, and back.js hijacking
 *    link clicks inside the panel would fight the overlay's own close.
 *
 * 3. TEARDOWNS ARE CAPTURED BY WRAPPING mount(). The pieces return a teardown
 *    and eight-sleep.html's own bootstrap throws it away, which is harmless
 *    in a document that is about to be discarded and a leak in one that is
 *    not - two of those pieces hold a WebGL context, and a browser gives you
 *    about sixteen. Rather than edit the page, mount is wrapped for the
 *    duration of the open so every teardown is recorded, then called on
 *    close. */
(function () {
  'use strict';

  var cards = [].slice.call(document.querySelectorAll('a.card[href$=".html"]'));
  if (!cards.length) return;

  /* Full-page navigation only; see note 2 above. */
  var SKIP = ['back.js', 'resume.js'];

  /* The order projects appear in on the index IS the running order, so
     "next" never has to be maintained in a second place. */
  var ORDER = cards.map(function (a) {
    var nm = a.querySelector('.nm');
    var im = a.querySelector('.shot img');
    return { slug: slugOf(a.getAttribute('href')),
             href: a.getAttribute('href'),
             name: nm ? (nm.firstChild.textContent || '').trim() : '',
             shot: im ? im.getAttribute('src') : '' };
  });

  var ov, panel, body, closeBtn, nextLink, nextCard;

  /* The HTML is wanted the instant the card is clicked, so it is asked for
     on the way to the click - hovering, or tabbing to it. By the time the
     pointer travels the last few hundred milliseconds to the card the
     document is usually already in hand, and the open starts with content
     rather than waiting for it. */
  var cache = Object.create(null);
  var sheets = Object.create(null);
  var pendingCss = Object.create(null);   /* href -> text, ready for inject() */
  /* A sheet that fails is NOT remembered. It used to be: one flaky response
     put an empty string in this cache for good, and every later open of that
     project rendered with no page CSS at all - which is what made the jet lag
     globe come up enormous with its text off the edge. The page sizes itself
     in container units, and with the stylesheet missing there is no container
     to measure, so cqw falls back to the viewport. Forgetting a failure means
     the next open simply asks again. */
  function fetchSheet(href) {
    if (!sheets[href]) {
      sheets[href] = fetch(href, { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.text() : ''; })
        .catch(function () { return ''; })
        .then(function (text) {
          if (!text) delete sheets[href];
          return text;
        });
    }
    return sheets[href];
  }
  function fetchDoc(href) {
    if (!cache[href]) {
      cache[href] = fetch(href, { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error(r.status + ' ' + href);
        return r.text();
      });
      cache[href].catch(function () { delete cache[href]; });   /* let it retry */
    }
    return cache[href];
  }
  cards.forEach(function (a) {
    ['pointerenter', 'focus', 'touchstart'].forEach(function (ev) {
      a.addEventListener(ev, function () { warm(a.getAttribute('href')); },
                         { passive: true, once: true });
    });
  });
  /* The document AND the stylesheets it needs, so that by click time there is
     nothing left to wait for. */
  /* No video prefetch here. Warming a clip with a capped Range request left
     a TRUNCATED copy in the cache, and the video element then tried to play
     that: 206 Partial Content, then ERR_CONTENT_LENGTH_MISMATCH, and the clip
     never loaded. The blink it was meant to help is already solved by
     painting the poster behind the video, which costs no network at all.
     Posters are still warmed below - they are small, and fetched whole. */

  function warm(href) {
    return fetchDoc(href).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      [].forEach.call(doc.querySelectorAll('link[rel="stylesheet"]'), function (n) {
        var h = n.getAttribute('href');
        if (h && !/^https?:/i.test(h)) fetchSheet(h);
      });
      /* Posters first - small, and they are what actually shows - then the
         head of the two clips under the cover. */
      [].slice.call(doc.querySelectorAll('video')).slice(0, 2).forEach(function (v) {
        var ps = v.getAttribute('poster');
        if (ps && !/^https?:/i.test(ps)) fetch(ps).catch(function () {});
      });
      return html;
    }).catch(function () {});
  }

  var open = null;          /* slug of the project on screen */
  var pushed = false;       /* did WE add the history entry that is on screen? */
  var teardowns = [];
  var adopted = [];         /* <style>/<link> borrowed from the project page */
  var watcher = null;       /* IntersectionObserver parking off-screen clips */
  var idleIndex = [];       /* index clips we paused while the overlay is up */
  var reelWasPlaying = false;
  var lastFocus = null;
  var fromCard = null;      /* the card's image and rect, captured at the click */

  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  function reduced() { return !!(REDUCED && REDUCED.matches); }

  function build() {
    ov = document.createElement('div');
    ov.className = 'ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.hidden = false;
    ov.innerHTML =
      '<div class="ov-dismiss"></div>' +
      '<div class="ov-panel" tabindex="-1">' +
        '<div class="ov-bar">' +
          '<button class="ov-close" type="button">← Close</button>' +
          '<a class="ov-next" href="#"></a>' +
        '</div>' +
        '<div class="ov-body"></div>' +
        /* The way on. It carries the next project's own thumbnail, which is
           also the image that project will morph from if it is opened here -
           so the picture you click is the picture that grows. */
        '<a class="ov-nextcard" href="#">' +
          '<span class="ov-nextcard-txt">' +
            '<span class="ov-nextcard-k">Next project</span>' +
            '<span class="ov-nextcard-n"></span>' +
          '</span>' +
          '<span class="ov-nextcard-shot"><img alt=""></span>' +
        '</a>' +
      '</div>';
    document.body.appendChild(ov);
    panel = ov.querySelector('.ov-panel');
    body = ov.querySelector('.ov-body');
    closeBtn = ov.querySelector('.ov-close');
    nextLink = ov.querySelector('.ov-next');
    nextLink.addEventListener('click', function (e) {
      e.preventDefault();
      var n = nextOf(open);
      if (n) go(n.slug, n.href, true);   /* replace: still one history layer */
    });
    nextCard = ov.querySelector('.ov-nextcard');
    nextCard.addEventListener('click', function (e) {
      e.preventDefault();
      var n = nextOf(open);
      if (n) go(n.slug, n.href, true);
    });
    /* The bar's fade is only wanted once the work is running under it. One
       class, set from the scroll position and read by CSS - no work done per
       frame beyond a comparison. */
    var scrolled = false, ticking = false;
    ov.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        var now = ov.scrollTop > 6;
        if (now !== scrolled) { scrolled = now; ov.classList.toggle('is-scrolled', now); }
      });
    }, { passive: true });

    closeBtn.addEventListener('click', requestClose);
    ov.querySelector('.ov-dismiss').addEventListener('click', requestClose);
  }

  /* The title pins directly under the bar, so it needs the bar's height as a
     number. Measured rather than assumed: it changes with the viewport. */
  function syncBarHeight() {
    /* The resize listener is live from first load, but the overlay is only
       built when a project is first opened - so until then there is no ov to
       measure, and resizing the window threw. */
    if (!ov) return;
    var b = ov.querySelector('.ov-bar');
    if (!b) return;
    var h = Math.round(b.getBoundingClientRect().height);
    if (h > 0) ov.style.setProperty('--ov-bar-h', h + 'px');
  }
  /* Measured once, immediately after the panel opens, this read 22px on
     Specter and 37px everywhere else - the bar had not finished laying out.
     A single early measurement decides where the title pins for the whole
     visit, so it is taken again on the next frame and once the open has
     settled, and the largest honest value wins. */
  function syncBarHeightSoon() {
    syncBarHeight();
    requestAnimationFrame(syncBarHeight);
    settled().then(syncBarHeight);
  }
  window.addEventListener('resize', syncBarHeight, { passive: true });

  function nextOf(slug) {
    var i = ORDER.findIndex(function (p) { return p.slug === slug; });
    if (i < 0) return null;
    return ORDER[(i + 1) % ORDER.length];
  }

  function slugOf(href) { return href.replace(/\.html.*$/, '').replace(/^.*\//, ''); }

  /* Run one script element from the fetched document, in order. A src is
     awaited so the next one cannot run before it; see note 1. */
  function runScript(node) {
    return new Promise(function (done) {
      var src = node.getAttribute('src');
      if (src && SKIP.some(function (s) { return src.indexOf(s) === 0; })) return done();
      var el = document.createElement('script');
      [].forEach.call(node.attributes, function (a) { el.setAttribute(a.name, a.value); });
      if (src) {
        el.addEventListener('load', function () { done(); });
        el.addEventListener('error', function () { done(); });   /* never stall the open */
        document.body.appendChild(el);
      } else {
        el.textContent = node.textContent;
        document.body.appendChild(el);
        done();
      }
      adopted.push(el);
    });
  }

  /* Record every teardown the page's own bootstrap discards; see note 3.
     WHEN this wraps is the whole trick, and getting it wrong is silent.
     Each of these pages registers its pieces with an outright assignment -
     window.Pieces['globe-wide'] = { mount: ... } - and note 1 means those
     files are RE-RUN on every open. So anything wrapped before they run is
     thrown away by the reassignment, and the bootstrap then mounts through
     untouched functions: no error, no teardowns, a leak per open.

     The src files register; the inline script at the end of the document is
     what mounts. So the wrap goes in between - after the last src has run,
     immediately before the first inline script. */
  function runAll(scripts) {
    var saved = [], wrapped = false;

    function wrapNow() {
      if (wrapped) return;
      wrapped = true;
      var P = window.Pieces;
      if (!P) return;
      Object.keys(P).forEach(function (k) {
        var piece = P[k];
        if (!piece || typeof piece.mount !== 'function') return;
        var real = piece.mount;
        saved.push([piece, real]);
        piece.mount = function () {
          var t = real.apply(this, arguments);
          if (typeof t === 'function') teardowns.push(t);
          return t;
        };
      });
    }
    function unwrap() { saved.forEach(function (p) { p[0].mount = p[1]; }); }

    return scripts.reduce(function (chain, s) {
      return chain.then(function () {
        if (!s.getAttribute('src')) wrapNow();
        return runScript(s);
      });
    }, Promise.resolve()).then(unwrap, function (e) { unwrap(); throw e; });
  }

  /* Tear the current project down before the next one goes in. show() used
     to blank body.innerHTML and leave it at that, so stepping from project
     to project kept every previous project's rAF loops and WebGL contexts
     running behind the one on screen - three projects in, the page was
     paying for three sets of render loops. */
  function clearContent() {
    if (watcher) { watcher.disconnect(); watcher = null; }
    teardowns.forEach(function (t) { try { t(); } catch (e) {} });
    teardowns = [];
    body.innerHTML = '';
  }

  /* Confine a sheet to the panel. Every selector gets .ov-body in front of
     it, and the document-wide ones (:root, html, body) BECOME .ov-body, so
     the project's tokens and body type still reach its own content.

     This is not tidiness. The index does not link style.css, so adopting a
     project's sheet as-is restyled the index itself: .statement grew by 45px
     and everything under it dropped 146px, behind the blur, and snapped back
     on close. Measured, that was a CLS of 0.134 - the jump. */
  function scopeTo(styleEl, prefix) {
    var sheet = styleEl.sheet;
    if (!sheet) return;
    function pre(sel) {
      return sel.split(',').map(function (one) {
        var t = one.trim();
        if (!t) return t;
        /* Replace only the element token and KEEP whatever qualifies it.
           Returning a bare prefix here dropped the qualifier, so a rule like
           `:root[data-theme="dark"] { --bg:#0f0f0f }` became an
           unconditional `.ov-body { --bg:#0f0f0f }` and every case study
           opened black whatever the theme. Rewritten this way it becomes
           `.ov-body[data-theme="dark"]`, which correctly matches nothing. */
        if (/^:root\b/i.test(t)) return t.replace(/^:root/i, prefix);
        if (/^html\b/i.test(t)) return t.replace(/^html/i, prefix);
        if (/^body\b/i.test(t)) return t.replace(/^body/i, prefix);
        return prefix + ' ' + t;
      }).join(',');
    }
    (function walk(parent) {
      var rules;
      try { rules = parent.cssRules; } catch (e) { return; }
      for (var i = 0; i < rules.length; i++) {
        var r = rules[i];
        if (r.style && r.selectorText != null) {
          try { r.selectorText = pre(r.selectorText); } catch (e) {}
        } else if (r.cssRules && r.conditionText !== undefined) {
          walk(r);                      /* @media, @supports - keyframes are not */
        }
      }
    })(sheet);
  }

  /* Put the markup in and hand back the scripts, which the caller runs once
     the panel has arrived - see show(). */
  function inject(html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');

        /* Inlined, not linked. A cloned <link> applies whenever it finishes
           loading - which was AFTER the morph had measured the hero and set
           off towards it, so the layout moved under the animation and it
           landed with a jolt. Text we already hold applies in this frame, so
           everything is measured against the layout it will keep. */
        /* Anything we could not get the text for is linked instead of being
           dropped. Dropping it rendered the project with no CSS and no
           warning; a link is a frame or two later than inlined text but it
           always arrives, so the page is never styleless. */
        /* The outgoing project's sheets go before the incoming one's arrive.
           Only close() used to drop them, and clearContent() - the
           project-to-project teardown - runs AFTER these are appended, so it
           cannot do it either. Stepping through "next project" therefore left
           every visited project's CSS in the head, all of it scoped to
           .ov-body and so all of it applying to whatever was on screen; at
           equal specificity the most recently adopted sheet won. Opening a
           project from the index was right because there was only ever one.
           Six projects in, the head held fourteen sheets and the media was
           being sized by a project the reader had left two clicks ago. */
        adopted.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
        adopted = [];

        var missing = [];
        var css = [].slice.call(doc.querySelectorAll('link[rel="stylesheet"], style'))
          .map(function (n) {
            if (n.tagName !== 'LINK') return n.textContent;
            var h = n.getAttribute('href');
            if (!h || /^https?:/i.test(h)) return '';      /* fonts etc. stay linked */
            if (!pendingCss[h]) { missing.push(h); return ''; }
            return pendingCss[h];
          })
          .filter(Boolean);
        css.forEach(function (text) {
          var st = document.createElement('style');
          document.head.appendChild(st);
          st.textContent = text;
          scopeTo(st, '.ov-body');
          adopted.push(st);
        });

        missing.forEach(function (h) {
          var l = document.createElement('link');
          l.rel = 'stylesheet';
          l.href = h;
          document.head.appendChild(l);
          adopted.push(l);
        });

        /* The web fonts a project links are left as links - they style
           nothing on their own and must not be scoped away. */
        [].forEach.call(doc.querySelectorAll('link[rel="stylesheet"]'), function (n) {
          var h = n.getAttribute('href');
          if (!h || !/^https?:/i.test(h)) return;
          if (document.querySelector('link[rel="stylesheet"][href="' + h + '"]')) return;
          var c = n.cloneNode(true);
          document.head.appendChild(c);
          adopted.push(c);
        });

        /* overlay.css has to stay the last stylesheet in the document. The
           project's styles were just appended, which puts them AFTER ours,
           and at equal specificity the later rule wins - so the overlay's
           own normalisation (the gutter, the hidden footers, the spacing
           scale) was being silently overruled by the page it was trying to
           normalise. Moving our link to the end restores the order without
           needing !important on any of it. */
        var own = document.querySelector('link[href^="overlay.css"]');
        if (own) document.head.appendChild(own);

        /* Everything in the body except its scripts, which are run after the
           markup is in place so they find the DOM they expect. */
        var scripts = [].slice.call(doc.body.querySelectorAll('script'));
        scripts.forEach(function (s) { s.parentNode.removeChild(s); });

        /* Ten autoplaying clips on one page is ten decoders starting at once,
           and they start in the same frames as the open transition: measured,
           that was the whole of the remaining stall (fetch, parse, inject and
           layout together come to about 7ms). inview.js exists to prevent
           exactly this, but it ships on the work pages only - maeve.html
           carries no scripts at all, so nothing was holding its clips back.
           Stripping autoplay before injection and running the policy here
           applies it to every project, with or without the script. */
        [].forEach.call(doc.body.querySelectorAll('video[autoplay]'), function (v) {
          v.removeAttribute('autoplay');
        });
        /* Every clip already carries a poster, but a poster only shows
           until the video has a frame of its own - and between the poster
           going and the first frame arriving the element paints nothing.
           That gap is the blink. Painting the same image as the element's
           BACKGROUND keeps something under the video at all times: the first
           decoded frame simply covers it, with no empty moment between.
           Done before injection, so it holds from the very first paint. */
        [].forEach.call(doc.body.querySelectorAll('video[poster]'), function (v) {
          var ps = v.getAttribute('poster');
          if (!ps) return;
          v.style.backgroundImage = 'url("' + ps.replace(/"/g, '\\"') + '")';
          v.style.backgroundSize = 'cover';
          v.style.backgroundPosition = 'center';
          v.style.backgroundRepeat = 'no-repeat';
        });

        clearContent();
        body.innerHTML = doc.body.innerHTML;
        watchVideos();
        return scripts;
  }

  /* Resolves when the panel has finished arriving, so the expensive part of
     an open - mounting the pieces - lands on a settled layout rather than on
     top of the animation. The timeout is the backstop for a transition that
     never fires an event. */
  function settled() {
    return new Promise(function (done) {
      var t = setTimeout(fire, 460);
      function fire() {
        clearTimeout(t);
        panel.removeEventListener('transitionend', onEnd);
        done();
      }
      function onEnd(e) {
        if (e.target === panel && e.propertyName === 'transform') fire();
      }
      panel.addEventListener('transitionend', onEnd);
    });
  }
  function nextFrame() {
    return new Promise(function (d) { requestAnimationFrame(function () { d(); }); });
  }

  /* Play what is on screen, park what is not - the same discipline the coded
     pieces use for their render loops. */
  function watchVideos() {
    if (watcher) watcher.disconnect();
    var vids = [].slice.call(body.querySelectorAll('video'));
    if (!vids.length) return;
    watcher = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var v = en.target;
        if (en.isIntersecting) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
        else v.pause();
      });
    }, { root: ov, rootMargin: '200px 0px' });
    vids.forEach(function (v) { watcher.observe(v); });
  }

  /* The index carries on running behind the overlay: its reel keeps cutting
     between shots and its clips keep decoding, all of it behind a blurred
     layer nobody can see. Parking it for the duration costs nothing to look
     at and gives the panel the frames instead. */
  function parkIndex(park) {
    if (park) {
      reelWasPlaying = !!(window.Reel && window.Reel.playing);
      if (reelWasPlaying) window.Reel.pause();
      idleIndex = [].slice.call(document.querySelectorAll('body > .wrap video'))
        .filter(function (v) { return !v.paused; });
      idleIndex.forEach(function (v) { v.pause(); });
    } else {
      idleIndex.forEach(function (v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); });
      idleIndex = [];
      if (reelWasPlaying && window.Reel) window.Reel.play();
      reelWasPlaying = false;
    }
  }

  /* Give the index its composited layer a frame before the blur lands on it,
     so the rasterise does not happen inside the transition. See the note on
     .ov-willblur in overlay.css. */
  /* On a phone the drawer scrolls the DOCUMENT rather than scrolling inside
     itself. Safari only folds its address bar away to a small pill when the
     page itself scrolls; a fixed layer with overflow:auto is not the page, so
     the bar stayed at full size for the whole of every project and its glass
     sat over the work as a grey band - which the index never showed, because
     the index scrolls normally. While a project is open the index is taken
     out of the page altogether and the overlay is an ordinary absolutely
     positioned block at the top of it, so the document is the drawer and
     scrolling it is scrolling the page. Its scroll position is put back on
     close. Phone only: on a desktop the index is still visible beside the
     panel and has to stay where it was. */
  var docScrollY = 0;
  function phoneDrawer() {
    return window.matchMedia('(max-width:860px)').matches;
  }

  var wrap = document.querySelector('body > .wrap');
  var promoteOff = null;
  function promote(on) {
    if (!wrap) return;
    if (promoteOff) { clearTimeout(promoteOff); promoteOff = null; }
    if (on) wrap.classList.add('ov-willblur');
    else promoteOff = setTimeout(function () { wrap.classList.remove('ov-willblur'); }, 340);
  }

  /* The order matters more than anything else here. The panel used to start
     animating and THEN go looking for its content, so it rose empty, the
     markup appeared somewhere mid-flight, and the scripts - ten pieces on
     Eight Sleep, the globe alone costing a few hundred milliseconds to mount
     - ran on top of the animation. Three stages instead:

       1. the document, usually already in hand from the hover prefetch
       2. markup and styles in, THEN the panel moves, so it carries its
          content up rather than catching up with it
       3. the pieces mount once the panel has landed

     Each one only starts when the one before it is done, and every stage
     checks `open` first, so a fast prev/next does not have two projects
     mounting into the same panel. */
  /* THE OPEN.

     A panel sliding up over a grid is a transition. A thumbnail growing into
     the hero of the page it belongs to is an explanation: it says, without a
     caption, that this is the same piece of work seen closer. That is worth
     the machinery below.

     It is a FLIP. The clone is placed at the hero's FINAL geometry and then
     given the inverse transform that puts it exactly over the card; animating
     that transform back to identity carries it to the hero. Nothing animates
     width, height, top or left, so none of it touches layout - it is two
     transforms on two composited layers.

     The counter-scale on the image is what keeps it honest. Card and hero are
     different shapes (792x528 against a 16:9 frame), so the wrapper's scale is
     non-uniform; left alone it would stretch the picture through the whole
     flight. The image carries the exact inverse, so both crops read as
     object-fit: cover from the first frame to the last. */
  var MORPH_MS = 440;

  function morph(target, done) {
    var src = fromCard;
    if (!src || !src.el.getBoundingClientRect) return done(false);

    var to = target.getBoundingClientRect();
    var from = src.rect;
    if (!to.width || !to.height || !from.width || !from.height) return done(false);

    var sx = from.width / to.width;
    var sy = from.height / to.height;
    var dx = from.left - to.left;
    var dy = from.top - to.top;

    var flip = document.createElement('div');
    flip.className = 'ov-flip';
    flip.style.cssText = 'left:' + to.left + 'px; top:' + to.top + 'px;' +
                         'width:' + to.width + 'px; height:' + to.height + 'px;';
    var pic = document.createElement('img');
    pic.src = src.el.currentSrc || src.el.src || '';
    pic.alt = '';
    flip.appendChild(pic);
    document.body.appendChild(flip);

    /* start: over the card */
    flip.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')';
    pic.style.transform  = 'scale(' + (1 / sx) + ',' + (1 / sy) + ')';

    target.style.opacity = '0';          /* the real hero waits underneath */
    if (src.card) src.card.style.visibility = 'hidden';

    flip.offsetHeight;                    /* a start state to run from */
    flip.classList.add('is-flying');
    flip.style.transform = 'translate(0,0) scale(1,1)';
    pic.style.transform = 'scale(1,1)';

    var fired = false;
    function land() {
      if (fired) return; fired = true;
      clearTimeout(timer);

      /* Exactly one copy of the artwork is on screen at any moment. The clone
         used to cross-fade over 160ms while the target was already back at
         opacity 1, so BOTH were painted at once - and the clone is fixed to
         the viewport while the target sits in a scrolling panel, so the two
         drift apart whenever the panel's scroll changes between the
         measurement and the landing. Measured, that gap was 0 one run, 30 the
         next and over a thousand on a cold load: the artwork appeared twice,
         offset, before snapping together. That was the jolt.

         So the swap happens inside a single frame - clone out, target in -
         with no interval where the two can disagree. If the flight lands
         true the swap is invisible; if it does not, it costs one frame
         instead of ten of visible ghosting. */
      if (flip.parentNode) flip.parentNode.removeChild(flip);
      target.style.opacity = '';
      if (src.card) src.card.style.visibility = '';
      done(true);
    }
    var timer = setTimeout(land, MORPH_MS + 120);
    flip.addEventListener('transitionend', function (e) {
      if (e.propertyName === 'transform') land();
    });
  }

  /* Everything that is not the hero arrives just behind it, in reading order,
     so the page assembles around the picture instead of appearing with it. */
  function settle(target) {
    var row = target && target.parentNode ? target.parentNode : null;
    if (!row) return;
    var sibs = [].slice.call(row.children);
    var i = sibs.indexOf(target);
    /* Only what sits BELOW the hero. Anything above it - the project title on
       the work pages - is already in its final place and in plain sight the
       moment the panel is opaque, so sliding it up 14px read as the whole
       page jolting once the morph had finished. Content underneath has not
       been looked at yet, so it can arrive. */
    /* Nothing here now. The blocks below the hero used to start at opacity 0
       and fade up 14px on a stagger of up to 200ms, so each one sat invisible
       and then appeared - which is exactly what reads as the content
       blinking. The morph already carries the motion of the open; the page it
       lands on does not need an entrance of its own. It is simply there, from
       the first frame, and nothing on it moves. */
  }

  /* The close duration lives in CSS; ask for it rather than keep a copy. */
  function slideOutMs() {
    var v = getComputedStyle(ov).getPropertyValue('--ov-slide-out').trim();
    var n = parseFloat(v);
    if (!n) return 500;
    return /ms$/.test(v) ? n : n * 1000;
  }

  function show(slug, href) {
    var built = !ov;
    if (built) build();
    /* A brand new element has no previous computed style, so the browser has
       nothing to transition FROM and the panel arrives already in place. One
       forced layout right after it is inserted gives the first open the same
       slide every later one gets. */
    if (built) ov.offsetHeight;
    lastFocus = document.activeElement;
    var first = !open;
    if (first) parkIndex(true);
    open = slug;
    promote(true);
    var n = nextOf(slug);
    nextLink.textContent = n ? (n.name || 'Next project') + '\u00a0\u2192' : '';
    nextLink.hidden = !n;
    nextCard.hidden = !n;
    if (n) {
      nextCard.setAttribute('href', n.href);
      nextCard.querySelector('.ov-nextcard-n').textContent = n.name || '';
      var ni = nextCard.querySelector('img');
      if (ni.getAttribute('src') !== n.shot) ni.setAttribute('src', n.shot || '');
      ni.setAttribute('alt', n.name || '');
      /* Warm the next project while this one is being read, so clicking it
         is the same instant open the index cards get from their hover. */
      if (n.href) fetchDoc(n.href);
    }

    return fetchDoc(href).then(function (html) {
      if (open !== slug) return;                 /* superseded while fetching */
      /* Every local sheet this page needs, in hand BEFORE anything is
         measured or moved - usually already cached from the hover. */
      var d0 = new DOMParser().parseFromString(html, 'text/html');
      var hrefs = [].slice.call(d0.querySelectorAll('link[rel="stylesheet"]'))
        .map(function (n) { return n.getAttribute('href'); })
        .filter(function (h) { return h && !/^https?:/i.test(h); });
      return Promise.all(hrefs.map(function (h) {
        return fetchSheet(h).then(function (t) { return [h, t]; });
      })).then(function (pairs) {
      if (open !== slug) return;
      pendingCss = Object.create(null);
      pairs.forEach(function (pr) { pendingCss[pr[0]] = pr[1]; });

      var scripts = inject(html);

      /* The morph only applies to an open that STARTED from a card: a deep
         link has no thumbnail to grow, and prev/next inside the panel has no
         card on screen either. Those keep the plain rise. */
      /* The cover first, explicitly. Every case study now opens on the same
         artwork its card shows, and that is what the card must expand into.
         Asking for '.frame, .shot' returned whichever came first in document
         order, which on the work pages is a video frame further down - so
         the card flew to the wrong element and the cover arrived separately
         under its own settle animation. That pair of movements was the jolt. */
      var target = body.querySelector('.shot.is-cover') ||
                   body.querySelector('.frame, .shot');
      /* No morph. The card used to be cloned and flown into the panel's hero;
         the drawer now simply slides in as its own thing, which is both
         calmer and one less way for the two to disagree mid-flight. */
      var morphing = false;

      /* This class goes on BEFORE anything reads layout. Setting it late was
         the jolt: `ov.scrollTop = 0` forces a reflow, which committed the
         panel's own `translateY(30px)` as a real computed value. ov--morph
         then arrived a beat later and the panel GLIDED that 30px over 400ms,
         underneath a clone that had already flown to a rectangle measured
         mid-slide. Two entrance animations on the same artwork: the hero
         landed, then the panel carried it the rest of the way.
         Classed first, the panel's transform computes as none from its very
         first style resolution, so there is no start state to animate from.
         The scroll reset follows, where its reflow is harmless. */
      ov.classList.toggle('ov--morph', morphing);

      ov.scrollTop = 0;
      ov.classList.remove('is-scrolled');

      /* One frame between promoting the index's layer and asking it to blur,
         so the rasterise does not happen inside the transition. */
      requestAnimationFrame(function () {
        /* Before anything measures: the index leaves the page, the overlay
           becomes part of it, and the page goes to the top - all in one
           frame, so the pin below reads the layout it will animate in. */
        if (phoneDrawer() && !document.body.classList.contains('ov-doc')) {
          docScrollY = window.pageYOffset || 0;
          document.body.classList.add('ov-doc');
          window.scrollTo(0, 0);
        }
        document.body.classList.add('ov-open');
        /* Pin the start position by hand before opening. Relying on the
           stylesheet alone, the drawer arrived already in place - measured at
           two positions for the whole open, 707 then 0, with no slide at all.
           Whatever the panel's transform happens to be when a project is
           clicked, it is put at the edge WITH THE TRANSITION OFF, that is
           committed, the transition is restored, and only then does is-open
           pull it in. Nothing is left to the order classes happen to land in. */
        var panelEl = ov.querySelector('.ov-panel');
        panelEl.style.transition = 'none';
        panelEl.style.transform = 'translateX(100%)';
        ov.offsetHeight;
        panelEl.style.transition = '';
        requestAnimationFrame(function () {
          panelEl.style.transform = '';
          ov.classList.add('is-open');
          syncBarHeightSoon();
        });

        if (morphing) {
          /* Measured after is-open, so the panel is at its final size and the
             hero's rectangle is the one it will keep. */
          morph(target, function (flew) { if (flew) settle(target); });
        }
        fromCard = null;
      });

      /* Already open means no panel transition to wait on - one frame is
         enough to let the new markup paint before the mounts begin. */
      return (first ? settled() : nextFrame()).then(function () {
        if (open !== slug) return;
        return runAll(scripts);
      }).then(function () {
        if (open === slug) panel.focus({ preventScroll: true });
      });
      });
    }).catch(function (e) {
      if (open !== slug) return;
      body.innerHTML = '<p style="padding:40px 26px">Could not open this project. ' +
                       '<a href="' + href + '">Open it as a page</a>.</p>';
      if (window.console) console.error('overlay:', e);
    });
  }

  function hide() {
    if (!open) return;
    open = null;
    /* is-closing pins the panel where it stands and fades it; without it,
       dropping is-open hands the panel back its 30px start state and it
       slides out as well as fading. */
    ov.classList.add('is-closing');
    ov.classList.remove('is-open');
    ov.classList.remove('ov--morph');
    document.body.classList.remove('ov-open');
    promote(false);

    /* The index comes back NOW, not when the panel has finished leaving.
       It used to wait for the teardown, which meant the whole half-second
       of the slide played against bare white and the homepage only snapped
       back at the end. The panel is pinned where it currently appears -
       fixed, at its own offset - so taking it out of the document changes
       nothing on screen; then the index is put back underneath it and the
       page returned to where it was. The panel slides off over the top of a
       homepage that is already there. */
    if (document.body.classList.contains('ov-doc')) {
      ov.style.top = ov.getBoundingClientRect().top + 'px';
      document.body.classList.remove('ov-doc');
      document.body.classList.add('ov-detach');
      document.body.offsetHeight;               /* commit before scrolling */
      window.scrollTo(0, docScrollY);
    }

    parkIndex(false);
    if (watcher) { watcher.disconnect(); watcher = null; }
    teardowns.forEach(function (t) { try { t(); } catch (e) {} });
    teardowns = [];
    adopted.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    adopted = [];

    /* Emptied once the panel is actually gone, and is-closing comes off with
       it - a frame earlier would re-arm the start state while the panel is
       still on screen. Read from the stylesheet rather than written twice:
       this used to be a hard 260ms against a 220ms close, and when the close
       grew to 500ms the panel was being torn down mid-slide. */
    window.setTimeout(function () {
      if (open) return;
      ov.classList.remove('is-closing');
      var pe = ov.querySelector('.ov-panel');
      if (pe) { pe.style.transform = ''; pe.style.transition = ''; }
      body.innerHTML = '';
      /* Whatever is left of the phone layout. The index is already back; this
         just puts the overlay's own position property down. */
      document.body.classList.remove('ov-detach');
      document.body.classList.remove('ov-doc');
      ov.style.top = '';
    }, slideOutMs() + 40);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  /* One place decides what is on screen, so a click, Escape and the Back
     button all take the same path. */
  /* Closing is not always a Back. Opening from the index pushes an entry, so
     Back is right there and keeps the button in step. But a link straight to
     ?project=x pushed nothing - its previous entry belongs to whatever the
     visitor was looking at before the site, and going back would leave.
     Then the close has to rewrite the URL in place instead. */
  function requestClose() {
    if (pushed) history.back();
    else go(null, null, true);
  }

  function go(slug, href, replace) {
    var url = slug ? '?project=' + encodeURIComponent(slug) : location.pathname;
    if (replace) history.replaceState({ project: slug }, '', url);
    else { history.pushState({ project: slug }, '', url); pushed = true; }
    if (!slug) pushed = false;
    if (slug) show(slug, href || slug + '.html'); else hide();
  }

  cards.forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      /* Measured now, while the card is still exactly where the eye last saw
         it. One frame later the overlay is in the way. */
      var im = a.querySelector('.shot img, .shot video');
      /* Cards below the fold load lazily now, so the one being clicked may
         not have decoded yet. Flying an undecoded image would send a blank
         rectangle across the screen; without a morph the panel simply rises,
         which is the same thing the keyboard and deep links already get. */
      var ready = !im ? false
        : (im.tagName === 'IMG' ? (im.complete && im.naturalWidth > 0)
                                : im.readyState >= 2);
      fromCard = (im && ready) ? { el: im, rect: im.getBoundingClientRect(), card: a } : null;
      go(slugOf(a.getAttribute('href')), a.getAttribute('href'));
    });
  });

  /* The work pages carry their own prev/next ("<- Specter   Eight Sleep ->").
     Left alone those are ordinary links and would navigate the whole window,
     dropping the index that is holding our scroll position. Routed through
     go() they become another open, so moving between projects stays inside
     the overlay. index.html is left alone: that one really is a way out. */
  document.addEventListener('click', function (e) {
    if (!open) return;
    var a = e.target.closest && e.target.closest('.ov-body a[href$=".html"]');
    if (!a) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    var href = a.getAttribute('href');
    if (/(^|\/)index\.html$/.test(href)) { e.preventDefault(); requestClose(); return; }
    /* replace, not push: the overlay is ONE history layer. Pushing here made
       Back step to the previously viewed project instead of closing, so
       Escape walked backwards through the projects you had looked at. */
    e.preventDefault();
    go(slugOf(href), href, true);
  });

  window.addEventListener('popstate', function (e) {
    var slug = (e.state && e.state.project) || param();
    if (slug) { if (slug !== open) show(slug, slug + '.html'); }
    else hide();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && open) { e.preventDefault(); requestClose(); }
  });

  function param() {
    return new URLSearchParams(location.search).get('project');
  }

  /* A link straight into a project opens the index with the panel already up,
     so Back from there goes to the index rather than off the site. */
  var initial = param();
  if (initial) {
    history.replaceState({ project: initial }, '', location.search);
    show(initial, initial + '.html');
  }
}());
