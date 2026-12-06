import { useEffect, useRef } from 'react';

// Pixel-art starfield drawn on a canvas behind the app. Every star bobs gently, and running the
// cursor through them pushes them aside with the same soft spring as the sidebar nav buttons.
// Stars may overlap; nothing collides.
//
//   variant="page"     covers the window; light or dark style follows Settings › Appearance
//   variant="sidebar"  fills the sidebar; always the dark style, kept clear of the logo area

const PUSH_RADIUS = 90; // how close the cursor must pass to move a star, in px
const PUSH_LIMIT = 16; // furthest a star can be pushed, in px (soft limit)
const IMPULSE = 8; // cursor movement (px) -> star speed (px/s)
const AWAY = 60; // extra nudge directly away from the cursor
const MAX_SPEED = 260;
const STIFFNESS = 45; // softer than the buttons, so stars drift back slowly
const FRICTION = 6;
const SIDEBAR_CLEAR_TOP = 150; // no sidebar stars over the logo and WORKSPACE label

// Colours sampled from the two background designs.
const STYLES = {
  light: {
    // Blues and greens to match the light theme's calm sky.
    colors: ['#4f9cc4', '#45a88c', '#6f8fd6', '#5bb6b0', '#7fb37a'],
    center: '#f1f7f5',
    glow: 0,
    pixel: 3, // one "pixel" of the pixel art, in CSS px
    // Stars per 100,000 px², by kind, and each kind's arm length / thick waist (in pixels).
    density: { large: 0.7, medium: 1.0, small: 3.8, dot: 0 },
    shapes: { large: [7, 1], medium: [3, 1], small: [2, 0] },
    alpha: [0.85, 1],
  },
  dark: {
    colors: ['#ff6fd0', '#67e8f9', '#c7b8ff', '#8b6cff', '#7d8cff'],
    center: '#efecfb',
    glow: 10,
    pixel: 2,
    density: { large: 0.5, medium: 0.9, small: 0, dot: 7.5 },
    shapes: { large: [9, 1], medium: [5, 1], small: [2, 0] },
    alpha: [0.55, 1],
  },
};

// Pixel masks: lists of [dx, dy, isCenter] cells around the middle cell.
function sparkle(arm, thickReach) {
  const cells = [];
  for (let d = -arm; d <= arm; d += 1) {
    cells.push([d, 0], [0, d]);
    // A thicker waist near the middle gives the four-point star shape.
    if (d !== 0 && Math.abs(d) <= thickReach) cells.push([d, -1], [d, 1], [-1, d], [1, d]);
  }
  cells.push([0, 0, true]);
  return cells;
}

function shapeCells(kind, style) {
  return kind === 'dot' ? [[0, 0]] : sparkle(...style.shapes[kind]);
}

function mulberry32(seed) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Draws each shape/colour once to an offscreen canvas, so a frame is just drawImage calls.
function buildSprite(kind, color, style, dpr) {
  const cells = shapeCells(kind, style);
  const PIXEL = style.pixel;
  const reach = Math.max(...cells.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))));
  const pad = style.glow;
  const size = (reach * 2 + 1) * PIXEL + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(size * dpr);
  canvas.height = Math.ceil(size * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const origin = pad + reach * PIXEL;
  const draw = (withCenter) => {
    for (const [x, y, isCenter] of cells) {
      ctx.fillStyle = isCenter && withCenter && kind !== 'dot' ? style.center : color;
      ctx.fillRect(origin + x * PIXEL, origin + y * PIXEL, PIXEL, PIXEL);
    }
  };
  if (style.glow && kind !== 'dot') {
    ctx.shadowColor = color;
    ctx.shadowBlur = style.glow;
    draw(false);
    ctx.shadowBlur = 0;
  }
  draw(true);
  return { canvas, size, half: size / 2 };
}

// Even-but-random placement: one candidate per grid cell, jittered (like the designs).
function layoutStars(width, height, style, seed, clearTop) {
  const random = mulberry32(seed);
  const stars = [];
  const area = width * (height - clearTop);
  for (const [kind, perArea] of Object.entries(style.density)) {
    const count = Math.round((area / 100000) * perArea);
    if (!count) continue;
    const cell = Math.sqrt(area / count);
    for (let gy = clearTop; gy < height; gy += cell) {
      for (let gx = 0; gx < width; gx += cell) {
        const color = Math.floor(random() * style.colors.length);
        const [minAlpha, maxAlpha] = style.alpha;
        stars.push({
          kind,
          color,
          baseX: Math.round(gx + random() * cell),
          baseY: Math.round(gy + random() * cell),
          alpha: minAlpha + random() * (maxAlpha - minAlpha),
          bob: 1 + random() * 2.2,
          speed: (Math.PI * 2) / (4.5 + random() * 4),
          phase: random() * Math.PI * 2,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
        });
      }
    }
  }
  return stars;
}

const soften = (value) => PUSH_LIMIT * Math.tanh(value / PUSH_LIMIT);
const clampSpeed = (value) => Math.max(-MAX_SPEED, Math.min(MAX_SPEED, value));

function currentTheme(variant) {
  if (variant === 'sidebar') return 'dark';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export default function StarField({ variant = 'page' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const clearTop = variant === 'sidebar' ? SIDEBAR_CLEAR_TOP : 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let style = STYLES.light;
    let sprites = {};
    let stars = [];
    let frame = 0;
    let last = 0;

    const setup = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      style = STYLES[currentTheme(variant)];
      sprites = {};
      for (const kind of Object.keys(style.density)) {
        sprites[kind] = style.colors.map((color) => buildSprite(kind, color, style, dpr));
      }
      stars = layoutStars(width, height, style, variant === 'sidebar' ? 7 : 42, clearTop);
    };

    const draw = (time) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const seconds = time / 1000;
      for (const star of stars) {
        const sprite = sprites[star.kind][star.color];
        const bobX = reducedMotion ? 0 : Math.cos(seconds * star.speed * 0.7 + star.phase) * star.bob * 0.5;
        const bobY = reducedMotion ? 0 : Math.sin(seconds * star.speed + star.phase) * star.bob;
        // Whole-pixel positions keep the pixel art crisp.
        const x = Math.round(star.baseX + soften(star.x) + bobX - sprite.half);
        const y = Math.round(star.baseY + soften(star.y) + bobY - sprite.half);
        ctx.globalAlpha = star.alpha;
        ctx.drawImage(sprite.canvas, x, y, sprite.size, sprite.size);
      }
      ctx.globalAlpha = 1;
    };

    const tick = (now) => {
      const dt = Math.min(0.032, (now - (last || now)) / 1000 || 1 / 60);
      last = now;
      for (const star of stars) {
        if (star.x === 0 && star.y === 0 && star.vx === 0 && star.vy === 0) continue;
        star.vx += (-STIFFNESS * star.x - FRICTION * star.vx) * dt;
        star.vy += (-STIFFNESS * star.y - FRICTION * star.vy) * dt;
        star.x += star.vx * dt;
        star.y += star.vy * dt;
        if (Math.hypot(star.x, star.y) < 0.02 && Math.hypot(star.vx, star.vy) < 0.3) {
          star.x = 0;
          star.y = 0;
          star.vx = 0;
          star.vy = 0;
        }
      }
      draw(now);
      frame = requestAnimationFrame(tick);
    };

    const onPointerMove = (event) => {
      if (event.pointerType !== 'mouse' || (!event.movementX && !event.movementY)) return;
      const rect = canvas.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;
      if (mx < -PUSH_RADIUS || my < -PUSH_RADIUS || mx > width + PUSH_RADIUS || my > height + PUSH_RADIUS) return;
      for (const star of stars) {
        const sx = star.baseX + soften(star.x);
        const sy = star.baseY + soften(star.y);
        const distance = Math.hypot(sx - mx, sy - my);
        if (distance >= PUSH_RADIUS) continue;
        const falloff = (1 - distance / PUSH_RADIUS) ** 2;
        const awayX = distance ? (sx - mx) / distance : 0;
        const awayY = distance ? (sy - my) / distance : 0;
        star.vx = clampSpeed(star.vx + (event.movementX * IMPULSE + awayX * AWAY) * falloff);
        star.vy = clampSpeed(star.vy + (event.movementY * IMPULSE + awayY * AWAY) * falloff);
      }
    };

    const restart = () => {
      setup();
      if (reducedMotion) draw(0);
    };

    setup();
    const resize = new ResizeObserver(restart);
    resize.observe(canvas);
    // Redraw in the other style when Settings › Appearance changes.
    const themeWatch = new MutationObserver(() => {
      if (STYLES[currentTheme(variant)] !== style) restart();
    });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    if (reducedMotion) {
      draw(0);
    } else {
      frame = requestAnimationFrame(tick);
      window.addEventListener('pointermove', onPointerMove, { passive: true });
    }

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      themeWatch.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [variant]);

  return <canvas ref={canvasRef} className={`starfield is-${variant}`} aria-hidden="true" />;
}
