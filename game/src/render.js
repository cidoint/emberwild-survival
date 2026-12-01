// Drawing only: the world's state and the current screen in, pixels out. The 1280x720 logical
// view is scaled to fit the window; the camera pans across the world, the sky beyond it drifts in
// parallax, and a darkness overlay with light cut-outs sells the day/night cycle. Everything is
// drawn from primitives — no images, no fonts loaded from files.

import {
  CAM_OVER, FONT, GLOOMLING, ITEMS, LIGHT, PALETTE, PLAYER, RECIPES, RESOURCES,
  SLOTS, STRUCTURES, VIEW, WEAPONS, WORLD,
} from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

/** Sky keyframes across the cycle (top and bottom of the gradient). */
const SKY_KEYS = [
  { t: 0.0, top: [109, 184, 232], bot: [207, 234, 255] },
  { t: 0.42, top: [91, 58, 110], bot: [255, 154, 90] },
  { t: 0.5, top: [10, 15, 42], bot: [26, 36, 64] },
  { t: 0.92, top: [74, 106, 154], bot: [255, 207, 138] },
  { t: 1.0, top: [109, 184, 232], bot: [207, 234, 255] },
];

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (rgb, alpha = 1) => `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${alpha})`;

function skyColors(clock) {
  for (let i = 0; i < SKY_KEYS.length - 1; i += 1) {
    const a = SKY_KEYS[i];
    const b = SKY_KEYS[i + 1];
    if (clock >= a.t && clock <= b.t) {
      const t = (clock - a.t) / (b.t - a.t);
      return { top: mix(a.top, b.top, t), bot: mix(a.bot, b.bot, t) };
    }
  }
  return { top: SKY_KEYS[0].top, bot: SKY_KEYS[0].bot };
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  // The darkness veil and its light holes are painted on their own offscreen canvas so that
  // `destination-out` erases only the veil's alpha, never the world already painted underneath.
  const lightLayer = document.createElement('canvas');
  const lightCtx = lightLayer.getContext('2d');
  const view = { scale: 1, x: 0, y: 0, dpr: 1 };
  const cam = { x: 0, y: 0 };

  // Decorative sky and ground detail, generated once (visual only, not part of the rules).
  const stars = [];
  for (let i = 0; i < 90; i += 1) {
    stars.push({ x: Math.random() * VIEW.width, y: Math.random() * VIEW.height * 0.7, r: Math.random() * 1.4 + 0.4, p: Math.random() * 6 });
  }
  const clouds = [];
  for (let i = 0; i < 9; i += 1) {
    clouds.push({ x: Math.random() * VIEW.width, y: 40 + Math.random() * 240, s: 40 + Math.random() * 90, v: 4 + Math.random() * 10 });
  }
  const patches = [];
  for (let i = 0; i < 420; i += 1) {
    patches.push({ x: Math.random() * WORLD.width, y: Math.random() * WORLD.height, r: 6 + Math.random() * 22, dark: Math.random() < 0.5 });
  }

  function resize() {
    view.dpr = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * view.dpr);
    const height = Math.round(window.innerHeight * view.dpr);
    canvas.width = width;
    canvas.height = height;
    lightLayer.width = width;
    lightLayer.height = height;
    view.scale = Math.min(width / VIEW.width, height / VIEW.height);
    view.x = (width - VIEW.width * view.scale) / 2;
    view.y = (height - VIEW.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align = 'left', baseline = 'alphabetic') {
    if (!fonts.has(size)) fonts.set(size, `${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = baseline;
    context.fillText(value, x, y);
  }

  function roundRect(x, y, w, h, r) {
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  // ---- camera ----
  function updateCamera(state) {
    cam.x = state.player.x - VIEW.width / 2;
    cam.y = state.player.y - VIEW.height / 2;
    cam.x = Math.max(-CAM_OVER, Math.min(WORLD.width - VIEW.width + CAM_OVER, cam.x));
    cam.y = Math.max(-CAM_OVER, Math.min(WORLD.height - VIEW.height + CAM_OVER, cam.y));
  }

  /** Client (CSS) pixels to logical view coordinates. */
  function viewFromScreen(cx, cy) {
    return { x: (cx * view.dpr - view.x) / view.scale, y: (cy * view.dpr - view.y) / view.scale };
  }

  /** Client pixels to world coordinates. */
  function worldFromScreen(cx, cy) {
    const v = viewFromScreen(cx, cy);
    return { x: v.x + cam.x, y: v.y + cam.y };
  }

  // ---- sky (screen space, drifting clouds and stars, sun and moon) ----
  function drawSky(state, time) {
    const colors = skyColors(state.clock);
    const gradient = context.createLinearGradient(0, 0, 0, VIEW.height);
    gradient.addColorStop(0, css(colors.top));
    gradient.addColorStop(1, css(colors.bot));
    context.fillStyle = gradient;
    context.fillRect(0, 0, VIEW.width, VIEW.height);

    // Stars: only when it is dark.
    if (state.darkness > 0.02) {
      context.fillStyle = '#ffffff';
      for (const star of stars) {
        const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(time * 2 + star.p));
        context.globalAlpha = state.darkness * twinkle;
        context.fillRect(star.x, star.y, star.r, star.r);
      }
      context.globalAlpha = 1;
    }

    // Clouds drift with time and slide a little with the camera (the parallax).
    if (state.light > 0.05) {
      context.fillStyle = css([255, 255, 255], 0.5 * state.light);
      for (const cloud of clouds) {
        const x = ((cloud.x + time * cloud.v + cam.x * 0.08) % (VIEW.width + 400)) - 200;
        ellipse(x, cloud.y, cloud.s, cloud.s * 0.32);
        ellipse(x - cloud.s * 0.4, cloud.y + 6, cloud.s * 0.6, cloud.s * 0.2);
      }
    }

    // The sun by day, the moon by night.
    if (state.clock < 0.42) {
      const t = state.clock / 0.42;
      const x = 160 + t * (VIEW.width - 320);
      const y = 140 - Math.sin(t * Math.PI) * 70;
      glow(x, y, 46, css([255, 240, 180], 0.9));
      context.fillStyle = '#fff3c4';
      ellipse(x, y, 24, 24);
    } else if (state.clock >= 0.5 && state.clock < 0.92) {
      const t = (state.clock - 0.5) / 0.42;
      const x = 160 + t * (VIEW.width - 320);
      const y = 130 - Math.sin(t * Math.PI) * 60;
      glow(x, y, 40, css([200, 210, 255], 0.6));
      context.fillStyle = '#e6ebff';
      ellipse(x, y, 20, 20);
      context.fillStyle = css([160, 170, 210], 1);
      ellipse(x - 6, y - 4, 5, 5);
      ellipse(x + 7, y + 6, 3, 3);
    }
  }

  function glow(x, y, radius, color) {
    const g = context.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = g;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }

  function ellipse(x, y, rx, ry) {
    context.beginPath();
    context.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    context.fill();
  }

  // ---- the ground (world space) ----
  function drawGround(state) {
    const grass = mix([79, 125, 58], [40, 58, 62], state.darkness * 0.6);
    context.fillStyle = css(grass);
    context.fillRect(-cam.x, -cam.y, WORLD.width, WORLD.height);

    // Scattered lighter and darker patches for texture.
    for (const patch of patches) {
      const x = patch.x - cam.x;
      const y = patch.y - cam.y;
      if (x < -30 || y < -30 || x > VIEW.width + 30 || y > VIEW.height + 30) continue;
      context.fillStyle = css(patch.dark ? mix([79, 125, 58], [30, 40, 30], 0.35) : mix([79, 125, 58], [140, 180, 90], 0.3), 0.5);
      ellipse(x, y, patch.r, patch.r * 0.7);
    }

    // A soil border so the world's edge reads against the sky.
    context.strokeStyle = css(mix([91, 67, 39], [40, 34, 28], state.darkness), 1);
    context.lineWidth = 8;
    context.strokeRect(-cam.x, -cam.y, WORLD.width, WORLD.height);
  }

  // ---- nodes, structures, enemies, player, particles ----
  function drawNodes(state, time) {
    for (const node of state.nodes) {
      const x = node.x - cam.x;
      const y = node.y - cam.y;
      if (x < -60 || y < -60 || x > VIEW.width + 60 || y > VIEW.height + 60) continue;
      const def = RESOURCES[node.kind];
      context.fillStyle = 'rgba(0,0,0,0.22)';
      ellipse(x, y + 6, def.radius, def.radius * 0.5);
      if (node.kind === 'tree') drawTree(x, y, node, time);
      else if (node.kind === 'rock') drawRock(x, y, node);
      else if (node.kind === 'berry') drawBush(x, y, node);
      else drawFiber(x, y, node);
    }
  }

  function drawTree(x, y, node, time) {
    if (node.amount <= 0) {
      context.fillStyle = PALETTE.wood;
      ellipse(x, y, 9, 6);
      return;
    }
    context.fillStyle = '#6e4a24';
    context.fillRect(x - 5, y - 4, 10, 22);
    const fullness = node.amount / node.max;
    context.fillStyle = '#3f6b34';
    ellipse(x, y - 22, 22 * fullness, 20 * fullness);
    context.fillStyle = '#4c7f3e';
    ellipse(x - 9 * fullness, y - 16 * fullness, 14 * fullness, 13 * fullness);
    ellipse(x + 9 * fullness, y - 18 * fullness, 14 * fullness, 13 * fullness);
    const sway = Math.sin(time * 1.4 + x) * 1.5;
    context.fillStyle = '#5c9648';
    ellipse(x + sway, y - 30 * fullness, 12 * fullness, 12 * fullness);
  }

  function drawRock(x, y, node) {
    const s = node.amount <= 0 ? 0.5 : 1;
    context.fillStyle = '#8b95a0';
    context.beginPath();
    context.moveTo(x - 16 * s, y + 8);
    context.lineTo(x - 10 * s, y - 12 * s);
    context.lineTo(x + 6 * s, y - 16 * s);
    context.lineTo(x + 16 * s, y - 4 * s);
    context.lineTo(x + 12 * s, y + 9);
    context.closePath();
    context.fill();
    context.fillStyle = '#b4bcc6';
    context.beginPath();
    context.moveTo(x - 6 * s, y - 8 * s);
    context.lineTo(x + 4 * s, y - 12 * s);
    context.lineTo(x + 8 * s, y - 4 * s);
    context.closePath();
    context.fill();
  }

  function drawBush(x, y, node) {
    context.fillStyle = '#3f6b34';
    ellipse(x, y, 15, 12);
    context.fillStyle = '#e0526d';
    for (let i = 0; i < node.amount; i += 1) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      ellipse(x + Math.cos(a) * 6, y + Math.sin(a) * 5, 3.2, 3.2);
    }
  }

  function drawFiber(x, y, node) {
    if (node.amount <= 0) {
      context.fillStyle = '#5c9648';
      ellipse(x, y, 6, 4);
      return;
    }
    context.strokeStyle = '#7fb069';
    context.lineWidth = 2;
    for (let i = 0; i < node.amount + 2; i += 1) {
      const a = -1.2 + (i / (node.amount + 1)) * 2.4;
      context.beginPath();
      context.moveTo(x, y + 4);
      context.quadraticCurveTo(x + Math.sin(a) * 8, y - 6, x + Math.sin(a) * 14, y - 16);
      context.stroke();
    }
  }

  function drawStructures(state, time) {
    for (const s of state.structures) {
      const x = s.x - cam.x;
      const y = s.y - cam.y;
      if (x < -80 || y < -80 || x > VIEW.width + 80 || y > VIEW.height + 80) continue;
      context.fillStyle = 'rgba(0,0,0,0.22)';
      ellipse(x, y + 6, 20, 9);
      if (s.kind === 'campfire') drawCampfire(x, y, time);
      else drawWall(x, y);
    }
  }

  function drawCampfire(x, y, time) {
    // Stone ring.
    context.fillStyle = '#7d8590';
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2;
      ellipse(x + Math.cos(a) * 16, y + Math.sin(a) * 13, 6, 5);
    }
    // Logs.
    context.fillStyle = '#6e4a24';
    context.fillRect(x - 13, y - 4, 26, 7);
    context.fillRect(x - 4, y - 11, 8, 22);
    // Flame.
    const flicker = Math.sin(time * 14 + x) * 0.3 + Math.sin(time * 23 + y) * 0.2;
    context.fillStyle = PALETTE.fire;
    context.beginPath();
    context.moveTo(x - 7, y - 6);
    context.quadraticCurveTo(x, y - 26 - flicker * 8, x + 7, y - 6);
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.fireCore;
    context.beginPath();
    context.moveTo(x - 3, y - 6);
    context.quadraticCurveTo(x, y - 16 - flicker * 4, x + 3, y - 6);
    context.closePath();
    context.fill();
  }

  function drawWall(x, y) {
    context.fillStyle = PALETTE.wall;
    roundRect(x - 20, y - 14, 40, 28, 3);
    context.fill();
    context.fillStyle = PALETTE.wallDark;
    for (let i = 0; i < 4; i += 1) context.fillRect(x - 16 + i * 9, y - 10, 3, 20);
  }

  function drawEnemies(state) {
    for (const enemy of state.enemies) {
      const x = enemy.x - cam.x;
      const y = enemy.y - cam.y;
      const bob = Math.sin(enemy.wobble) * 1.5;
      context.fillStyle = 'rgba(0,0,0,0.3)';
      ellipse(x, y + 8, 13, 6);
      // Wispy trail.
      context.fillStyle = css([36, 27, 51], 0.35);
      ellipse(x, y + bob - 6, 9, 12);
      // Body.
      context.fillStyle = PALETTE.gloom;
      context.beginPath();
      context.arc(x, y + bob, GLOOMLING.radius, 0, Math.PI * 2);
      context.fill();
      // Glowing eyes.
      context.fillStyle = PALETTE.gloomEyes;
      ellipse(x - 4, y + bob - 2, 2.6, 3.4);
      ellipse(x + 4, y + bob - 2, 2.6, 3.4);
      if (enemy.hitFlash > 0) {
        context.fillStyle = css([255, 255, 255], enemy.hitFlash * 5);
        context.beginPath();
        context.arc(x, y + bob, GLOOMLING.radius, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  function drawPlayer(state) {
    const p = state.player;
    const x = p.x - cam.x;
    const y = p.y - cam.y;
    // Blink while invulnerable after a hit.
    if (p.invulnerable > 0 && Math.floor(p.invulnerable * 12) % 2 === 1) return;

    context.fillStyle = 'rgba(0,0,0,0.3)';
    ellipse(x, y + 8, 14, 6);

    const fx = Math.cos(p.facing);
    const fy = Math.sin(p.facing);

    // The cloak (body).
    context.fillStyle = PALETTE.playerCloak;
    context.beginPath();
    context.arc(x, y, PLAYER.radius, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = css([120, 160, 130], 0.5);
    context.beginPath();
    context.arc(x, y, PLAYER.radius, Math.PI * 0.75, Math.PI * 1.75);
    context.fill();

    // The head, toward the aim.
    const hx = x + fx * 7;
    const hy = y + fy * 7;
    context.fillStyle = PALETTE.player;
    context.beginPath();
    context.arc(hx, hy, 8, 0, Math.PI * 2);
    context.fill();
    // Eyes.
    const px = -fy;
    const py = fx;
    context.fillStyle = '#222';
    ellipse(hx + fx * 2.5 + px * 2.6, hy + fy * 2.5 + py * 2.6, 1.4, 1.8);
    ellipse(hx + fx * 2.5 - px * 2.6, hy + fy * 2.5 - py * 2.6, 1.4, 1.8);

    // The held tool, pointing at the aim.
    const weapon = WEAPONS[p.weapon];
    const tx = x + fx * 24;
    const ty = y + fy * 24;
    context.strokeStyle = '#4a3a28';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(x + fx * 6, y + fy * 6);
    context.lineTo(tx, ty);
    context.stroke();
    if (p.weapon === 'axe') {
      context.fillStyle = '#c9d2da';
      context.save();
      context.translate(tx, ty);
      context.rotate(p.facing);
      context.beginPath();
      context.moveTo(2, -8);
      context.lineTo(8, 0);
      context.lineTo(2, 8);
      context.closePath();
      context.fill();
      context.restore();
    } else if (p.hasTorch) {
      context.fillStyle = '#ff9d3a';
      ellipse(tx, ty, 5, 5);
      context.fillStyle = '#ffd98a';
      ellipse(tx, ty, 2.5, 2.5);
    } else {
      context.fillStyle = PALETTE.player;
      ellipse(tx, ty, 3.5, 3.5);
    }

    // Gather progress ring while chopping.
    if (p.gatherNode !== null && p.gatherNode.amount > 0) {
      const node = p.gatherNode;
      const progress = Math.min(1, p.gatherTimer / PLAYER.gatherTime);
      context.strokeStyle = 'rgba(255,255,255,0.9)';
      context.lineWidth = 4;
      context.beginPath();
      context.arc(node.x - cam.x, node.y - cam.y, RESOURCES[node.kind].radius + 6, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      context.stroke();
    }
  }

  function drawParticles(state) {
    for (const pt of state.particles) {
      const alpha = 1 - pt.life / pt.maxLife;
      context.fillStyle = css(hexToRgb(pt.color), alpha);
      ellipse(pt.x - cam.x, pt.y - cam.y, pt.size, pt.size);
    }
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  // ---- darkness and the lights that cut through it ----
  function drawLighting(state) {
    const alpha = state.darkness * 0.86;
    if (alpha <= 0.01) return;

    // Warm glows behind the darkness, so firelight shows through the holes.
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (const s of state.structures) {
      if (s.kind === 'campfire') glow(s.x - cam.x, s.y - cam.y, LIGHT.fireRadius, css([255, 150, 60], 0.32));
    }
    if (state.player.hasTorch) glow(state.player.x - cam.x, state.player.y - cam.y, LIGHT.torchRadius, css([255, 170, 70], 0.3));
    context.restore();

    // The dark veil, then holes cut at each light — all on the offscreen layer. Cutting holes
    // with `destination-out` on the layer erases only the layer's own alpha, so compositing it
    // back over the world with `source-over` leaves the world (and its warm glows) visible.
    lightCtx.setTransform(1, 0, 0, 1, 0, 0);
    lightCtx.clearRect(0, 0, lightLayer.width, lightLayer.height);
    lightCtx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);

    lightCtx.fillStyle = css([4, 7, 18], alpha);
    lightCtx.fillRect(0, 0, VIEW.width, VIEW.height);
    lightCtx.globalCompositeOperation = 'destination-out';
    for (const s of state.structures) {
      if (s.kind === 'campfire') lightHole(lightCtx, s.x - cam.x, s.y - cam.y, LIGHT.fireRadius);
    }
    if (state.player.hasTorch) lightHole(lightCtx, state.player.x - cam.x, state.player.y - cam.y, LIGHT.torchRadius);
    lightCtx.globalCompositeOperation = 'source-over';

    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.drawImage(lightLayer, 0, 0);
    context.restore();
  }

  function lightHole(ctx, x, y, radius) {
    const g = ctx.createRadialGradient(x, y, radius * 0.2, x, y, radius);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.9)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---- HUD, panels and overlays ----
  function drawBars(state) {
    const p = state.player;
    bar(24, 18, 260, 20, p.health / PLAYER.maxHealth, '#e0483e', 'Health', Math.ceil(p.health));
    bar(24, 46, 260, 20, p.hunger / PLAYER.maxHunger, '#e8a03a', 'Hunger', Math.ceil(p.hunger));
    if (p.hunger <= 0) text('Starving!', 292, 63, 16, '#ff7a6b', 'left', 'top');
  }

  function bar(x, y, w, h, fraction, color, label, value) {
    context.fillStyle = 'rgba(0,0,0,0.5)';
    roundRect(x, y, w, h, 6);
    context.fill();
    context.fillStyle = color;
    roundRect(x + 2, y + 2, Math.max(0, (w - 4) * fraction), h - 4, 4);
    context.fill();
    context.fillStyle = 'rgba(255,255,255,0.85)';
    text(label, x + 8, y + 15, 13, '#fff', 'left', 'middle');
    text(String(value), x + w - 8, y + 15, 13, '#fff', 'right', 'middle');
  }

  function drawClock(state) {
    const x = VIEW.width - 150;
    const y = 24;
    context.fillStyle = 'rgba(0,0,0,0.5)';
    roundRect(x, y - 18, 128, 46, 10);
    context.fill();
    const icon = state.darkness > 0.5 ? '☾' : '☀';
    text(icon, x + 22, y + 8, 26, state.darkness > 0.5 ? '#e6ebff' : '#ffd98a', 'center', 'middle');
    const phase = state.phase === 'day' ? 'Day' : state.phase === 'dusk' ? 'Dusk' : state.phase === 'night' ? 'Night' : 'Dawn';
    text(phase, x + 66, y - 2, 16, '#fff', 'center', 'middle');
    text(`Day ${state.day}`, x + 66, y + 16, 12, PALETTE.muted, 'center', 'middle');
  }

  function drawHotbar(state) {
    const slot = 56;
    const gap = 8;
    const total = SLOTS * slot + (SLOTS - 1) * gap;
    const x0 = (VIEW.width - total) / 2;
    const y0 = VIEW.height - slot - 20;
    for (let i = 0; i < SLOTS; i += 1) {
      const x = x0 + i * (slot + gap);
      const s = state.inventory[i];
      context.fillStyle = i === state.selected ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.5)';
      roundRect(x, y0, slot, slot, 8);
      context.fill();
      if (i === state.selected) {
        context.strokeStyle = '#ffd98a';
        context.lineWidth = 2;
        roundRect(x, y0, slot, slot, 8);
        context.stroke();
      }
      text(String(i + 1), x + 7, y0 + 15, 11, PALETTE.muted, 'left', 'middle');
      if (s.item !== null) {
        drawItemIcon(s.item, x + slot / 2, y0 + slot / 2);
        text(String(s.count), x + slot - 6, y0 + slot - 5, 14, '#fff', 'right', 'bottom');
      }
    }
  }

  function drawItemIcon(item, x, y) {
    const color = ITEMS[item].color;
    if (item === 'wood') {
      context.fillStyle = color;
      roundRect(x - 13, y - 5, 26, 11, 4);
      context.fill();
    } else if (item === 'stone') {
      context.fillStyle = color;
      ellipse(x, y, 9, 8);
    } else if (item === 'fiber') {
      context.strokeStyle = color;
      context.lineWidth = 2.5;
      for (let i = 0; i < 3; i += 1) {
        context.beginPath();
        context.moveTo(x, y + 6);
        context.quadraticCurveTo(x + (i - 1) * 6, y - 4, x + (i - 1) * 11, y - 12);
        context.stroke();
      }
    } else if (item === 'berry') {
      context.fillStyle = color;
      ellipse(x - 4, y, 5, 5);
      ellipse(x + 4, y, 5, 5);
      ellipse(x, y + 5, 5, 5);
    } else if (item === 'roast') {
      context.fillStyle = color;
      ellipse(x, y, 11, 6);
      context.strokeStyle = '#fff';
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(x - 6, y);
      context.lineTo(x + 6, y);
      context.stroke();
    }
  }

  function drawHint(state) {
    const lines = [
      'WASD/arrows move · mouse aim · click attack/gather · E eat/cook',
      'C craft · 1-6 inventory · Esc cancel',
    ];
    context.fillStyle = 'rgba(0,0,0,0.4)';
    roundRect(16, VIEW.height - 46, 470, 34, 8);
    context.fill();
    text(lines[0], 24, VIEW.height - 32, 12, PALETTE.muted, 'left', 'middle');
    text(lines[1], 24, VIEW.height - 18, 12, PALETTE.muted, 'left', 'middle');
  }

  function drawMessages(state) {
    const y = VIEW.height - 120;
    for (let i = 0; i < state.messages.length; i += 1) {
      const m = state.messages[i];
      const alpha = Math.min(1, m.ttl);
      context.fillStyle = css([255, 255, 255], alpha * 0.85);
      text(m.text, VIEW.width / 2, y - i * 22, 15, '#fff', 'center', 'middle');
    }
  }

  function drawPlacementGhost(state, ui) {
    if (state.placement === null) return;
    const x = ui.aimX - cam.x;
    const y = ui.aimY - cam.y;
    const def = STRUCTURES[state.placement.kind];
    context.globalAlpha = 0.55;
    const color = ui.placementValid ? '#6cff9a' : '#ff6c5a';
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.setLineDash([6, 4]);
    context.beginPath();
    context.arc(x, y, def.radius + 4, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);
    context.globalAlpha = 1;
    text(state.placement.kind === 'campfire' ? '🔥 Campfire' : 'Wall', x, y - def.radius - 12, 14, color, 'center', 'middle');
    text('click place · Esc cancel', x, y + def.radius + 18, 12, PALETTE.muted, 'center', 'middle');
  }

  function drawCraftPanel(state) {
    if (!state.craftOpen) return;
    const width = 560;
    const rowH = 64;
    const height = 40 + RECIPES.length * rowH + 16;
    const x = (VIEW.width - width) / 2;
    const y = (VIEW.height - height) / 2;
    context.fillStyle = 'rgba(10,15,26,0.94)';
    roundRect(x, y, width, height, 12);
    context.fill();
    text('Craft', x + width / 2, y + 26, 22, '#fff', 'center', 'middle');
    RECIPES.forEach((recipe, i) => {
      const ry = y + 44 + i * rowH;
      if (canAfford(state, recipe)) {
        context.fillStyle = 'rgba(255,255,255,0.05)';
        roundRect(x + 12, ry, width - 24, rowH - 8, 8);
        context.fill();
      }
      text(`${i + 1}`, x + 30, ry + rowH / 2, 18, '#ffd98a', 'center', 'middle');
      text(recipe.name, x + 60, ry + 20, 16, '#fff', 'left', 'middle');
      text(recipe.desc, x + 60, ry + 42, 12, PALETTE.muted, 'left', 'middle');
      const cost = Object.entries(recipe.cost);
      let cx = x + width - 26;
      for (let c = cost.length - 1; c >= 0; c -= 1) {
        const [item, n] = cost[c];
        const have = countItem(state, item);
        const ok = have >= n;
        context.fillStyle = ok ? ITEMS[item].color : 'rgba(255,255,255,0.2)';
        ellipse(cx, ry + rowH / 2, 9, 9);
        text(`${n}`, cx, ry + rowH / 2, 12, ok ? '#fff' : '#ff8a7a', 'center', 'middle');
        cx -= 34;
      }
    });
    text('press a number or click to craft · C closes', x + width / 2, y + height - 12, 12, PALETTE.muted, 'center', 'middle');
  }

  function canAfford(state, recipe) {
    for (const item of Object.keys(recipe.cost)) if (countItem(state, item) < recipe.cost[item]) return false;
    return true;
  }

  function countItem(state, item) {
    let n = 0;
    for (const slot of state.inventory) if (slot.item === item) n += slot.count;
    return n;
  }

  function drawOverlay(state, screen) {
    const width = 620;
    const height = 340;
    const x = (VIEW.width - width) / 2;
    const y = (VIEW.height - height) / 2;
    context.fillStyle = 'rgba(8,11,20,0.9)';
    roundRect(x, y, width, height, 16);
    context.fill();
    if (screen === SCREEN_TITLE) {
      text('EMBERWILD', VIEW.width / 2, y + 74, 56, '#ffd98a', 'center', 'middle');
      text('Survive the long dark', VIEW.width / 2, y + 110, 20, PALETTE.muted, 'center', 'middle');
      text('Gather wood, stone and berries by day. Build a fire before nightfall,', VIEW.width / 2, y + 160, 16, PALETTE.muted, 'center', 'middle');
      text('and hold the gloom at bay until the sun returns.', VIEW.width / 2, y + 182, 16, PALETTE.muted, 'center', 'middle');
      text('Eat to keep your hunger up, or you will starve.', VIEW.width / 2, y + 204, 16, PALETTE.muted, 'center', 'middle');
      text('Press Space or click to begin', VIEW.width / 2, y + 260, 20, '#ffd98a', 'center', 'middle');
    } else if (screen === SCREEN_PAUSED) {
      text('Paused', VIEW.width / 2, y + 110, 44, '#fff', 'center', 'middle');
      text('Press P to resume', VIEW.width / 2, y + 180, 18, '#ffd98a', 'center', 'middle');
    } else if (screen === SCREEN_OVER) {
      text('The gloom took you', VIEW.width / 2, y + 90, 40, '#ff6c5a', 'center', 'middle');
      text(`You survived ${state.day - 1} night${state.day - 1 === 1 ? '' : 's'}.`, VIEW.width / 2, y + 132, 18, PALETTE.muted, 'center', 'middle');
      text(`Gathered ${state.stats.gathered} · built ${state.stats.built} · felled ${state.stats.killed}`, VIEW.width / 2, y + 158, 16, PALETTE.muted, 'center', 'middle');
      text('Press Space or click to try again', VIEW.width / 2, y + 220, 20, '#ffd98a', 'center', 'middle');
    }
  }

  function drawAim(ui) {
    const x = ui.aimX - cam.x;
    const y = ui.aimY - cam.y;
    context.strokeStyle = 'rgba(255,255,255,0.7)';
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(x, y, 7, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(x - 11, y);
    context.lineTo(x - 3, y);
    context.moveTo(x + 3, y);
    context.lineTo(x + 11, y);
    context.moveTo(x, y - 11);
    context.lineTo(x, y - 3);
    context.moveTo(x, y + 3);
    context.lineTo(x, y + 11);
    context.stroke();
  }

  /** Paint one frame. `screen` is one of SCREEN_*; `ui` carries aim and placement validity. */
  function draw(state, screen, ui) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);

    updateCamera(state);
    const shakeX = (Math.random() - 0.5) * state.shake;
    const shakeY = (Math.random() - 0.5) * state.shake;
    cam.x += shakeX;
    cam.y += shakeY;

    drawSky(state, state.time);
    drawGround(state);
    drawNodes(state, state.time);
    drawStructures(state, state.time);
    drawEnemies(state);
    drawPlayer(state);
    drawParticles(state);
    drawLighting(state);
    drawAim(ui);

    // The shake is a one-frame offset: put the camera back so the next frame's aim (and any
    // hit-testing) reads the unshaken position instead of drifting.
    cam.x -= shakeX;
    cam.y -= shakeY;

    // Damage flash and vignette.
    if (state.flash > 0) {
      context.fillStyle = css([255, 40, 30], state.flash * 0.28);
      context.fillRect(0, 0, VIEW.width, VIEW.height);
    }
    const vignette = context.createRadialGradient(VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.4, VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.8);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.35)');
    context.fillStyle = vignette;
    context.fillRect(0, 0, VIEW.width, VIEW.height);

    if (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_PAUSED) {
      drawOverlay(state, screen);
      return;
    }

    drawBars(state);
    drawClock(state);
    drawHotbar(state);
    drawHint(state);
    drawMessages(state);
    drawPlacementGhost(state, ui);
    drawCraftPanel(state);

    if (state.gameOver) drawOverlay(state, SCREEN_OVER);
  }

  // ---- hit-testing for mouse clicks on the HUD (layout mirrors the drawing) ----
  const slotSize = 56;
  const slotGap = 8;
  const slotTotal = SLOTS * slotSize + (SLOTS - 1) * slotGap;
  const slotX0 = (VIEW.width - slotTotal) / 2;
  const slotY0 = VIEW.height - slotSize - 20;

  function slotAt(cx, cy) {
    const v = viewFromScreen(cx, cy);
    for (let i = 0; i < SLOTS; i += 1) {
      const x = slotX0 + i * (slotSize + slotGap);
      if (v.x >= x && v.x <= x + slotSize && v.y >= slotY0 && v.y <= slotY0 + slotSize) return i;
    }
    return -1;
  }

  const craftPanel = { width: 560, rowH: 64, padTop: 44 };
  const craftHeight = () => 40 + RECIPES.length * craftPanel.rowH + 16;

  function craftAt(cx, cy) {
    const v = viewFromScreen(cx, cy);
    const height = craftHeight();
    const x = (VIEW.width - craftPanel.width) / 2;
    const y = (VIEW.height - height) / 2;
    if (v.x < x || v.x > x + craftPanel.width || v.y < y || v.y > y + height) return -1;
    for (let i = 0; i < RECIPES.length; i += 1) {
      const ry = y + craftPanel.padTop + i * craftPanel.rowH;
      if (v.y >= ry && v.y <= ry + craftPanel.rowH - 8) return i;
    }
    return -1;
  }

  resize();
  window.addEventListener('resize', resize);

  return { draw, worldFromScreen, slotAt, craftAt, resize };
}
