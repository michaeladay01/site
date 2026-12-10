// Michaela Day
// Silent autoplay, one sound control with a proper fade, frame-accurate timecode.

(() => {
  const video = document.getElementById('reel');
  const sound = document.getElementById('sound');
  const tc = document.getElementById('tc');
  if (!video) return;

  // While the placeholder field is up there is no reel to play, so the video
  // is left alone entirely and the timecode runs off a clock instead.
  const placeholder = !!document.querySelector('.reel[data-placeholder]');

  const FPS = 30;       // reel frame rate, for the timecode
  const FADE = 0.45;    // audio fade, seconds

  // ---- Entrance stagger -------------------------------------------------
  // Index set here rather than in markup so reordering the page can't desync it.
  document.querySelectorAll('[data-rise]').forEach((el) => {
    el.style.setProperty('--i', el.dataset.rise);
  });

  // ---- Sound ------------------------------------------------------------

  let ctx = null, gain = null, on = false;

  function graph() {
    if (ctx || !window.AudioContext) return ctx;
    ctx = new AudioContext();
    gain = ctx.createGain();
    gain.gain.value = 0;
    ctx.createMediaElementSource(video).connect(gain).connect(ctx.destination);
    return ctx;
  }

  function ramp(to, time = FADE) {
    if (!gain) {
      const from = video.volume, start = performance.now();
      const step = (now) => {
        const t = Math.min((now - start) / (time * 1000), 1);
        video.volume = Math.max(0, Math.min(1, from + (to - from) * t));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      return;
    }
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.0001), now);
    gain.gain.exponentialRampToValueAtTime(Math.max(to, 0.0001), now + time);
  }

  function setSound(next) {
    on = next;
    sound.setAttribute('aria-pressed', String(on));
    sound.querySelector('.sound-label').textContent = on ? 'Sound on' : 'Sound';
    if (on) {
      const c = graph();
      if (c && c.state === 'suspended') c.resume();
      video.muted = false;
      if (!gain) video.volume = 0;
      ramp(1);
      video.play().catch(() => {});
    } else {
      ramp(0);
      setTimeout(() => { if (!on) video.muted = true; }, FADE * 1000 + 40);
    }
  }

  sound.addEventListener('click', () => setSound(!on));

  // ---- Readouts ---------------------------------------------------------
  // Driven by rAF, not timeupdate: timeupdate fires about 4x a second, which
  // makes a frame counter visibly stutter.

  const pad = (n) => String(n).padStart(2, '0');
  const smpte = (s) => {
    const f = Math.floor((s % 1) * FPS);
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(Math.floor(s) % 60)}:${pad(f)}`;
  };

  const t0 = performance.now();

  function frame() {
    const t = placeholder ? (performance.now() - t0) / 1000 : (video.currentTime || 0);
    if (tc) tc.textContent = smpte(t);

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---- Keyboard ---------------------------------------------------------

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'm' || e.key === 'M') setSound(!on);
    else if (e.key === ' ') { e.preventDefault(); video.paused ? video.play() : video.pause(); }
  });

  // ---- Playback hygiene -------------------------------------------------

  if (placeholder) {
    video.removeAttribute('autoplay');
    video.preload = 'none';
    video.pause();
    return;
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting) video.play().catch(() => {});
      else if (!on) video.pause();
    }, { threshold: 0.2 }).observe(video);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) video.pause();
    else video.play().catch(() => {});
  });

  video.play().catch(() => {});
})();
