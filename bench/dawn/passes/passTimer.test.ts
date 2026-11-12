// The pass timer reads a frame's stamps against what its window read back before: the ring hands a
// window out every other frame, so a slot the frame did not write holds the stamps of the frame
// before last, and none of them is the frame's own. Each window's first frame reads every stamp.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installGpuGlobals } from '../../../tests/kit/fakeDevice/globals.ts'
import type { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { createPassTimer } from './passTimer.ts'

installGpuGlobals()
const ns = (ms: number) => BigInt(Math.round(ms * 1e6))

/** A timer on a device whose GPU writes what each frame says: `frame` times passes, each with a
 *  call, stamped `[begin, end]` ms, or `null` where the GPU wrote nothing — its slot keeps what it
 *  held, zero at first. */
function timedDevice() {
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
    const read = (await timer.close())!
    return [read.unionMs, read.passes.map(({ label, state, dropped }) => [label, state, dropped])]
  }
  return frame
}

test('a slot the frame before last stamped and this frame did not is a lost timer, out of the union', async () => {
  const frame = timedDevice()
  // Each window's first frame: every stamp the GPU wrote is the frame's.
  assert.deepEqual(await frame([['shadow', [2000, 2003]]]), [3, [['shadow', 'ok', null]]])
  assert.deepEqual(await frame([['shadow', [2020, 2024]]]), [4, [['shadow', 'ok', null]]])
  // The first window again: the blur's slot still holds the shadow's stamps of two frames back.
  assert.deepEqual(
    await frame([
      ['blur', null],
      ['shadow', [2040, 2045]],
    ]),
    [
      5,
      [
        ['blur', 'lost', 'no-stamp'],
        ['shadow', 'ok', null],
      ],
    ],
  )
})

test('a frame the GPU stamped nothing of, or that timed nothing, keeps its window’s floor', async () => {
  const frame = timedDevice()
  await frame([
    ['shadow', [2000, 2003]],
    ['blur', [2005, 2010]],
  ])
  await frame([])
  // Its one slot holds the shadow's stamps of two frames back, below what the window read then.
  assert.deepEqual(await frame([['shadow', null]]), [0, [['shadow', 'lost', 'no-stamp']]])
  await frame([])
  // The blur's slot was not read since the first frame: still none of this one's.
  assert.deepEqual(
    await frame([
      ['shadow', [2100, 2104]],
      ['blur', null],
    ]),
    [
      4,
      [
        ['shadow', 'ok', null],
        ['blur', 'lost', 'no-stamp'],
      ],
    ],
  )
})
