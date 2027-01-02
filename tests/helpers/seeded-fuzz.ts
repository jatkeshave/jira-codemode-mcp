/**
 * Deterministic PRNG (Mulberry32) for reproducible property-based and fuzz tests
 * when external packages such as fast-check are intentionally not installed.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function randomInt(rng: () => number, min: number, maxInclusive: number): number {
  return min + Math.floor(rng() * (maxInclusive - min + 1));
}

export function pickOne<T>(rng: () => number, items: readonly T[]): T {
  const index = Math.floor(rng() * items.length);
  const item = items[index];
  if (item === undefined) {
    throw new Error("Cannot pick from empty array");
  }
  return item;
}

export function randomString(
  rng: () => number,
  alphabet: string,
  minLength: number,
  maxLength: number,
): string {
  const length = randomInt(rng, minLength, maxLength);
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += alphabet[Math.floor(rng() * alphabet.length)] ?? "";
  }
  return out;
}
