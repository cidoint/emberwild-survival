// Screenshot staging. A make.fun entry's screenshots are real frames of the running game, so this
// module reaches the three cover scenes by driving the actual simulation forward from a staged
// start — never by drawing a fake frame. ?shot=start leaves the title screen untouched; ?shot=play
// stages gathered items and crafts/places a campfire through the real rules; ?shot=end builds the
// same campfire (and a torch), then runs the clock through dusk into the deep night so the gloom
// spawns and closes in on the firelight. Each scene is fully formed by the time stageShot returns,
// before the first paint.

import { DAY_LENGTH, PHASES, RECIPES, STEP, STACK_MAX } from './config.js';
import { SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const CAMPFIRE = RECIPES.findIndex((recipe) => recipe.id === 'campfire');
const TORCH = RECIPES.findIndex((recipe) => recipe.id === 'torch');
/** Seconds past the night edge to run, so several gloomlings spawn and reach the fire. */
const NIGHT_DEPTH = 26;

/** A command for a player standing still, facing the given world point. */
function idle(aimX, aimY) {
  return {
    mx: 0, my: 0, aimX, aimY,
    fire: false, fireTap: false, use: false, craft: false, cancel: false,
    select: -1, recipe: -1, place: false,
  };
}

/** Put `count` of `item` into the inventory, stacking just as the world's own addItem would. */
function give(state, item, count) {
  for (const slot of state.inventory) {
    if (slot.item === item) {
      const room = STACK_MAX - slot.count;
      if (room >= count) {
        slot.count += count;
        return;
      }
      slot.count = STACK_MAX;
      count -= room;
    }
  }
  for (const slot of state.inventory) {
    if (slot.item === null) {
      slot.item = item;
      slot.count = Math.min(count, STACK_MAX);
      return;
    }
  }
}

/** Open the craft panel and choose `recipe` through the real crafting rules. */
function craft(world, recipe) {
  const p = world.state.player;
  world.step(STEP, { ...idle(p.x + 1, p.y), craft: true });
  world.step(STEP, { ...idle(p.x + 1, p.y), recipe });
}

/** A clear spot beside the player for the pending campfire, preferring a close one. */
function findSpot(world, p) {
  const preferred = [
    [-40, 0], [40, 0], [0, -40], [0, 40],
    [-60, 0], [60, 0], [0, -60], [0, 60],
    [-40, -40], [40, -40], [-40, 40], [40, 40],
  ];
  for (const [dx, dy] of preferred) {
    const x = p.x + dx;
    const y = p.y + dy;
    if (world.placeValidAt(x, y)) return { x, y };
  }
  // The near nodes are fixed, so the above always finds a spot; this grid is belt-and-braces
  // against a surprising seed ever crowding every close offset.
  for (let r = 40; r <= 170; r += 20) {
    for (let a = 0; a < 12; a += 1) {
      const ang = (a / 12) * Math.PI * 2;
      const x = p.x + Math.cos(ang) * r;
      const y = p.y + Math.sin(ang) * r;
      if (world.placeValidAt(x, y)) return { x, y };
    }
  }
  return { x: p.x, y: p.y };
}

/** Place the campfire that `craft(world, CAMPFIRE)` just queued, and return where it landed. */
function placeCampfire(world) {
  const p = world.state.player;
  const spot = findSpot(world, p);
  world.step(STEP, { ...idle(spot.x, spot.y), place: true });
  return spot;
}

function stagePlay(world) {
  const state = world.state;
  world.reset();
  state.time = 18; // mid-morning: gathered and built, still full daylight
  give(state, 'wood', 6);
  give(state, 'stone', 4);
  give(state, 'berry', 3);
  give(state, 'fiber', 2);
  state.selected = 0;

  craft(world, CAMPFIRE);
  const fire = placeCampfire(world);
  // A few idle steps so a handful of embers are already in the air when the frame is captured.
  for (let i = 0; i < 24; i += 1) world.step(STEP, idle(fire.x, fire.y));
  return SCREEN_PLAY;
}

function stageEnd(world) {
  const state = world.state;
  world.reset();
  state.time = 40; // late day, just before dusk: time to build before dark
  give(state, 'wood', 6);
  give(state, 'stone', 4);
  give(state, 'berry', 3);
  give(state, 'fiber', 2);
  state.selected = 0;

  craft(world, CAMPFIRE);
  const fire = placeCampfire(world);
  craft(world, TORCH);

  // Run the clock forward through dusk and into the deep night so the gloom spawns, crosses the
  // field and is held at the firelight's edge — a tense, populated night scene.
  const target = PHASES.night * DAY_LENGTH + NIGHT_DEPTH;
  const steps = Math.round((target - state.time) / STEP);
  for (let i = 0; i < steps && !state.gameOver; i += 1) {
    world.step(STEP, idle(fire.x, fire.y));
  }
  return SCREEN_PLAY;
}

/** Stage one ?shot= scene and return the screen it should show. */
export function stageShot(world, shot) {
  if (shot === 'play') return stagePlay(world);
  if (shot === 'end') return stageEnd(world);
  return SCREEN_TITLE; // 'start' (and anything unknown) shows the untouched title screen
}
