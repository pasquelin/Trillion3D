// A world on a fixed time step lives its step at every frame, whatever the display's timestamps
// (`WorldOptions.fixedTimeStep`, the deterministic mode a ghost run asks): where the bench's clock
// stands — a loading, a still view —, the world's own clock is paused for those frames, so its time
// stands as the frozen timestamps make a world on the display's clock stand (#1598). The bench gives
// back only a pause it made: one the page made stays the page's.

/** A world as the bench stands it: its clock's pause. */
type Clocked = { clock: { paused: boolean } }

/** The worlds whose clock the bench paused. */
const paused = new WeakSet<object>()

/** Pauses `world`'s clock while `frozen` where the page has not, and runs it again once not. */
export function standWorld(world: Clocked, frozen: boolean) {
  if (frozen && !world.clock.paused) {
    world.clock.paused = true
    paused.add(world)
  } else if (!frozen && paused.delete(world)) world.clock.paused = false
}

/** Whether the run plays its worlds on a fixed time step (`BENCH_FIXED_STEP_MS`, set by `openPlay`
 *  for a ghost run): only such a world lives time at a frozen timestamp. */
export const fixedStep = (env: NodeJS.ProcessEnv = process.env) => !!env.BENCH_FIXED_STEP_MS
