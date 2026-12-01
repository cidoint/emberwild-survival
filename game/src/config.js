// Every tuning number, item, recipe and colour in one place, so the rules (world.js), the
// drawing (render.js) and the boot (main.js) all read the same values. The play view is a fixed
// 1280x720 logical area scaled to the window; the world is a larger plane the camera pans across.

export const STEP = 1 / 60;

/** The fixed logical view, scaled to fit the window. */
export const VIEW = { width: 1280, height: 720 };

/** The world's size in world units. The camera may pan a little past it so the sky shows at the edges. */
export const WORLD = { width: 2600, height: 2000 };

/** How far the camera can go past the world's edge, revealing the parallax sky. */
export const CAM_OVER = 130;

export const PLAYER = {
  radius: 15,
  speed: 190,
  maxHealth: 100,
  maxHunger: 100,
  /** Seconds to drain a full hunger bar (100 points), so about 0.8 points a second. */
  hungerSeconds: 120,
  /** Health lost each second at zero hunger. */
  starveDamage: 5,
  attackCooldown: 0.42,
  /** One gather swing takes this long (the axe is faster). */
  gatherTime: 0.5,
  /** The closest a gather node may be for a click to reach it. */
  gatherReach: 52,
  /** The farthest an enemy may be for a swing to connect. */
  attackRange: 66,
  /** Health restored per second while standing near a lit campfire. */
  fireRegen: 2.5,
};

/** The small inventory: six stacks, at most STACK_MAX of one item each. */
export const SLOTS = 6;
export const STACK_MAX = 9;

/** Every resource the player can hold. `food` is the hunger it restores; `heal` is health. */
export const ITEMS = {
  wood:  { name: 'Wood',    food: 0,  heal: 0, color: '#8a5a2b', tip: 'Fuel and building' },
  stone: { name: 'Stone',   food: 0,  heal: 0, color: '#98a2ad', tip: 'Tools and fires' },
  fiber: { name: 'Fiber',   food: 0,  heal: 0, color: '#7fb069', tip: 'Bindings and walls' },
  berry: { name: 'Berries', food: 14, heal: 0, color: '#e0526d', tip: 'Eat to sate hunger' },
  roast: { name: 'Roast',   food: 34, heal: 5, color: '#d07a3a', tip: 'Cooked: fills and heals' },
};

/** The recipes the craft panel offers, in order (their slot number is their index). */
export const RECIPES = [
  { id: 'axe',      name: 'Stone Axe', cost: { wood: 2, stone: 2 }, kind: 'tool',      desc: 'Chop and fight harder' },
  { id: 'torch',    name: 'Torch',     cost: { wood: 1, fiber: 1 }, kind: 'tool',      desc: 'A light for the dark' },
  { id: 'campfire', name: 'Campfire',  cost: { wood: 3, stone: 2 }, kind: 'structure', desc: 'Warmth that holds the gloom back' },
  { id: 'wall',     name: 'Wall',      cost: { wood: 4, fiber: 2 }, kind: 'structure', desc: 'A barricade the gloom must break' },
];

/** Melee weapons: damage per swing; the axe also gathers in half the time. */
export const WEAPONS = {
  hands: { name: 'Fists', damage: 6,  gatherSpeed: 1.0 },
  axe:   { name: 'Stone Axe', damage: 20, gatherSpeed: 2.0 },
};

/** The world's gather nodes: how many units each holds, how long one unit takes to regrow. */
export const RESOURCES = {
  tree:  { name: 'Tree',  item: 'wood',  amount: 4, regrow: 55, radius: 24 },
  rock:  { name: 'Rock',  item: 'stone', amount: 3, regrow: 45, radius: 18 },
  berry: { name: 'Berry bush', item: 'berry', amount: 3, regrow: 32, radius: 16 },
  fiber: { name: 'Grass', item: 'fiber', amount: 2, regrow: 26, radius: 12 },
};

/** How many of each node the world scatters. */
export const NODE_COUNTS = { tree: 34, rock: 26, berry: 22, fiber: 20 };

/** Structures the player places. `radius` is collision and `hp` is how much the gloom must chew through. */
export const STRUCTURES = {
  campfire: { name: 'Campfire', radius: 16, hp: Infinity, solid: false },
  wall:     { name: 'Wall',     radius: 20, hp: 60,       solid: true },
};

/** The nightly threat. */
export const GLOOMLING = {
  radius: 13,
  maxHealth: 34,
  speed: 96,
  damage: 9,
  attackCooldown: 0.9,
  attackRange: 34,
};

export const MAX_ENEMIES = 7;

/** How far a campfire and a torch push the gloom back (and how bright they are). */
export const LIGHT = {
  torchRadius: 135,
  fireRadius: 200,
  /** The closest the gloom will come to a light, however hard it pushes. */
  minGap: 46,
};

/** How near a lit campfire you must stand to cook berries with E. */
export const COOK_RADIUS = 56;

/** One full day/night cycle in seconds; phase edges are fractions of the cycle. */
export const DAY_LENGTH = 96;
export const PHASES = { day: 0.0, dusk: 0.42, night: 0.5, dawn: 0.92 };

export const PALETTE = {
  backdrop: '#060911',
  grass: '#4f7d3a',
  grassDark: '#426a31',
  soil: '#5b4327',
  wall: '#6e4a24',
  wallDark: '#543817',
  fire: '#ff9d3a',
  fireCore: '#ffd98a',
  gloom: '#241b33',
  gloomEyes: '#ff5a4d',
  player: '#e8c86a',
  playerCloak: '#3f5e4f',
  wood: '#8a5a2b',
  stone: '#98a2ad',
  text: '#eef1f5',
  muted: '#aab3c0',
  hud: '#0c111c',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
