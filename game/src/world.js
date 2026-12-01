// The game's rules and state, with no drawing and no browser in it: the player, the gather
// nodes, the structures, the nightly gloom and the day/night clock. step(dt, cmd) advances one
// fixed step from a command object (the frame's intent) and returns the sound/event tags the
// caller should react to, so the world never knows about screens, audio or the HUD.

import {
  COOK_RADIUS, DAY_LENGTH, GLOOMLING, ITEMS, LIGHT, MAX_ENEMIES, NODE_COUNTS,
  PHASES, PLAYER, RECIPES, RESOURCES, SLOTS, STACK_MAX, STRUCTURES, WEAPONS, WORLD,
} from './config.js';
import { int, range } from './random.js';

/** The maximum distance between a click and a structure before it counts as a placement. */
const PLACE_REACH = 180;
const SPAWN_MARGIN = 40;
const COOK_RATE = 1.2; // berries cooked per second while E is held near a fire

export function createWorld(random) {
  // ---- the world's mutable state ----
  const state = {
    time: 0,
    clock: 0,
    phase: 'day',
    light: 1,
    darkness: 0,
    day: 1,
    gameOver: false,
    craftOpen: false,
    placement: null,
    shake: 0,
    flash: 0,
    spawnTimer: 6,
    starvePulse: 0,
    stats: { gathered: 0, built: 0, killed: 0 },
    messages: [],
    player: {
      x: WORLD.width / 2,
      y: WORLD.height / 2,
      facing: 0,
      health: PLAYER.maxHealth,
      hunger: PLAYER.maxHunger,
      weapon: 'hands',
      hasTorch: false,
      invulnerable: 0,
      attackCooldown: 0,
      gatherNode: null,
      gatherTimer: 0,
    },
    inventory: [],
    selected: 0,
    nodes: [],
    structures: [],
    enemies: [],
    particles: [],
  };

  for (let i = 0; i < SLOTS; i += 1) state.inventory.push({ item: null, count: 0 });

  // ---- world generation: scatter the gather nodes, keeping a clear start and a few near spawn ----
  function generate() {
    state.nodes.length = 0;
    const near = [
      { kind: 'tree', x: WORLD.width / 2 - 140, y: WORLD.height / 2 - 120 },
      { kind: 'tree', x: WORLD.width / 2 + 150, y: WORLD.height / 2 + 90 },
      { kind: 'rock', x: WORLD.width / 2 + 40, y: WORLD.height / 2 - 150 },
      { kind: 'rock', x: WORLD.width / 2 - 120, y: WORLD.height / 2 + 160 },
      { kind: 'berry', x: WORLD.width / 2 + 130, y: WORLD.height / 2 - 40 },
      { kind: 'berry', x: WORLD.width / 2 - 90, y: WORLD.height / 2 + 40 },
      { kind: 'fiber', x: WORLD.width / 2 + 20, y: WORLD.height / 2 + 20 },
      { kind: 'fiber', x: WORLD.width / 2 - 60, y: WORLD.height / 2 - 80 },
    ];
    for (const node of near) addNode(node.kind, node.x, node.y);
    for (const kind of Object.keys(NODE_COUNTS)) {
      const def = RESOURCES[kind];
      for (let i = 0; i < NODE_COUNTS[kind]; i += 1) {
        for (let tries = 0; tries < 40; tries += 1) {
          const x = range(random, def.radius + 40, WORLD.width - def.radius - 40);
          const y = range(random, def.radius + 40, WORLD.height - def.radius - 40);
          if (Math.hypot(x - state.player.x, y - state.player.y) < 200) continue;
          if (tooCloseToNode(x, y, 70)) continue;
          addNode(kind, x, y);
          break;
        }
      }
    }
  }

  function addNode(kind, x, y) {
    const def = RESOURCES[kind];
    state.nodes.push({ kind, x, y, amount: def.amount, max: def.amount, regrowTimer: 0 });
  }

  function tooCloseToNode(x, y, min) {
    for (const node of state.nodes) {
      if (Math.hypot(x - node.x, y - node.y) < min) return true;
    }
    return false;
  }

  // ---- inventory helpers ----
  function addItem(item, count = 1) {
    for (const slot of state.inventory) {
      if (slot.item === item) {
        const room = STACK_MAX - slot.count;
        if (room >= count) {
          slot.count += count;
          return true;
        }
        slot.count = STACK_MAX;
        count -= room;
      }
    }
    for (const slot of state.inventory) {
      if (slot.item === null) {
        slot.item = item;
        slot.count = Math.min(count, STACK_MAX);
        return true;
      }
    }
    return false; // no room: the item is lost
  }

  function removeItem(item, count = 1) {
    // Charge the player's total across every stack that holds the item. Removing from one slot
    // alone would let a split stack (e.g. wood in two slots) slip a craft or cook through without
    // paying the full cost; only refuse when the whole inventory comes up short.
    if (countItem(item) < count) return false;
    let remaining = count;
    for (const slot of state.inventory) {
      if (slot.item !== item) continue;
      const take = Math.min(slot.count, remaining);
      slot.count -= take;
      remaining -= take;
      if (slot.count === 0) slot.item = null;
      if (remaining === 0) return true;
    }
    return false;
  }

  function countItem(item) {
    let n = 0;
    for (const slot of state.inventory) if (slot.item === item) n += slot.count;
    return n;
  }

  function canAfford(cost) {
    for (const item of Object.keys(cost)) if (countItem(item) < cost[item]) return false;
    return true;
  }

  function payCost(cost) {
    for (const item of Object.keys(cost)) removeItem(item, cost[item]);
  }

  // ---- day/night clock ----
  function phaseFor(clock) {
    if (clock >= PHASES.dawn) return 'dawn';
    if (clock >= PHASES.night) return 'night';
    if (clock >= PHASES.dusk) return 'dusk';
    return 'day';
  }

  // 1 in the day, 0 in the deep night, with smooth dusk and dawn ramps between.
  function lightFor(clock) {
    if (clock < PHASES.dusk) return 1;
    if (clock < PHASES.night) return 1 - (clock - PHASES.dusk) / (PHASES.night - PHASES.dusk);
    if (clock < PHASES.dawn) return 0;
    return (clock - PHASES.dawn) / (1 - PHASES.dawn);
  }

  function message(text) {
    state.messages.push({ text, ttl: 3.5 });
    if (state.messages.length > 4) state.messages.shift();
  }

  // ---- one fixed step ----
  function step(dt, cmd) {
    const events = [];
    const p = state.player;

    state.time += dt;
    state.clock = (state.time / DAY_LENGTH) % 1;
    state.day = Math.floor(state.time / DAY_LENGTH) + 1;
    const nextPhase = phaseFor(state.clock);
    if (nextPhase !== state.phase) {
      state.phase = nextPhase;
      if (nextPhase === 'night') {
        events.push('night');
        message('The gloom stirs...');
      } else if (nextPhase === 'dawn') {
        events.push('dawn');
        message('The sun returns.');
      }
    }
    state.light = lightFor(state.clock);
    state.darkness = 1 - state.light;

    p.attackCooldown = Math.max(0, p.attackCooldown - dt);
    p.invulnerable = Math.max(0, p.invulnerable - dt);
    state.shake = Math.max(0, state.shake - dt * 60);
    state.flash = Math.max(0, state.flash - dt * 1.6);

    if (!state.gameOver) {
      movePlayer(dt, cmd);
      updateHunger(dt, events);
      updateActions(dt, cmd, events);
    }
    updateEnemies(dt, events);
    updateStructures(dt, events);
    updateNodes(dt);
    updateParticles(dt);
    updateMessages(dt);

    if (!state.gameOver && p.health <= 0) {
      p.health = 0;
      state.gameOver = true;
      events.push('death');
    }
    return events;
  }

  function movePlayer(dt, cmd) {
    const p = state.player;
    const mx = cmd.mx;
    const my = cmd.my;
    p.x += mx * PLAYER.speed * dt;
    p.y += my * PLAYER.speed * dt;
    p.x = Math.max(PLAYER.radius, Math.min(WORLD.width - PLAYER.radius, p.x));
    p.y = Math.max(PLAYER.radius, Math.min(WORLD.height - PLAYER.radius, p.y));
    // Push the player back out of any solid structure they walked into.
    for (const s of state.structures) {
      const def = STRUCTURES[s.kind];
      if (!def.solid) continue;
      const dx = p.x - s.x;
      const dy = p.y - s.y;
      const d = Math.hypot(dx, dy);
      const min = PLAYER.radius + def.radius;
      if (d > 0 && d < min) {
        p.x = s.x + (dx / d) * min;
        p.y = s.y + (dy / d) * min;
      }
    }
    p.facing = Math.atan2(cmd.aimY - p.y, cmd.aimX - p.x);
    // Standing by a fire slowly heals.
    if (nearAnyFire(p.x, p.y, LIGHT.fireRadius * 0.6) && p.health < PLAYER.maxHealth) {
      p.health = Math.min(PLAYER.maxHealth, p.health + PLAYER.fireRegen * dt);
    }
  }

  function updateHunger(dt, events) {
    const p = state.player;
    p.hunger = Math.max(0, p.hunger - (PLAYER.maxHunger / PLAYER.hungerSeconds) * dt);
    if (p.hunger <= 0) {
      p.health -= PLAYER.starveDamage * dt;
      state.starvePulse += dt;
      if (state.starvePulse >= 1) {
        state.starvePulse = 0;
        events.push('starve');
      }
    }
  }

  // ---- what the player is doing this frame: placing, crafting, using, attacking, gathering ----
  function updateActions(dt, cmd, events) {
    const p = state.player;

    if (state.placement !== null) {
      if (cmd.cancel) {
        refundCost(RECIPES.find((r) => r.id === state.placement.kind).cost);
        state.placement = null;
        events.push('deny');
        return;
      }
      if (cmd.place) tryPlace(cmd.aimX, cmd.aimY, events);
      return;
    }

    if (cmd.craft) {
      state.craftOpen = !state.craftOpen;
      return;
    }
    if (state.craftOpen && cmd.cancel) {
      state.craftOpen = false;
      return;
    }
    if (state.craftOpen && cmd.recipe >= 0) {
      craftRecipe(cmd.recipe, events);
      return;
    }
    if (cmd.select >= 0) {
      state.selected = Math.max(0, Math.min(SLOTS - 1, cmd.select));
      return;
    }
    if (cmd.use) {
      useSelected(events);
      return;
    }
    if (cmd.fire || cmd.fireTap) {
      const enemy = nearestEnemyWithin(p.x, p.y, PLAYER.attackRange);
      if (enemy !== null) {
        attack(enemy, events);
        p.gatherNode = null;
        p.gatherTimer = 0;
      } else {
        gatherTick(dt, cmd.aimX, cmd.aimY, events);
      }
    } else {
      p.gatherNode = null;
      p.gatherTimer = 0;
    }
  }

  function useSelected(events) {
    const p = state.player;
    const slot = state.inventory[state.selected];
    const fire = nearestCampfire(p.x, p.y, COOK_RADIUS);
    // Near a fire, E cooks berries into roast; elsewhere E eats.
    if (fire !== null && slot.item === 'berry') {
      removeItem('berry', 1);
      addItem('roast', 1);
      events.push('cook');
      message('Cooked a roast.');
      return;
    }
    if (slot.item === null) return;
    const def = ITEMS[slot.item];
    if (def.food <= 0) return;
    removeItem(slot.item, 1);
    p.hunger = Math.min(PLAYER.maxHunger, p.hunger + def.food);
    p.health = Math.min(PLAYER.maxHealth, p.health + def.heal);
    events.push('eat');
    message(`Ate ${def.name.toLowerCase()}.`);
  }

  function craftRecipe(index, events) {
    const recipe = RECIPES[index];
    if (!recipe) return;
    if (!canAfford(recipe.cost)) {
      events.push('deny');
      message(`Need ${costText(recipe.cost)}.`);
      return;
    }
    payCost(recipe.cost);
    state.craftOpen = false;
    if (recipe.kind === 'tool') {
      if (recipe.id === 'axe') {
        state.player.weapon = 'axe';
        message('Crafted a Stone Axe.');
      } else if (recipe.id === 'torch') {
        state.player.hasTorch = true;
        message('Crafted a Torch.');
      }
    } else {
      state.placement = { kind: recipe.id };
      message(`Place ${STRUCTURES[recipe.id].name}: click to place.`);
    }
    events.push('craft');
  }

  function costText(cost) {
    return Object.entries(cost).map(([item, n]) => `${n} ${ITEMS[item].name}`).join(', ');
  }

  function refundCost(cost) {
    for (const item of Object.keys(cost)) addItem(item, cost[item]);
  }

  /** The placement position clamped to the world. */
  function placePosition(x, y) {
    const def = STRUCTURES[state.placement.kind];
    return {
      x: Math.max(def.radius, Math.min(WORLD.width - def.radius, x)),
      y: Math.max(def.radius, Math.min(WORLD.height - def.radius, y)),
    };
  }

  /** Whether a structure of the current placement kind may go at (x, y). */
  function placeValidAt(x, y) {
    if (state.placement === null) return false;
    const def = STRUCTURES[state.placement.kind];
    const pos = placePosition(x, y);
    return (
      Math.hypot(pos.x - state.player.x, pos.y - state.player.y) <= PLACE_REACH &&
      !tooCloseToNode(pos.x, pos.y, def.radius + 16) &&
      !state.structures.some((s) => Math.hypot(pos.x - s.x, pos.y - s.y) < STRUCTURES[s.kind].radius + def.radius + 6)
    );
  }

  function tryPlace(x, y, events) {
    const kind = state.placement.kind;
    const def = STRUCTURES[kind];
    const pos = placePosition(x, y);
    if (!placeValidAt(x, y)) {
      events.push('deny');
      return;
    }
    state.structures.push({ kind, x: pos.x, y: pos.y, hp: def.hp });
    state.placement = null;
    state.stats.built += 1;
    events.push('place');
    burst(pos.x, pos.y, kind === 'campfire' ? '#ffb36b' : '#8a5a2b', 12);
    message(`Built a ${def.name}.`);
  }

  // ---- combat ----
  function nearestEnemyWithin(x, y, range) {
    let best = null;
    let bestD = range;
    for (const enemy of state.enemies) {
      const d = Math.hypot(enemy.x - x, enemy.y - y);
      if (d <= bestD) {
        bestD = d;
        best = enemy;
      }
    }
    return best;
  }

  function attack(enemy, events) {
    const p = state.player;
    if (p.attackCooldown > 0) return;
    p.attackCooldown = PLAYER.attackCooldown;
    events.push('swing');
    const weapon = WEAPONS[p.weapon];
    const d = Math.hypot(enemy.x - p.x, enemy.y - p.y) || 1;
    enemy.hp -= weapon.damage;
    enemy.hitFlash = 0.18;
    enemy.x += (enemy.x - p.x) / d * 8;
    enemy.y += (enemy.y - p.y) / d * 8;
    burst(enemy.x, enemy.y, '#8c4a3c', 5);
    if (enemy.hp <= 0) {
      removeEnemy(enemy);
      state.stats.killed += 1;
      events.push('enemyDie');
    } else {
      events.push('enemyHit');
    }
  }

  function removeEnemy(enemy) {
    const index = state.enemies.indexOf(enemy);
    if (index >= 0) state.enemies.splice(index, 1);
  }

  // ---- gathering: hold the button near a node to work it down, one unit per swing ----
  function gatherTick(dt, aimX, aimY, events) {
    const p = state.player;
    const node = nearestNode(aimX, aimY, PLAYER.gatherReach);
    if (node === null) {
      p.gatherNode = null;
      p.gatherTimer = 0;
      return;
    }
    if (p.gatherNode !== node) {
      p.gatherNode = node;
      p.gatherTimer = 0;
    }
    p.gatherTimer += dt * WEAPONS[p.weapon].gatherSpeed;
    if (p.gatherTimer >= PLAYER.gatherTime) {
      p.gatherTimer = 0;
      node.amount -= 1;
      addItem(RESOURCES[node.kind].item, 1);
      state.stats.gathered += 1;
      events.push(gatherSound(node.kind));
      burst(node.x, node.y, gatherColor(node.kind), 6);
    }
  }

  function nearestNode(x, y, reach) {
    let best = null;
    let bestD = reach;
    for (const node of state.nodes) {
      if (node.amount <= 0) continue;
      const d = Math.hypot(node.x - x, node.y - y);
      if (d <= bestD) {
        bestD = d;
        best = node;
      }
    }
    return best;
  }

  function gatherSound(kind) {
    if (kind === 'rock') return 'gatherStone';
    if (kind === 'tree') return 'gatherWood';
    return 'gatherPlant';
  }

  function gatherColor(kind) {
    if (kind === 'rock') return '#9aa3ad';
    if (kind === 'tree') return '#8a5a2b';
    if (kind === 'berry') return '#e0526d';
    return '#7fb069';
  }

  // ---- the nightly gloom ----
  function updateEnemies(dt, events) {
    const p = state.player;

    // The gloom only exists in the dark: it fades in at dusk, out at dawn.
    const active = state.darkness > 0.05;
    if (!active) {
      state.enemies.length = 0;
      state.spawnTimer = 6;
      return;
    }

    state.spawnTimer -= dt * (0.4 + state.darkness * 0.9);
    if (state.spawnTimer <= 0 && state.enemies.length < MAX_ENEMIES) {
      spawnEnemy();
      state.spawnTimer = 7 - state.darkness * 4 + random();
    }

    for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
      const enemy = state.enemies[i];
      enemy.hitFlash = Math.max(0, (enemy.hitFlash ?? 0) - dt);
      enemy.wobble += dt * 8;

      const dx = p.x - enemy.x;
      const dy = p.y - enemy.y;
      const d = Math.hypot(dx, dy) || 1;
      let vx = (dx / d) * GLOOMLING.speed;
      let vy = (dy / d) * GLOOMLING.speed;

      // Light pushes the gloom back: campfires strongly, a torch weakly.
      for (const s of state.structures) {
        if (s.kind !== 'campfire') continue;
        const lx = enemy.x - s.x;
        const ly = enemy.y - s.y;
        const ld = Math.hypot(lx, ly);
        if (ld < LIGHT.fireRadius) {
          const push = (1 - ld / LIGHT.fireRadius) * 220;
          vx += (lx / (ld || 1)) * push;
          vy += (ly / (ld || 1)) * push;
        }
      }
      if (p.hasTorch) {
        const tx = enemy.x - p.x;
        const ty = enemy.y - p.y;
        const td = Math.hypot(tx, ty);
        if (td < LIGHT.torchRadius) {
          const push = (1 - td / LIGHT.torchRadius) * 120;
          vx += (tx / (td || 1)) * push;
          vy += (ty / (td || 1)) * push;
        }
      }

      // Solid walls stop the gloom; a wall it is pressed against is chewed down. One attack
      // cooldown serves both the wall and the player, so it only decrements once a step.
      let attackingWall = null;
      for (const s of state.structures) {
        const def = STRUCTURES[s.kind];
        if (!def.solid) continue;
        const wx = enemy.x - s.x;
        const wy = enemy.y - s.y;
        const wd = Math.hypot(wx, wy);
        const min = GLOOMLING.radius + def.radius;
        if (wd > 0 && wd < min) {
          enemy.x = s.x + (wx / wd) * min;
          enemy.y = s.y + (wy / wd) * min;
          attackingWall = { s, wx: wx / wd, wy: wy / wd, def };
          break;
        }
      }

      enemy.attackCooldown -= dt;
      if (attackingWall !== null && enemy.attackCooldown <= 0) {
        enemy.attackCooldown = GLOOMLING.attackCooldown;
        attackingWall.s.hp -= GLOOMLING.damage;
        burst(
          attackingWall.s.x + attackingWall.wx * attackingWall.def.radius,
          attackingWall.s.y + attackingWall.wy * attackingWall.def.radius,
          '#8a5a2b',
          3,
        );
        if (attackingWall.s.hp <= 0) {
          const broken = attackingWall.s;
          state.structures = state.structures.filter((s) => s !== broken);
          burst(broken.x, broken.y, '#8a5a2b', 14);
        }
      }

      enemy.x += vx * dt;
      enemy.y += vy * dt;
      enemy.x = Math.max(SPAWN_MARGIN, Math.min(WORLD.width - SPAWN_MARGIN, enemy.x));
      enemy.y = Math.max(SPAWN_MARGIN, Math.min(WORLD.height - SPAWN_MARGIN, enemy.y));

      // Attack the player when close.
      const pd = Math.hypot(p.x - enemy.x, p.y - enemy.y);
      if (pd <= GLOOMLING.attackRange && enemy.attackCooldown <= 0) {
        enemy.attackCooldown = GLOOMLING.attackCooldown;
        hurtPlayer(GLOOMLING.damage, events);
      }
    }
  }

  function spawnEnemy() {
    const side = int(random, 0, 3);
    let x;
    let y;
    if (side === 0) { x = range(random, SPAWN_MARGIN, WORLD.width - SPAWN_MARGIN); y = SPAWN_MARGIN; }
    else if (side === 1) { x = range(random, SPAWN_MARGIN, WORLD.width - SPAWN_MARGIN); y = WORLD.height - SPAWN_MARGIN; }
    else if (side === 2) { x = SPAWN_MARGIN; y = range(random, SPAWN_MARGIN, WORLD.height - SPAWN_MARGIN); }
    else { x = WORLD.width - SPAWN_MARGIN; y = range(random, SPAWN_MARGIN, WORLD.height - SPAWN_MARGIN); }
    state.enemies.push({
      x, y,
      hp: GLOOMLING.maxHealth,
      wobble: random() * 6,
      attackCooldown: 0.5,
      hitFlash: 0,
    });
  }

  function hurtPlayer(amount, events) {
    const p = state.player;
    if (p.invulnerable > 0) return;
    p.invulnerable = 0.5;
    p.health = Math.max(0, p.health - amount);
    state.shake = 14;
    state.flash = 1;
    events.push('hurt');
    message('The gloom claws you!');
  }

  // ---- structures, nodes and particles ----
  function updateStructures(dt, events) {
    for (const s of state.structures) {
      if (s.kind === 'campfire' && Math.random() < dt * 14) {
        state.particles.push({
          x: s.x + (Math.random() - 0.5) * 14,
          y: s.y + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 12,
          vy: -30 - Math.random() * 40,
          life: 0,
          maxLife: 0.7,
          size: 2,
          color: Math.random() < 0.5 ? '#ff9d3a' : '#ffd98a',
        });
      }
    }
  }

  function updateNodes(dt) {
    for (const node of state.nodes) {
      if (node.amount >= node.max) continue;
      node.regrowTimer -= dt;
      if (node.regrowTimer <= 0) {
        node.amount += 1;
        node.regrowTimer = RESOURCES[node.kind].regrow;
      }
    }
  }

  function updateParticles(dt) {
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const pt = state.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        state.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
    }
  }

  function updateMessages(dt) {
    for (let i = state.messages.length - 1; i >= 0; i -= 1) {
      state.messages[i].ttl -= dt;
      if (state.messages[i].ttl <= 0) state.messages.splice(i, 1);
    }
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 90;
      state.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.4,
        size: 2 + Math.random() * 2,
        color,
      });
    }
  }

  // ---- small lookups the rules and renderer share ----
  function nearestCampfire(x, y, radius) {
    let best = null;
    let bestD = radius;
    for (const s of state.structures) {
      if (s.kind !== 'campfire') continue;
      const d = Math.hypot(x - s.x, y - s.y);
      if (d <= bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  function nearAnyFire(x, y, radius) {
    return nearestCampfire(x, y, radius) !== null;
  }

  generate();

  return {
    state,
    reset() {
      state.time = 0;
      state.clock = 0;
      state.phase = 'day';
      state.light = 1;
      state.darkness = 0;
      state.day = 1;
      state.gameOver = false;
      state.craftOpen = false;
      state.placement = null;
      state.shake = 0;
      state.flash = 0;
      state.spawnTimer = 6;
      state.starvePulse = 0;
      state.stats = { gathered: 0, built: 0, killed: 0 };
      state.messages.length = 0;
      state.enemies.length = 0;
      state.particles.length = 0;
      state.structures.length = 0;
      const p = state.player;
      p.x = WORLD.width / 2;
      p.y = WORLD.height / 2;
      p.health = PLAYER.maxHealth;
      p.hunger = PLAYER.maxHunger;
      p.weapon = 'hands';
      p.hasTorch = false;
      p.invulnerable = 0;
      p.attackCooldown = 0;
      p.gatherNode = null;
      p.gatherTimer = 0;
      for (const slot of state.inventory) {
        slot.item = null;
        slot.count = 0;
      }
      state.selected = 0;
      generate();
    },
    step,
    placeValidAt,
  };
}
