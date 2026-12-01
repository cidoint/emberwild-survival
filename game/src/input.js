// Keyboard and pointer input, kept deliberately low-level: it reports held movement keys, the
// pointer's position on the canvas, and one-shot presses as bit flags. The game loop reads it
// each frame and turns it into a command object for the world, so the world stays browser-free.
//
// Keys: WASD/arrows move, mouse aims, left click attacks or gathers, E eats/cooks, C opens the
// craft panel, 1-6 select inventory, Esc cancels placement.

export const ACT_MOVE = 1;
export const ACT_FIRE = 2;
export const ACT_FIRE_TAP = 4;
export const ACT_USE = 8;
export const ACT_CRAFT = 16;
export const ACT_CANCEL = 32;
export const ACT_CONFIRM = 64;
export const ACT_PAUSE = 128;

const MOVE_KEYS = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};
const USE_KEYS = new Set(['KeyE', 'KeyF']);
const CRAFT_KEYS = new Set(['KeyC', 'KeyB']);
const CANCEL_KEYS = new Set(['Escape', 'KeyQ']);
const CONFIRM_KEYS = new Set(['Space', 'Enter']);
const PAUSE_KEYS = new Set(['KeyP']);
const SLOT_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'];

export function createInput(canvas, onGesture) {
  const held = new Set();
  let actions = 0;
  let fireDown = false;
  let pointerX = 0;
  let pointerY = 0;
  let slotPressed = -1;

  function gesture() {
    if (onGesture) onGesture();
  }

  window.addEventListener('keydown', (event) => {
    gesture();
    const handled =
      MOVE_KEYS[event.code] || USE_KEYS.has(event.code) || CRAFT_KEYS.has(event.code) ||
      CANCEL_KEYS.has(event.code) || CONFIRM_KEYS.has(event.code) || PAUSE_KEYS.has(event.code) ||
      SLOT_KEYS.includes(event.code);
    if (handled) {
      if (!event.repeat) {
        if (USE_KEYS.has(event.code)) actions |= ACT_USE;
        else if (CRAFT_KEYS.has(event.code)) actions |= ACT_CRAFT;
        else if (CANCEL_KEYS.has(event.code)) actions |= ACT_CANCEL;
        else if (CONFIRM_KEYS.has(event.code)) actions |= ACT_CONFIRM;
        else if (PAUSE_KEYS.has(event.code)) actions |= ACT_PAUSE;
        else {
          const index = SLOT_KEYS.indexOf(event.code);
          if (index >= 0) slotPressed = index;
        }
      }
      if (MOVE_KEYS[event.code]) held.add(event.code);
      event.preventDefault();
    }
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
  });

  window.addEventListener('blur', () => {
    held.clear();
    fireDown = false;
  });

  function pointer(event) {
    gesture();
    pointerX = event.clientX;
    pointerY = event.clientY;
  }

  canvas.addEventListener('pointermove', pointer);
  canvas.addEventListener('pointerdown', (event) => {
    gesture();
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (event.button === 0) {
      fireDown = true;
      actions |= ACT_FIRE_TAP;
    } else if (event.button === 2) {
      actions |= ACT_CANCEL;
    }
    event.preventDefault();
  });
  window.addEventListener('pointerup', (event) => {
    if (event.button === 0) fireDown = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    /** The movement axes from held keys: [-1..1, -1..1], zero when nothing held. */
    move() {
      let x = 0;
      let y = 0;
      for (const code of held) {
        const axis = MOVE_KEYS[code];
        if (!axis) continue;
        x += axis[0];
        y += axis[1];
      }
      const length = Math.hypot(x, y) || 1;
      return [x / length, y / length];
    },
    /** The pointer's position in CSS pixels (the loop converts it to world coordinates). */
    pointer() {
      return [pointerX, pointerY];
    },
    /** Whether the attack/gather button is held. */
    fireHeld() {
      return fireDown;
    },
    /** The one-shot presses since the last call, as ACT_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** A hotbar slot key pressed this frame, or -1. */
    takeSlot() {
      const index = slotPressed;
      slotPressed = -1;
      return index;
    },
  };
}
