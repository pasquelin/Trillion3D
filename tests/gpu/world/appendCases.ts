// What the append-in-place proofs share on the test side: each case of a page is proved by running
// its method on Dawn, the added meshes appearing, the session never opened again, and the image
// the one of a world opened on all of them: the same bits, within the 8-bit steps a proof's path
// bounds (`step`), or within the bounds of the noise its feedback leaves (`assertApart`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import type { ReferenceDiff } from '../../../bench/runner/references/imageDiff.ts'
import {
  runPageProof,
  assertSoundProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

interface AppendResult extends PageProofResult {
  before?: string
  after?: string
  sessions?: number[]
  apart?: Apart
}

/** How alike a joined session's image must be to the fresh open's, as the reference's automation
 *  compares a screenshot to its own (a tolerance, not bit for bit) and the house holds a technique to
 *  a named reference image (CONTRIBUTING.md, "Image and fidelity", class 2): the screen probes' and
 *  the reflections' screen traces read the previous lit image (`litImage.ts`), so the image a session
 *  settles on is the fixed point of a stochastic feedback — the lit image traced into the next one —,
 *  and the histories that blend it (exponential averages in the reference's short formats) come to
 *  rest on values their own past chose: a noise of a step or two over the image, a few traced pixels
 *  farther, zero on average. Bounded: the house measures (`referenceDiff`) — the 99.9th percentile of
 *  the channel errors within the reference's lowest tolerance on one pixel (16 levels,
 *  `EComparisonTolerance::Low`), their mean within half a step, the mean LDR-FLIP within a
 *  hundredth —, which a structure drawn otherwise over the image raises; the mean shift of each
 *  channel, which a light, a shadow or an exposure left from before moves; and the windows of
 *  `windowShifts`, which a cell, a shadow, a light or a level of detail drawn otherwise in one place
 *  moves and the whole image's measures dilute: their shift within a quarter of that tolerance, their
 *  error within half of it. Measured over the cases: the noise reaches a percentile of 6, a mean of
 *  0.23 and a FLIP of 0.006 (a crowd), a window shift of 3.1 and error of 4.3; a cell drawn otherwise,
 *  a percentile of 13, a FLIP of 0.013 and windows of 11.9; a ball drawn at a coarser level, windows
 *  of 18. */
const P999_ERROR = 16,
  MEAN_ERROR = 0.5,
  FLIP_ERROR = 0.01,
  NO_SHIFT = 0.1,
  WINDOW_SHIFT = 4,
  WINDOW_ERROR = 8

/** How far apart two worlds' images lie (`apartOf`): the house measures against the fresh open's,
 *  the mean shift of each channel and the largest shift and error of a window. */
export type Apart = {
  diff: ReferenceDiff
  shift: number[]
  window: { shift: number; error: number }
}

/** The joined world's image is the fresh open's, within the bounds of the noise its feedback leaves:
 *  every one of them, the shift too, however close each pixel lies. */
export function assertApart(apart: Apart | undefined) {
  assert.ok(apart, 'the images were compared')
  const { diff, shift, window } = apart
  assert.ok(diff && 'pixels' in diff, `the images compare: ${JSON.stringify(diff)}`)
  const said = `a channel lies ${diff.maxChannel} steps from the fresh open’s (${diff.pixels} pixels apart), mean ${diff.meanChannel.toFixed(3)}, 99.9th percentile ${diff.p999Channel}, FLIP ${diff.flipMean.toFixed(4)}, shift ${shift.map((s) => s.toFixed(3))}, window shift ${window.shift.toFixed(2)} and error ${window.error.toFixed(2)}`
  assert.ok(
    diff.p999Channel <= P999_ERROR && diff.meanChannel <= MEAN_ERROR && diff.flipMean <= FLIP_ERROR,
    `not the same image: ${said}`,
  )
  assert.ok(
    shift.every((s) => Math.abs(s) <= NO_SHIFT),
    `the image shifted: ${said}`,
  )
  assert.ok(
    window.shift <= WINDOW_SHIFT && window.error <= WINDOW_ERROR,
    `a part of the image moved: ${said}`,
  )
}

/** Registers a test for each `[name, method]` of the page `file` (beside the caller), proved under
 *  the global name `global`: the image the fresh open's, within the bounds of the noise its feedback
 *  leaves (`assertApart`). */
export function appendCases(
  file: string,
  global: string,
  cases: readonly (readonly [string, string])[],
) {
  const page = resolve(import.meta.dirname, file)
  for (const [name, method] of cases)
    test(`${name} joins the session in place and draws as a fresh open`, async () => {
      const result = (await runPageProof(page, global, method)) as AppendResult
      assertSoundProof(result)
      assert.notEqual(result.after, result.before, 'the added meshes appeared')
      assert.deepEqual(result.sessions, [1, 1], 'the session was never opened again')
      assertApart(result.apart)
    })
}
