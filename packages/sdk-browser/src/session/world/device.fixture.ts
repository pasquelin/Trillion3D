// What the tests of the world's device (`device.test.ts`, `sharedDevice.test.ts`) run its holder on.
import type { DeviceClock } from './device.ts'

/** A clock whose waits end at once, each recorded; `at.now` the time it reads. */
export function instantClock() {
  const at = { now: 0 },
    waits: number[] = []
  const clock: DeviceClock = { now: () => at.now, wait: async (ms) => void waits.push(ms) }
  return { clock, waits, at }
}

/** Lets the promises and the timers a loss starts settle (the reopen waits a timer), until
 *  `until`. */
export async function settle(until: () => boolean) {
  for (let turn = 0; turn < 50 && !until(); turn++) await new Promise((r) => setTimeout(r, 1))
}
