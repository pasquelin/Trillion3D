import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { HOLD_SIGNATURE_VALUES, sampleWebgpuFrame } from './signature.ts'

/** The counters a held frame rewrites (`recordHeldFrameWork`), in the signature's own names. */
const COUNTERS = ['gpuDrawCalls', 'blendDrawCalls'] as const

/** The slot of the signature each of `COUNTERS` stands in, read off a sample of the signature's own function over distinct counters, no
 *  draw of the cut's post pass (`postDrawCalls`, which the signature takes off the draws): the one place the layout is written stays the
 *  signature's. */
const SIGNATURE_SLOT = (() => {
  const run = {
    postDrawCalls: 0,
    ...Object.fromEntries(COUNTERS.map((counter, k) => [counter, 1000 + k])),
  }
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
 *  (`recordHeldFrameWork`), which the signature would read as another image. The signature keeps the draws less the post pass's, so
 *  they come back as the draws of a cut in one pass, none in a post pass. */
export function countersOfDrawnImage(rt: WebgpuPagesRuntime) {
  const { sample } = rt.run.gate.hold
  rt.run.postDrawCalls = 0
  for (const counter of COUNTERS) rt.run[counter] = sample[SIGNATURE_SLOT[counter]]
}
