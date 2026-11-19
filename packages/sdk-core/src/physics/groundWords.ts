/** The words of a wheel's ground, as `readGroundMatter` (`./ground/groundMatter.ts`) reads them: the
 *  engine id of the body it touches (`NO_INDEX`: none) and the rank of the terrain material under it
 *  (−1 for none, a body that is no height field's), which its reader writes from the step's tyre
 *  words; then the shares of a tyre's rubber and print the ground keeps, which `readGroundMatter`
 *  writes. The core reads their layout alone (the tyre marks' tracks, `markStore.ts`), never the
 *  reader. */
export const GROUND = { body: 0, rank: 1, rubber: 2, print: 3 } as const
/** Words of a wheel's ground (`GROUND`). */
export const GROUND_WORDS = 4
