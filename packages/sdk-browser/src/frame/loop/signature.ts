import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** Number of values in the frame signature; see `sampleWebgpuFrame`. */
export const HOLD_SIGNATURE_VALUES = 7

/** Where the counters a held frame rewrites (`recordHeldFrameWork`) stand in the signature. */
const SIGNATURE_SLOT = {
  gpuDrawCalls: 5,
  blendDrawCalls: 6,
} as const

/**
 * What decides the pixels of a frame, in seven numbers: the clusters' records, the pages resident
 * and the draws they feed — one indirect draw a pass and material, whatever the
 * verdicts, the cut's post pass left out (`postDrawCalls`): one occlusion pass or two draw one image.
 *
 * Two consecutive frames whose three revisions and these numbers match draw the same image. That
 * covers states that converge without being written — pages landing or leaving after a cut read
 * back a few frames late — without keeping a list of them.
 *
 * The culling verdicts are left out, and everything summed from them: the frustum and occlusion
 * tests are conservative, yet under the antialiasing jitter they wander from one phase to the next
 * with the image unchanged, and with them the rejections, the finest level drawn (`lodLevel`, a
 * maximum over the clusters the frustum keeps), the triangles drawn and blended (`totalsWgsl.ts`)
 * and the cut's lists — the pages it asks placement by placement, their count
 * (`visible`) and age (`cutEpoch`). What a still cut asks is waited for apart (`cutPending`,
 * `residencyBusy`).
 */
export function sampleWebgpuFrame(rt: WebgpuPagesRuntime, into: Float64Array) {
  const { run, layout } = rt,
    { clusters } = layout
  into[0] = clusters.infoEpoch
  into[1] = clusters.touchRevision()
  into[2] = layout.packedPages.length
  into[3] = run.gpuSelection?.visibleCap ?? 0
  into[4] = run.pageArrayEpoch
  // The slots drawn, once each: a cut in two passes draws them again in its post pass (`postDrawCalls`), a cut in one pass — a still
  // view's at rest (`../render/cutRest.ts`) — in its first alone, the same image.
  into[SIGNATURE_SLOT.gpuDrawCalls] = run.gpuDrawCalls - run.postDrawCalls
  into[SIGNATURE_SLOT.blendDrawCalls] = run.blendDrawCalls
}
