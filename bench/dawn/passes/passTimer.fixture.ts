// Shared setup of the pass timer's tests: a timer on a fake device, and one on a device whose GPU writes what each frame says.
import { fakeDevice } from '../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stamp } from '../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { installGpuGlobals } from '../../../tests/kit/fakeDevice/globals.ts'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { createPassTimer } from './passTimer.ts'

installGpuGlobals()
export const ns = (ms: number) => BigInt(Math.round(ms * 1e6))

/** Timestamps of one query set (`passTimer.ts`). */
export const SET_SLOTS = 4096

/** Lays `ns` in a window's slots from its first, each in its query set, the rest holding what they
 *  held (`stamp`). */
export const lay = (window: { sets: GPUQuerySet[] }, ns: readonly bigint[]) => {
  for (let first = 0; first < ns.length; first += SET_SLOTS)
    stamp(window.sets[first / SET_SLOTS]!, 0, ns.slice(first, first + SET_SLOTS))
}

/** A timer on the kit's device with timestamp queries. `frame(work, ...ms)` opens the next window
 *  of the ring (two, taken in turn), wraps a compute pass for each of `work` — the direct
 *  dispatches encoded in it, or `'indirect'` one indirect dispatch alone —, lays `ms` (the device's
 *  clock) in the window's slots from its first, the rest holding what they held, and closes it: the
 *  timer's own resolve and copy carry them (`lay`). */
export function timed() {
  const made = fakeDevice({ features: ['timestamp-query'] })
  const { device } = made
  const timer = createPassTimer((work) => work())
  const frame = async (work: readonly (number | 'indirect')[], ...ms: number[]) => {
    const window = timer.open(device)
    work.forEach((encoded, k) => {
      const pass = {}
      timer.wrap('compute', { label: `p${k}` }, 'frame')
      timer.watch(pass, true)
      const record = timer.recordOf(pass)!
      if (encoded === 'indirect') record.indirect = 1
      else record.calls = encoded
    })
    lay(
      window,
      ms.map((at) => BigInt(at) * 1_000_000n),
    )
    return (await timer.close())!
  }
  return { device, made, timer, frame }
}

/** A timer on a device whose GPU writes what each frame says: `frame` times passes, each with a
 *  call, stamped `[begin, end]` ms, or `null` where the GPU wrote nothing — its slot keeps what it
 *  held, zero at first. */
export function timedDevice() {
  /** Each window's slots, by its resolved buffer, as the GPU left them. */
  const slots = new Map<unknown, bigint[]>()
  const device = {
    createQuerySet: () => ({}),
    createBuffer: () => ({}),
    createCommandEncoder: () => ({ resolveQuerySet() {}, finish: () => ({}) }),
    queue: { submit() {} },
  } as unknown as GPUDevice
  const read = (async (_on: GPUDevice, from: GPUBuffer, bytes: number) =>
    new Uint32Array(
      BigInt64Array.from(slots.get(from)!.slice(0, bytes / 8)).buffer,
    )) as typeof readGpuBuffer
  const timer = createPassTimer((work) => work(), read)
  const frame = async (passes: [label: string, stamps: [number, number] | null][]) => {
    const window = timer.open(device)
    const held = slots.get(window.resolved) ?? []
    slots.set(window.resolved, held)
    passes.forEach(([label, stamps], k) => {
      const pass = {}
      timer.wrap('compute', { label }, '')
      timer.watch(pass, true)
      timer.recordOf(pass)!.calls = 1
      held[2 * k] = stamps ? ns(stamps[0]) : (held[2 * k] ?? 0n)
      held[2 * k + 1] = stamps ? ns(stamps[1]) : (held[2 * k + 1] ?? 0n)
    })
    const gpu = (await timer.close())!
    return [gpu.unionMs, gpu.passes.map(({ label, state, dropped }) => [label, state, dropped])]
  }
  return frame
}
