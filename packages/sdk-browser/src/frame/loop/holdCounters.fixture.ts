import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { HOLD_SIGNATURE_VALUES, sampleWebgpuFrame } from './signature.ts'

/** The counters a held frame rewrites (`recordHeldFrameWork`), in the signature's own names. */
const COUNTERS = ['gpuDrawCalls', 'blendDrawCalls'] as const

/** The slot of the signature each of `COUNTERS` stands in, read off a sample of the signature's own function over distinct counters: the one place the layout is written stays the signature's. */
const SIGNATURE_SLOT = (() => {
  const run = Object.fromEntries(COUNTERS.map((counter, k) => [counter, 1000 + k]))
  const probe = {
    run: { gpuSelection: undefined, ...run },
    layout: { packedPages: [], clusters: { infoEpoch: 0, touchRevision: () => 0 } },
  } as unknown as Parameters<typeof sampleWebgpuFrame>[0]
  const into = new Float64Array(HOLD_SIGNATURE_VALUES)
  sampleWebgpuFrame(probe, into)
  return Object.fromEntries(
    COUNTERS.map((counter, k) => {
      const slot = into.indexOf(1000 + k)
      assert.ok(slot >= 0, `${counter} stands in the signature`)
      return [counter, slot]
    }),
  ) as Record<(typeof COUNTERS)[number], number>
})()

/** `rt`'s counters given back as the frames before the image drew them: a held frame wrote its own
 *  (`recordHeldFrameWork`), which the signature would read as another image. */
export function countersOfDrawnImage(rt: WebgpuPagesRuntime) {
  const { sample } = rt.run.gate.hold
  for (const counter of COUNTERS) rt.run[counter] = sample[SIGNATURE_SLOT[counter]]
}
