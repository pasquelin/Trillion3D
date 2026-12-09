// What the tests of the world's device (`device.test.ts`, `sharedDevice.test.ts`) run its holder on.
import assert from 'node:assert/strict'
import type { DeviceClock } from './device.ts'

/** A clock whose waits end at once, each recorded; `at.now` the time it reads. */
export function instantClock() {
  const at = { now: 0 },
    waits: number[] = []
  const clock: DeviceClock = { now: () => at.now, wait: async (ms) => void waits.push(ms) }
  return { clock, waits, at }
}

/** Lets the promises and the timers a loss starts settle (the reopen waits a timer), until
 *  `until`; refused past fifty turns, never passed on silently. */
export async function settle(until: () => boolean) {
  for (let turn = 0; !until(); turn++) {
    if (turn === 50) assert.fail(`settled within 50 turns: ${until}`)
    await new Promise((r) => setTimeout(r, 1))
  }
}
