import type { CutPyramid } from '../../geometry/dag/occlusion.ts'
import { twoPassOf } from '../../geometry/dag/shader/occlusionWgsl.ts'
import { prepared } from '../backend/state/prepared.ts'
import { viewState } from '../backend/state/viewState.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { builtPrime } from './primeBuilt.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { BornMark } from '../../geometry/dag/bornMarks.ts'

/**
 * What each view's last built pyramid was built from, and the pyramids the cut and the patches read
 * (`cutPyramid`, `previousPyramid`; the primed one stands in place of the previous image's when the
 * image primed it): the sources `./cutPyramid.ts` notes and writes the occlusion from. Read by the
 * passes beside the cut (`../../visibility/tessellation/`) without the frame's encoders.
 */
export type PyramidSource = {
  /** The image's render matrix, its jitter included, from the world to clip space, in doubles. */
  viewProj: Float64Array
  depthMap: [number, number]
  size: [number, number]
  /** The pyramid's texture view it was built in. */
  view: GPUTextureView
  /** The levels uniform it was built with (`hizLevelWords`), this source's own, on `device`. */
  levels: GPUBuffer
  device: GPUDevice
  /** The view's temporal revision its image was drawn at (`gate.temporalRevision`): a cut since
   *  leaves it standing for nothing. */
  revision: number
  /** Whether the image that built it was submitted (`notePyramidDrawn`): one built and never
   *  submitted stands for nothing — the texture holds an older image's pyramid. */
  drawn: boolean
  /** The placements made since its image was encoded (`notePyramidBuilt`), applied once it is
   *  submitted (`notePyramidDrawn`): which it never saw. `pending`, its own, taken at the encode and
   *  applied at the submit, held by a cut's kept poses in between (`markEncoded`). */
  readonly born: BornMark
  readonly pending: BornMark
}

/** Each view's last built pyramid's source (`viewState`): its levels retired as it is let go,
 *  replaced or with its view (`disposeViewStates`) — the image may still bind them. */
export const pyramidSources = viewState<PyramidSource>((source) =>
  retire(source.device, source.levels),
)

/** The frame's pyramid as the cut binds it: its texture's view and its levels uniform; none once
 *  the Hi-Z is released. */
export function cutPyramid(rt: WebgpuPagesRuntime): CutPyramid | undefined {
  const gpuHiz = prepared(rt.vis, 'gpuHiz'),
    view = gpuHiz.pyramidView()
  return view && { view, levels: gpuHiz.levelTable }
}

/** The pyramid the drawn view's main pass tests against, as `writeCutOcclusion` bound it to the cut:
 *  the previous image's, its texture through the levels it was built with; none for a cut in one
 *  pass, which tests no box and no patch (`../../visibility/tessellation/`). */
export function previousPyramid(rt: WebgpuPagesRuntime): CutPyramid | undefined {
  if (!twoPassOf(rt.run.selectionUniforms)) return undefined
  // The pyramid primed for this image replaces the previous image's, with the matrix and the size
  // the uniforms were written with (`writeCutOcclusion`).
  return builtPrime(rt) ?? standingSource(rt)
}

/** The drawn view's last pyramid's source while it stands for this image's cut — its image was
 *  submitted (`drawn`), its texture is the one in place (`writeCutOcclusion`) and no cut of the
 *  view came since its image (its `revision`) —, none otherwise: across a cut the previous image's depth is another view's, which
 *  hides nothing of this one. */
export function standingSource(rt: WebgpuPagesRuntime) {
  const source = pyramidSources.get(rt.gpu),
    pyramid = cutPyramid(rt)
  return source?.drawn &&
    pyramid &&
    source.view === pyramid.view &&
    source.revision === rt.run.gate.temporalRevision
    ? source
    : undefined
}

/** Whether the drawn view's last pyramid stands for this image's cut: what the primed pyramid's
 *  `'whenMissing'` waits on. */
export const pyramidStands = (rt: WebgpuPagesRuntime) => !!standingSource(rt)
