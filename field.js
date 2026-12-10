// Placeholder: a slowly turning volume of points, standing in for the reel.
// Canvas 2D with its own perspective projection. No library, no WebGL.
// Delete this file and the data-placeholder attribute when the reel lands.

(() => {
  const section = document.querySelector('.reel[data-placeholder]');
  const canvas = document.getElementById('field');
  if (!section || !canvas) return;

  const ctx = canvas.getContext('2d', { alpha: false });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- The form ---------------------------------------------------------
  // A hollow lattice cube: only the shell, so you can see through it and the
  // silhouette stays legible. A solid block of points just reads as noise.

  const N = 13;             // points per edge
  const SPAN = 3.4;         // world units across
  const points = [];

  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      for (let k = 0; k < N; k++) {
        const onShell = i === 0 || i === N - 1 || j === 0 || j === N - 1 || k === 0 || k === N - 1;
        if (!onShell) continue;

        const u = (i / (N - 1) - 0.5) * SPAN;
        const v = (j / (N - 1) - 0.5) * SPAN;
        const t = (k / (N - 1) - 0.5) * SPAN;

        // Corners and edges sit on more than one face. Weight them up a touch
        // so the structure of the cube is doing the drawing, not the fill.
        const edges = [i, j, k].filter((n) => n === 0 || n === N - 1).length;

        points.push({
          x: u, y: v, z: t,
          w: edges >= 2 ? 1 : 0.55,
          // Per-point phase, so the swell travels through the form instead of
          // the whole thing pulsing as one object.
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
  }

  // --- Projection -------------------------------------------------------

  const FOCAL = 6.4;
  const CAM_Z = 7.6;

  let w = 0, h = 0, dpr = 1;

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(1, Math.round(r.width));
    h = Math.max(1, Math.round(r.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  new ResizeObserver(resize).observe(canvas);
  resize();

  // --- Pointer: a tilt, not a chase ------------------------------------
  // Target and actual are separate so the camera eases rather than snaps.

  let tiltX = 0, tiltY = 0, toX = 0, toY = 0;

  section.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    toY = ((e.clientX - r.left) / r.width - 0.5) * 0.5;
    toX = ((e.clientY - r.top) / r.height - 0.5) * -0.32;
  });

  section.addEventListener('pointerleave', () => { toX = 0; toY = 0; });

  // --- Draw -------------------------------------------------------------

  let t = 0, raf = null, last = performance.now();

  function draw(now) {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    if (!still) t += dt;

    // Ease toward the pointer. 4.5 is roughly a 220ms settle, which is slow
    // enough to feel like mass and fast enough to feel connected.
    tiltX += (toX - tiltX) * Math.min(dt * 4.5, 1);
    tiltY += (toY - tiltY) * Math.min(dt * 4.5, 1);

    ctx.fillStyle = '#0d0d0c';
    ctx.fillRect(0, 0, w, h);

    const ry = t * 0.19 + tiltY;              // the constant, slow turn
    const rx = 0.22 + Math.sin(t * 0.17) * 0.12 + tiltX; // a wobble, never a loop point
    const cosY = Math.cos(ry), sinY = Math.sin(ry);
    const cosX = Math.cos(rx), sinX = Math.sin(rx);

    const scale = Math.min(w / (16 / 9), h) / 5.0;
    const cx = w / 2, cy = h / 2;

    // Painter's algorithm: sort back to front so near points sit over far ones.
    const drawn = [];

    for (let i = 0; i < points.length; i++) {
      const p = points[i];

      // Breathe outward along the point's own direction, so the cube inflates
      // and settles rather than sliding as a block.
      const swell = 1 + Math.sin(t * 0.55 + p.phase) * 0.035;

      let x = p.x * swell, y = p.y * swell, z = p.z * swell;

      // Y then X. Order matters: the reverse gives you a gimbal-ish roll.
      let x1 = x * cosY + z * sinY;
      let z1 = -x * sinY + z * cosY;
      let y1 = y * cosX - z1 * sinX;
      let z2 = y * sinX + z1 * cosX;

      const d = CAM_Z + z2;
      if (d < 0.6) continue;

      const k = (FOCAL / d) * scale;
      const sx = cx + x1 * k;
      const sy = cy + y1 * k;

      if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) continue;

      // Depth does all the work: near is bigger and brighter, far nearly goes.
      // Squared falloff, because linear leaves the back face too present and
      // the form stops reading as something you are looking into.
      const depth = Math.max(0, Math.min((CAM_Z + SPAN / 2 - d) / SPAN, 1));
      const f = depth * depth;
      drawn.push({ sx, sy, r: 0.45 + f * 2.2, a: (0.1 + f * 0.9) * p.w, z: z2 });
    }

    drawn.sort((a, b) => b.z - a.z);

    for (let i = 0; i < drawn.length; i++) {
      const d = drawn[i];
      ctx.beginPath();
      ctx.arc(d.sx, d.sy, d.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(242, 241, 238, ${d.a.toFixed(3)})`;
      ctx.fill();
    }

    raf = requestAnimationFrame(draw);
  }

  function start() {
    if (raf === null) { last = performance.now(); raf = requestAnimationFrame(draw); }
  }
  function stop() {
    if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
  }

  if (still) {
    // One composed frame, held. No loop at all.
    requestAnimationFrame((now) => { draw(now); stop(); });
    return;
  }

  // Same hygiene as the reel: nothing renders that nobody is looking at.
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop()), { threshold: 0.1 }).observe(canvas);
  } else start();

  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
})();
