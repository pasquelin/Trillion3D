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

/** The answers a frame waits for: the device's (`../machine/deviceAnswers.ts`) — `asked` its asks
 *  ever made — and the page's, files and workers (`../../kit/answers.ts`). */
export type Owed = {
  owed(): number
  asked?(): number
}

/**
 * Before a frame. A deterministic play's (`fixed`, a fixed time step, not fed) waits for the
 * device's answers and the page's in rounds until one asked nothing more — a decoded cell asking a
 * program, a landed read a map, a program's answer a file —, its workers as long as its reads: the
 * same frame sees the same answers on every play. A timed play waits for the page's answers alone,
 * its device answering in its own time, as a browser's does: a program compiled aside still holds
 * frames, a readback still lands frames late (#1598).
 */
export async function settleBefore(
  device: Owed,
  fixed: boolean,
  page: { settle(whole: boolean): Promise<unknown>; activity(): number },
  answers: (owed: Owed) => Promise<void>,
) {
  if (!fixed) return void (await page.settle(false))
  for (;;) {
    const before = page.activity() + (device.asked?.() ?? 0)
    await answers(device)
    await page.settle(true)
    if (device.owed() === 0 && page.activity() + (device.asked?.() ?? 0) === before) return
  }
}
