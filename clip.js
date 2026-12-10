/* clip.js
 *
 * Pieces that are just a video: a trimmed cut of real client work playing in
 * the reel frame. One mount serves every clip, so adding another is a markup
 * entry and a button, nothing here.
 *
 * Same contract as the generated pieces - mount(root) returns a teardown -
 * and the same manners: silent, looping, paused whenever it is not the piece
 * on screen, so a hidden clip costs nothing.
 */
(function () {
  'use strict';

  function mount(root) {
    var video = root.querySelector('video');
    if (!video) return function () {};

    var stopped = false;

    function play() {
      if (stopped) return;
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
    }
    function pause() { video.pause(); }

    /* The switcher fires a resize once a piece is shown; a clip built while
       hidden has never been asked to play. */
    function onResize() {
      if (video.clientWidth && video.clientHeight) play();
    }

    var io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting && !document.hidden) play();
        else pause();
      }, { threshold: 0 });
      io.observe(video);
    }

    function onVisibility() {
      if (document.hidden) pause();
      else if (video.offsetParent !== null) play();
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);
    play();

    return function teardown() {
      stopped = true;
      pause();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
    };
  }

  /* Every .piece that holds a video gets this mount, under its own name. */
  window.Pieces = window.Pieces || {};
  Array.prototype.forEach.call(
    document.querySelectorAll('.piece[data-piece-name] video'),
    function (v) {
      var name = v.closest('.piece').getAttribute('data-piece-name');
      window.Pieces[name] = { mount: mount };
    }
  );
})();
