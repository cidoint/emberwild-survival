// A small seeded random number generator (mulberry32) with the helpers the world generator
// needs. The same seed gives the same world, so ?seed=N makes a run reproducible.
export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A float in [min, max). */
export function range(random, min, max) {
  return min + random() * (max - min);
}

/** An integer in [min, max] inclusive. */
export function int(random, min, max) {
  return Math.floor(min + random() * (max - min + 1));
}

/** One of the given values, picked uniformly. */
export function pick(random, values) {
  return values[Math.floor(random() * values.length)];
}
