// What the tests of the world's device (`device.test.ts`, `sharedDevice.test.ts`) run its holder on.
import assert from 'node:assert/strict'
import { holdWorldDevice, type DeviceClock } from './device.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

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

/** `n` devices granted in turn, how many were asked, and the engine's holder over them on a clock
 *  whose waits end at once (`clock.waits` the waits asked). */
export function engineDevices(n: number) {
  const devices = Array.from({ length: n }, () => fakeDevice())
  const asked = { count: 0 },
    { clock, waits, at } = instantClock()
  const probe = async () => {
    const granted = devices[asked.count++]
    if (!granted) throw new Error('WEBGPU_UNAVAILABLE: none granted again')
    return granted.device as unknown as GPUDevice
  }
  const hold = (told: (lostAt: number) => void) => holdWorldDevice(told, probe, clock)
  return { devices, asked, at, waits, hold }
}

/** Whether the `index`-th device of `devices` was given back. */
export const givenBack = (devices: ReturnType<typeof engineDevices>['devices'], index: number) =>
  devices[index].destroyed.includes(devices[index].device)
