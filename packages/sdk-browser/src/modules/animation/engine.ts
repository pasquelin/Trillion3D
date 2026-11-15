/**
 * The animation's light door to the rest of the engine, in the browser: a world's animation, which
 * its module runs and stops (`createWorldAnimation`), what the world's step advances of it
 * (`advanceAnimation`), whether the world of a scene advances its mixers (`animatesIn`, which a
 * ragdoll's get-up reads), and whether its frames wait for the mixers' rich update
 * (`waitsForRich`); a world holds the ask of that update for the mixers under its scene while its
 * animation is off. What it reaches is in the base download already: the mixers, the sequences'
 * hook and the banks' clocks; the graph and the cinematics load behind the code families
 * (`check:module-borders`).
 */
export {
  advanceAnimation,
  animatesIn,
  createWorldAnimation,
  waitsForRich,
  type AnimationRuns,
  type WorldAnimation,
} from './worldAnimation.ts'
