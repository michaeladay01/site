/* turn.js
 *
 * Four frames mounted on the sides of one body. A turn rotates the whole body
 * ninety degrees, so the face leaving and the face arriving are rigidly joined
 * and the outgoing side swings away exactly as far as the incoming side swings
 * in. The reference was a story card that turned the same way.
 *
 * Three things matter and are easy to undo by tidying:
 *
 *  - There is no perspective, on purpose. With one, a face foreshortens as it
 *    rotates and projects narrower than the frame, so the well shows through at
 *    the corners. Scaling the body to cover that is worse: the scale also
 *    multiplies each face's mount depth, so the visible face sits nearer the eye
 *    for the length of the turn and snaps back when the body resets. Scaling the
 *    faces instead separates their shared edge and tears a seam down the middle.
 *    Flat projection has none of those problems: both faces stay exactly frame
 *    sized, meet flush, and together always span the frame.
 *  - Mount depth is half the frame's width for a side turn and half its height
 *    for a vertical one, so the body is square to whichever edge it turns on.
 *    One constant for both leaves a gap on the narrower axis.
 *  - Only two faces exist. The arriving one is parked on whichever side the next
 *    rotation brings round, and they swap roles at the end of every turn. A real
 *    six-sided cube would pin the piece to six frames and fix which frame
 *    follows which.
 *
 * No dependencies. Same lifecycle as the other pieces: mount(root) returns its
 * teardown, and the loop parks itself whenever the piece is off screen.
 */
(function () {
  'use strict';

  var SRC = [
    'media/turn/01.jpg',
    'media/turn/02.webp',
    'media/turn/03.webp',
    'media/turn/04.webp'
  ];

  /* The hinge a turn swings on. `axis` y is a side edge, x a top or bottom one;
     `sign` picks which of the two sides that axis offers. */
  var MOVES = [
    { axis: 'y', sign:  1 },   /* in from the left  */
    { axis: 'x', sign:  1 },   /* in from the top   */
    { axis: 'y', sign: -1 },   /* in from the right */
    { axis: 'x', sign: -1 }    /* in from the bottom */
  ];

  var CYCLE_MS = 1800;   /* one lap of all four frames */
  var TRAVEL   = 1.0;    /* share of each slot the turn is in motion for */

  window.Pieces = window.Pieces || {};

  window.Pieces.turn = {
    mount: function (root) {
      var stage = root.querySelector('.turnstage');
      if (!stage) return null;

      var body = stage.querySelector('.turn-body');
      var faces = Array.prototype.slice.call(stage.querySelectorAll('.turn-face'))
        .map(function (el) { return { el: el, img: el.querySelector('img') }; });
      if (!body || faces.length < 2) return null;

      var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

      var idx = 0;
      var frontFace = 0;
      var busy = false;
      var timer = null;
      var running = false;
      var io = null;
      var endHandler = null;
      var fallback = null;

      /* Hinges are drawn from a bag, so all four are used once before any
         repeats and a lap never opens on the hinge the last one closed with. */
      var bag = [];
      var lastMove = null;

      function refill() {
        var pool = MOVES.slice();
        for (var i = pool.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
        }
        if (lastMove && pool[0] === lastMove) pool.push(pool.shift());
        bag = pool;
      }

      function drawMove() {
        if (!bag.length) refill();
        lastMove = bag.shift();
        return lastMove;
      }

      function slot() { return CYCLE_MS / SRC.length; }
      function dur() { return Math.max(260, Math.round(slot() * TRAVEL)); }

      function turn(target) {
        if (busy || target === idx) return;
        busy = true;

        var move = drawMove();
        var s = move.sign;
        var yAxis = move.axis === 'y';
        var half = (yAxis ? stage.clientWidth : stage.clientHeight) / 2;
        var spin = (yAxis ? 'rotateY(' : 'rotateX(') + (s * 90) + 'deg)';
        var mount = (yAxis ? 'rotateY(' : 'rotateX(') + (-s * 90) +
                    'deg) translateZ(' + half + 'px)';

        var front = faces[frontFace];
        var entering = faces[1 - frontFace];

        entering.img.src = SRC[target];
        front.el.style.transform = 'translateZ(' + half + 'px)';
        entering.el.style.transform = mount;
        entering.el.style.visibility = 'visible';

        /* Hold the body back by the same half depth, so the face being looked
           at still sits flush with the frame rather than nearer the eye. */
        body.style.transition = 'none';
        body.style.transform = 'translateZ(' + (-half) + 'px)';
        void body.offsetWidth;

        var d = dur();
        body.style.transition = 'transform ' + d + 'ms var(--ease-out)';
        body.style.transform = 'translateZ(' + (-half) + 'px) ' + spin;

        function settle() {
          clearTimeout(fallback);
          if (endHandler) { body.removeEventListener('transitionend', endHandler); endHandler = null; }

          body.style.transition = 'none';
          body.style.transform = 'translateZ(0px)';
          entering.el.style.transform = 'translateZ(0px)';
          front.el.style.visibility = 'hidden';
          front.el.style.transform = 'translateZ(0px)';

          frontFace = 1 - frontFace;
          idx = target;
          busy = false;
        }

        endHandler = function (e) {
          if (e.target !== body || e.propertyName !== 'transform') return;
          settle();
        };
        body.addEventListener('transitionend', endHandler);
        fallback = setTimeout(settle, d + 140);
      }

      function advance() { turn((idx + 1) % SRC.length); }

      /* Chained off each completed turn rather than a fixed interval, so a slow
         frame can never leave one turn waiting on the clock while the next is
         already due. */
      function tick() {
        timer = setTimeout(function () {
          if (!running) return;
          advance();
          tick();
        }, slot());
      }

      function start() {
        if (running || reduced.matches) return;
        running = true;
        tick();
      }

      function stop() {
        running = false;
        clearTimeout(timer);
        timer = null;
      }

      /* First frame flat on the front, the spare parked out of sight. */
      faces[0].img.src = SRC[0];
      faces[0].el.style.transform = 'translateZ(0px)';
      faces[1].el.style.visibility = 'hidden';
      body.style.transform = 'translateZ(0px)';

      SRC.forEach(function (s) { var i = new Image(); i.src = s; });

      if ('IntersectionObserver' in window) {
        io = new IntersectionObserver(function (entries) {
          if (entries[0].isIntersecting && !reduced.matches) start();
          else stop();
        }, { threshold: 0 });
        io.observe(stage);
      } else {
        start();
      }

      function onVisibility() {
        if (document.hidden) stop();
        else if (!reduced.matches) start();
      }
      function onMotionPref() {
        if (reduced.matches) stop();
        else start();
      }

      document.addEventListener('visibilitychange', onVisibility);
      if (reduced.addEventListener) reduced.addEventListener('change', onMotionPref);

      return function teardown() {
        stop();
        clearTimeout(fallback);
        if (endHandler) body.removeEventListener('transitionend', endHandler);
        if (io) io.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        if (reduced.removeEventListener) reduced.removeEventListener('change', onMotionPref);
      };
    }
  };
})();
