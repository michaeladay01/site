/* live.js
 *
 * The interactive frame, below the reel. Same contract as pieces.js - each
 * piece is a window.Pieces entry with a mount(root) - but no running order
 * and no timer: these two wait for a cursor, which is exactly why they are
 * not in something that plays itself.
 *
 * Mounted lazily. A piece here is below the fold and may never be looked at,
 * so it costs nothing until it is either picked or scrolled to.
 */
(function () {
  'use strict';

  var frame = document.querySelector('.live-frame');
  if (!frame) return;

  var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-live]'));
  var mounted = Object.create(null);
  var current = null;

  function pieceEl(name) {
    return frame.querySelector('[data-piece-name="' + name + '"]');
  }

  function show(name) {
    if (name === current) return;
    var el = pieceEl(name);
    if (!el) return;

    if (!(name in mounted)) {
      var piece = window.Pieces && window.Pieces[name];
      mounted[name] = piece ? (piece.mount(el) || null) : null;
    }

    Array.prototype.forEach.call(frame.querySelectorAll('.piece'), function (p) {
      var was = !p.hidden;
      p.hidden = p !== el;
      /* A piece that can make a noise needs to know it has been put away, and
         needs to know now rather than whenever an observer gets round to it. */
      if (was && p.hidden) p.dispatchEvent(new Event('piece:hidden'));
    });
    buttons.forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-live') === name ? 'true' : 'false');
    });

    current = name;

    /* A canvas built while hidden measured 0x0 and parked its loop. Same
       nudge the reel uses. */
    window.dispatchEvent(new Event('resize'));
  }

  buttons.forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-live')); });
  });

  var first = buttons.length ? buttons[0].getAttribute('data-live') : null;
  if (!first) return;

  /* Wait until it is on its way into view. Before that there is nothing to
     interact with and no reason to hold a canvas open. */
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      /* Somebody can pick a piece before this fires - the buttons work from
         the first paint - and the default must not then take it back off
         them. */
      if (!current) show(first);
    }, { rootMargin: '200px' });
    io.observe(frame);
  } else {
    show(first);
  }
})();
