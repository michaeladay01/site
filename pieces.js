/* pieces.js
 *
 * The reel. Each piece registers itself on window.Pieces with a mount(root)
 * that returns its own teardown; this file plays them in order, one after
 * another, and lets you pick one by hand if you want to stop and look.
 *
 * Pieces are mounted once and then kept. Switching only flips which one is
 * visible, because a remount is expensive - measured on this page, the globe
 * costs about 380ms to build its context, compile two shaders and upload four
 * textures, and that was being paid on every click. Keeping it alive makes
 * the second and later switches immediate.
 *
 * The cost of that is more than one live WebGL context, which is fine here:
 * browsers allow roughly sixteen and this page uses two. The requirement it
 * does impose is that every piece parks its own render loop when it is not on
 * screen, which they all do via IntersectionObserver.
 *
 * Adding another piece means writing its file and adding a button. Nothing
 * here needs to know what any of them do.
 */
(function () {
  'use strict';

  var frame = document.querySelector('.reel-frame');
  if (!frame) return;

  var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-piece]'));
  var pieces = Array.prototype.slice.call(frame.querySelectorAll('.piece'));
  var mounted = Object.create(null);   // name -> teardown
  var currentName = null;

  /* The running order, written out. It used to be read off the contact sheet,
     which is gone; markup order is not a substitute, because the pieces sit in
     the markup in the order they happened to be built and the reel is cut by
     project. Anything in the markup but missing here is skipped, and anything
     here with no piece is dropped, so this list is the edit. */
  var ORDER = [
    'star', 'globe-wide', 'protocol', 'temperature', 'thermostat',
    'rain-flows', 'rain-icon', 'rain-teaser',
    'specter-logo', 'specter-type',
    'runnit-carousel', 'runnit-reveal',
    'questrade-site',
    'bocci',
    'grid', 'sleeve'
  ];

  var present = pieces.map(function (el) { return el.getAttribute('data-piece-name'); });
  var SHOTS = ORDER.filter(function (n) { return present.indexOf(n) >= 0; });

  if (window.console) {
    present.filter(function (n) { return ORDER.indexOf(n) < 0; }).forEach(function (n) {
      console.warn('pieces.js: "' + n + '" is in the markup but not in the running order');
    });
  }

  /* How long each shot wants to hold: a clip for as long as it runs, read off
     the video itself, and a coded piece for one full cycle, measured against
     the file that drives it. */
  var DWELL = {
    'star':        2750,   /* --star-cycle */
    'globe-wide':  6000,
    'protocol':    6000,
    'temperature': 6060,   /* LOOP in temp.js */
    'thermostat':  5000,
    'grid':        6000,
    'sleeve':      7000
  };
  var FALLBACK = 5000;

  /* In and out points for the coded pieces. A clip is a file and can be
     retrimmed with ffmpeg; these are animations on a running clock, so the
     only way to pick a moment is to tell the piece where to join. First
     number is where the shot starts in the piece's own cycle, second is how
     long it holds from there. */
  var CUE = {
    'star':        [0, 2000],
    'globe-wide':  [1200, 1700],   /* the tap is a CSS delay, moved to match */
    'protocol':    [1500, 3000],
    'temperature': [0, 4900],      /* out as the dial settles on hot: the KEYS
                                      hold +1 from 4240 to 4720, so this is
                                      the hold plus a beat */
    'thermostat':  [1000, 4000],   /* in at +2, on the way up: the readout
                                      rounds, and +2 is only on screen between
                                      910 and 1090ms of the warm leg */
    /* The clip is 1.1s, under the two second floor the others are held to.
       It says its own length here so the floor does not pad it back out with
       the dead frames it was just trimmed of. */
    'runnit-reveal': [0, 1100]
  };

  /* Nothing holds outside this. Anything longer is cut short, which means a
     shot can land mid-motion - that is the point of a rough cut. */
  var MIN = 2000;
  var MAX = 5000;

  /* Shots change on one frame. Opacity goes nought to full in a single step -
     no ramp, no overlap - so the join is a cut and the reel flashes between
     shots the way a cut strip of film does. Easing belongs to the pieces
     themselves; a transition that eases is a dissolve by another name. */

  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  function isCalm() { return !!(calm && calm.matches); }

  function pieceEl(name) {
    return frame.querySelector('[data-piece-name="' + name + '"]');
  }

  function dwellFor(name) {
    var el = pieceEl(name);
    var video = el && el.querySelector('video');
    if (CUE[name]) return CUE[name][1];        /* a cued shot says its own */
    var want = (video && isFinite(video.duration) && video.duration > 0)
      ? Math.round(video.duration * 1000)
      : (DWELL[name] || FALLBACK);
    return Math.min(MAX, Math.max(MIN, want));
  }

  /* Send a piece to its in point. Separate from show() because restarting on
     the shot already up has to re-cue it - show() returns early when the name
     has not changed, which is right for the running order and wrong here. */
  function cue(name) {
    var el = pieceEl(name);
    if (!el) return;
    if (CUE[name]) {
      el.dispatchEvent(new CustomEvent('piece:cue', { detail: { at: CUE[name][0] } }));
    }
    var video = el.querySelector('video');
    if (video) { try { video.currentTime = 0; } catch (e) {} }
  }

  function show(name) {
    if (name === currentName) return;

    var next = pieceEl(name);
    if (!next) return;

    // First time only. After this the piece is just unhidden, and its own
    // observer restarts it.
    if (!(name in mounted)) {
      var piece = window.Pieces && window.Pieces[name];
      mounted[name] = piece ? (piece.mount(next) || null) : null;
    }

    /* A clip always joins the reel at its first frame, whatever it was doing
       when it was last on screen. */
    var video = next.querySelector('video');
    if (video) { try { video.currentTime = 0; } catch (e) {} }

    /* Everything but the new shot goes dark in the same frame it arrives. */
    Array.prototype.forEach.call(frame.querySelectorAll('.piece'), function (el) {
      el.hidden = el !== next;
    });

    buttons.forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-piece') === name ? 'true' : 'false');
    });

    currentName = name;

    /* A piece that was built while hidden has never been able to measure
       itself - a hidden canvas is 0x0 - so it is still at the default buffer
       size and its loop may be parked. Nudge it now that it has a size.
       Observers alone are not reliable enough to restart on here. */
    window.dispatchEvent(new Event('resize'));

    /* After the resize, because a piece that has just been handed a size may
       restart its loop and rebase its own clock on the way through. */
    cue(name);
  }

  /* --- the running order ------------------------------------------------ */

  var timer = null;
  var playing = false;
  var index = 0;

  function clear() {
    if (timer !== null) { window.clearTimeout(timer); timer = null; }
  }

  function queue() {
    clear();
    if (!playing || document.hidden) return;
    timer = window.setTimeout(advance, dwellFor(currentName));
  }

  function advance() {
    index = (index + 1) % SHOTS.length;
    show(SHOTS[index]);
    queue();
  }

  function play() {
    playing = true;
    setControl();
    show(SHOTS[index]);
    queue();
  }

  function pause() {
    playing = false;
    clear();
    setControl();
  }

  /* Back to the top. Worth having while the in and out points are being
     tuned: the lap is well over a minute and nobody should have to wait it
     out to see whether a trim landed. */
  function restart() {
    index = 0;
    playing = true;
    setControl();
    show(SHOTS[0]);
    cue(SHOTS[0]);      /* again, in case it was already the one on screen */
    queue();
  }

  /* Picking a shot by hand stops the reel there. It is a contact sheet at
     that point, not a reel, and it should stay where it was put. */
  buttons.forEach(function (b) {
    b.addEventListener('click', function () {
      var name = b.getAttribute('data-piece');
      var at = SHOTS.indexOf(name);
      if (at >= 0) index = at;
      pause();
      show(name);
    });
  });

  var control = document.querySelector('[data-reel-toggle]');

  function setControl() {
    if (!control) return;
    control.setAttribute('aria-pressed', playing ? 'true' : 'false');
    control.textContent = playing ? 'Pause' : 'Play reel';
  }

  if (control) {
    control.addEventListener('click', function () {
      if (playing) pause(); else play();
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) clear();
    else if (playing) queue();
  });

  var restartBtn = document.querySelector('[data-reel-restart]');
  if (restartBtn) restartBtn.addEventListener('click', restart);

  window.Reel = {
    play: play,
    pause: pause,
    next: advance,
    restart: restart,
    shots: SHOTS,
    get playing() { return playing; },
    get current() { return currentName; }
  };

  /* Reduced motion gets the first shot and a Play button, and nothing moves
     on its own. */
  if (isCalm()) { show(SHOTS[0]); setControl(); }
  else play();

  /* Build the pieces the reel has not reached yet, one at a time, while the
     browser is idle. By the time the reel gets there the work is done, so no
     shot opens on a stall. */
  function prebuild() {
    var next = SHOTS.filter(function (n) { return !(n in mounted); })[0];
    if (!next) return;

    var root = pieceEl(next);
    var piece = window.Pieces && window.Pieces[next];
    if (root && piece) {
      // Mount it while still hidden. Each piece parks itself immediately
      // because its observer sees it is not on screen.
      mounted[next] = piece.mount(root) || null;
    } else {
      mounted[next] = null;
    }
    schedule();
  }

  function schedule() {
    if ('requestIdleCallback' in window) requestIdleCallback(prebuild, { timeout: 4000 });
    else setTimeout(prebuild, 600);
  }

  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
})();
