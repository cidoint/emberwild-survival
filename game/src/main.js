// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between four screens — title, play, paused and game over — and this file is the only place
// that touches the browser: it turns input into the world's command object and each world event
// into a sound. ?seed=N fixes the world so a run is reproducible.

import { STEP } from './config.js';
import { createRandom } from './random.js';
import { createAudio } from './audio.js';
import { createWorld } from './world.js';
import { ACT_CANCEL, ACT_CONFIRM, ACT_CRAFT, ACT_FIRE_TAP, ACT_PAUSE, ACT_USE, createInput } from './input.js';
import { SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, createRenderer } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');

const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();

// Every event tag the world emits maps to a sound; unknown tags are silently ignored.
const SOUNDS = {
  gatherWood: audio.gatherWood,
  gatherStone: audio.gatherStone,
  gatherPlant: audio.gatherPlant,
  swing: audio.swing,
  enemyHit: audio.enemyHit,
  enemyDie: audio.enemyDie,
  hurt: audio.hurt,
  eat: audio.eat,
  craft: audio.craft,
  place: audio.place,
  cook: audio.cook,
  night: audio.night,
  dawn: audio.dawn,
  starve: audio.starve,
  deny: audio.deny,
  death: audio.hurt,
};

function playEvents(events) {
  for (const event of events) {
    const sound = SOUNDS[event];
    if (sound) sound();
  }
}

let screen = SCREEN_TITLE;
let accumulator = 0;
let last = performance.now();

// Screenshot staging (?shot=start|play|end, optionally &seed=N): reach the scene up front and
// freeze it so the operator captures the exact frame, not a live game that keeps advancing.
const shot = params.get('shot');
const shotMode = shot === 'start' || shot === 'play' || shot === 'end';
if (shotMode) {
  screen = stageShot(world, shot);
}

// Screen readers (and anyone watching the page's text) hear the screen changes.
function announce(message) {
  status.textContent = message;
}

function startGame() {
  world.reset();
  accumulator = 0;
  screen = SCREEN_PLAY;
  announce('Playing. Gather by day, build a fire, survive the night.');
}

function endGame() {
  screen = SCREEN_OVER;
  announce(`The gloom took you on day ${world.state.day}.`);
}

const input = createInput(canvas, () => audio.unlock());

/** Build this frame's command object from raw input, folding HUD clicks in first. */
function command(actions, slotKey) {
  const [mx, my] = input.move();
  const [px, py] = input.pointer();
  const aim = renderer.worldFromScreen(px, py);

  let fireTap = (actions & ACT_FIRE_TAP) !== 0;
  let select = slotKey;
  let recipe = -1;

  // A click on the craft panel or the hotbar is UI, not an attack or gather.
  if (fireTap) {
    if (world.state.craftOpen) {
      const hit = renderer.craftAt(px, py);
      if (hit >= 0) {
        recipe = hit;
        fireTap = false;
      }
    } else {
      const hit = renderer.slotAt(px, py);
      if (hit >= 0) {
        select = hit;
        fireTap = false;
      }
    }
  }

  const placing = world.state.placement !== null;
  const cmd = {
    mx,
    my,
    aimX: aim.x,
    aimY: aim.y,
    fire: input.fireHeld(),
    fireTap,
    use: (actions & ACT_USE) !== 0,
    craft: (actions & ACT_CRAFT) !== 0,
    cancel: (actions & ACT_CANCEL) !== 0,
    select,
    recipe,
    place: placing && fireTap,
  };
  if (placing && fireTap) cmd.fireTap = false;
  return cmd;
}

/** Handle the one-shot menu keys and screen transitions, outside the world's own step. */
function handleMenu(actions, fireTap) {
  const confirm = (actions & ACT_CONFIRM) !== 0 || fireTap;
  if (screen === SCREEN_TITLE || screen === SCREEN_OVER) {
    if (confirm) startGame();
    return;
  }
  if (screen === SCREEN_PLAY) {
    if (actions & ACT_PAUSE) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
    return;
  }
  if (screen === SCREEN_PAUSED) {
    if (actions & (ACT_PAUSE | ACT_CONFIRM)) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
  }
}

function step(cmd) {
  const events = world.step(STEP, cmd);
  playEvents(events);
  if (events.includes('death')) endGame();
}

function frame(now) {
  requestAnimationFrame(frame);
  accumulator += Math.min((now - last) / 1000, MAX_FRAME);
  last = now;

  const actions = input.takeActions();
  const slotKey = input.takeSlot();
  const rawFireTap = (actions & ACT_FIRE_TAP) !== 0;

  handleMenu(actions, rawFireTap);

  if (screen === SCREEN_PLAY && !shotMode) {
    const cmd = command(actions, slotKey);
    while (accumulator >= STEP) {
      step(cmd);
      accumulator -= STEP;
      // One-shot intents must not fire again in a second sub-step of a slow frame.
      cmd.fireTap = false;
      cmd.use = false;
      cmd.craft = false;
      cmd.cancel = false;
      cmd.select = -1;
      cmd.recipe = -1;
      cmd.place = false;
      if (world.state.gameOver) break;
    }
  } else {
    accumulator = 0;
  }

  const aim = renderer.worldFromScreen(...input.pointer());
  const ui = {
    aimX: aim.x,
    aimY: aim.y,
    placementValid: world.state.placement !== null && world.placeValidAt(aim.x, aim.y),
  };
  renderer.draw(world.state, screen, ui);
}

// Leaving the tab pauses a running game rather than letting the gloom advance unseen.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === SCREEN_PLAY) {
    screen = SCREEN_PAUSED;
    announce('Paused.');
  }
});

announce(!shotMode || shot === 'start' ? 'EMBERWILD. Press Space or click to begin.' : 'Playing.');
requestAnimationFrame(frame);
