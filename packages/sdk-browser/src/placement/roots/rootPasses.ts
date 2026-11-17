/**
 * WHAT A SESSION WRITES OF ITS ROOTS ON THE GPU BEFORE EVERY CUT (`RootsOnGpu`,
 * `../../geometry/dag/runtime/runtime.ts`): the worlds the host moved, sent (`rootWorlds.ts`); the composition's
 * passes, a composed world multiplied once (`../compose/gpuComposeEncode.ts`), and the moved roots' world
 * boxes and stretches (`rootBoxes.ts`), in one compute pass whose command buffer is submitted at
 * once, timed with the image it goes before; then the tree's leaves, in the refit's
 * (`../tree/treeLeaves.ts`), which follows. Each reads what the one before it wrote — a dispatch sees the
 * storage an earlier one of its pass wrote, the queue's order the rest —: the CPU never waits on
 * the GPU, and no pass composes a world again. The cut, and the decode of the visible clusters
 * after it, read every word of them.
 */
import type { RootsOnGpu } from '../../geometry/dag/runtime/runtimeOps.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { COMPOSE_ROOTS_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { encodeComposedRoots } from '../compose/gpuComposeEncode.ts'
import { composedRoot } from '../compose/gpuComposeState.ts'
import { encodeRootBoxes, rootBoxesKernel } from './rootBoxes.ts'
import { sendRootWorlds } from './rootWorlds.ts'
import { startTreeKernels, treeLeaves } from '../tree/treeLeaves.ts'
import { abandonPart, createImagePart, submitPart } from '../../frame/render/encoder.ts'
import { programSwapped } from '../../lighting/deferred/compileLedger.ts'

/**
 * Runtime `rt`'s roots' one compute pass, held with its root worlds (`RootWorlds.pass`), made once:
 * opened by the first pass that runs, its command buffer made then — a frame where nothing moved
 * since the last time makes none —, a part of the image it goes before, timed with it
 * (`createImagePart`): timed whenever the frame's encoder is held, a waiting selection's too (it
 * holds its own as the frame's while its cut encodes), plain otherwise. Submitted at once, never in
 * the frame's command buffer: a second cut of the frame rewrites the passes' parameters, and an
 * image dropped would drop the roots it took. A part the queue refuses cancels the timer image it
 * joined (`submitPart`); one the queue took stays in it, and the cut's send closes the image
 * (`dispatchWaitingSelection`).
 */
function rootsPassOf(rt: WebgpuPagesRuntime) {
  return (rt.rootWorlds!.pass ??= {
    open: new LazyComputePass(COMPOSE_ROOTS_PASS),
    // Timed with the image when the frame's encoder is held; otherwise plain.
    encoder: () =>
      createImagePart(rt, rt.gpu.device!, !!rt.timing.frameEncoder, 'Trillion3D roots'),
  })
}

/** Runtime `rt`'s roots brought level on the GPU — the composition's passes first —, their
 *  stretches into `frames`, the frame words of the cut they go before. */
function writeRoots(rt: WebgpuPagesRuntime, frames: GPUTextureView) {
  const device = rt.gpu.device
  if (!device || rt.run.lost) return
  sendRootWorlds(rt, device)
  const held = rootsPassOf(rt)
  let made: GPUCommandEncoder | undefined
  const open = held.open.begin(() => (made = held.encoder()))
  let encoder: GPUCommandEncoder | undefined
  try {
    const composed = encodeComposedRoots(rt, device, open)
    encodeRootBoxes(rt, device, open, composed, frames)
    encoder = open.end()
  } catch (error) {
    // An encode or an end that threw leaves the pass open on a command buffer no one submits: the pass ends and the encoder is dropped, even if the end or the drop throws (said here, the first error stays the one thrown), or it would stay open and hold every resource retired meanwhile.
    try {
      open.end()
    } catch (endError) {
      rt.diag.diagnosticFailure('roots-pass-end-failed', endError)
    }
    try {
      if (made) abandonPart(rt, made)
    } catch (abandonError) {
      rt.diag.diagnosticFailure('roots-pass-abandon-failed', abandonError)
    }
    throw error
  }
  if (encoder) submitPart(rt, device, encoder)
}

/** The roots on the GPU of runtime `rt`, as every cut of its session writes them first. */
export const rootsOnGpu = (rt: WebgpuPagesRuntime): RootsOnGpu => ({
  roots: (frames) => writeRoots(rt, frames.view),
  composed: (w) => composedRoot(rt, w),
  leaves: treeLeaves(rt),
})

/** Whether runtime `rt`'s roots' passes run: once there is a root, or a cut made for the first
 *  (`GrowthInFlight.spare`). */
const rootsRun = (rt: WebgpuPagesRuntime) => !!rt.layout.selectionRoots.length || !!rt.growth?.spare

/** Whether the root boxes pass's kernel is compiled, swapped in where it is not (`programSwapped`):
 *  asked for the session's first image, which waits for it; started after it, no frame held, a
 *  page's read waiting for it and its landing telling the session's gate. A cut is adopted over
 *  roots once it landed (`../webgpuGrownCut.ts`, `adoptable`): the roots it would derive no box nor
 *  stretch for are not drawn meanwhile, the image drawn without them. */
export const rootBoxesLanded = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  programSwapped(device, rootBoxesKernel(device), rt.run.gate)

/** At a frame's entry (`../../frame/loop/framePipelines.ts`), the kernel the roots' passes bind,
 *  swapped in (`rootBoxesLanded`): the root boxes pass, once they run — started ahead in every
 *  session, as the tree's kernels are (`startRootPasses`). */
export function askRootPasses(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rootsRun(rt)) rootBoxesLanded(rt, device)
}

/** Starts, with what no frame waits for (`startProgramsAhead`), after every program the first image
 *  binds:
 *  - the root boxes pass's kernel, in every session. One whose roots run asked it at prepare, the
 *    first image waiting (`askRootPasses`); one opened on no root and no cut kept for its first
 *    roots — the device refused that cut's room (`../../frame/prepare/cut.ts`) — takes its first
 *    roots into a cut made beside after its first image, whose adoption finds it made, or waits
 *    for its landing, no frame held (`rootBoxesLanded`);
 *  - the kernels of the tree the cut — that one made for the first roots included — follows, or
 *    keeps asleep in its room, and of the tree of a cut made beside it, landed and not adopted yet
 *    (`GrowthInFlight.ready`): their leaves' and their refit's, of their width now. A tree fits once
 *    both landed and keeps its open boxes meanwhile: a tree that wakes, whose leaves widen in place
 *    as a placement takes an assembly's group (`writeRootParentWords`) at whatever frame the world's
 *    quiet window lands on, or that the adopted cut brings, holds no image. */
export function startRootPasses(rt: WebgpuPagesRuntime, device: GPUDevice) {
  rootBoxesKernel(device).start()
  if (!rootsRun(rt)) return
  const cut = rt.run.gpuSelection ?? rt.growth?.spare
  if (cut?.treeFollowed) startTreeKernels(device, cut.treeParented)
  const beside = rt.growth?.ready
  if (beside && !beside.inPlace && beside.cut.treeFollowed)
    startTreeKernels(device, beside.cut.treeParented)
}
