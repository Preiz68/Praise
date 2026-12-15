function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seed: string): () => number {
  let state = hashSeed(seed) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Returns a Fisher-Yates shuffled copy of `items`.
 * When `seed` is provided, the permutation is deterministic for that seed.
 */
export function shuffleArray<T>(items: readonly T[], seed?: string): T[] {
  const copy = [...items];
  const nextRandom = seed ? createSeededRng(seed) : Math.random;
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/**
 * Shuffles MCQ options and normalizes display_order & option_label (A, B, C, ...)
 * to match their new positions while preserving each option's `id` for grading.
 */
export function shuffleMcqOptions<
  T extends { option_label: string; display_order: number },
>(options: readonly T[], seed?: string): T[] {
  const shuffled = shuffleArray(options, seed);
  return shuffled.map((opt, idx) => ({
    ...opt,
    option_label: idx < 26 ? String.fromCharCode(65 + idx) : String(idx + 1),
    display_order: idx + 1,
  }));
}
