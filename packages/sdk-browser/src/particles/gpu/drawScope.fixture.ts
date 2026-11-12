// The scope the shipped draw program runs in on the processor (`shaderRun`), as a pool alone in its
// arena binds it (`webgpuParticleDraw.ts`): its words, its window its arena's first head, its
// particles its arena's slots from the first.

/**
 * The scope of the one pool whose words are `draw` — its member, first slot and table rows 0 unless
 * given —, its window `window` its arena's first head, `particles` its arena's slots, and the rest
 * of `more` (its arena's `tables`, a sorted pool's list): the scope its vertex stage reads (`vs`).
 */
export function drawScope(
  draw: object,
  particles: readonly unknown[],
  window: object = { first: 0 },
  more: object = {},
) {
  return {
    draw: { member: 0, base: 0, curves: 0, corners: 0, ...draw },
    state: { heads: [window], particles },
    tables: [],
    ...more,
  }
}
