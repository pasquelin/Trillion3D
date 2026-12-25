import type { SelectionUniforms } from '../../gpu/core/selection.ts'
import type { DagResources } from './resources.ts'
import type { DagRuntimeState } from './runtime/runtimeState.ts'
import { MAIN_VIEW, stampMatches } from './owner/cutOwner.ts'
import { twoPassOf } from './shader/occlusionWgsl.ts'
import { readFor } from './dispatchRead.ts'

/** What `cutStands` reads of the main view's cut (`MainCut`, `./dispatch.ts`): its tables, its state, and the list of visible
 *  clusters its last cut wrote. */
export type StandingCut = {
  resources: Pick<DagResources, 'owner' | 'visible' | 'asking' | 'repeat'>
  state: Pick<DagRuntimeState, 'residencyRevision' | 'worldRevision' | 'readback'>
  visible?: GPUBuffer
}

/** Whether two cuts judge the rasters alike (`SelectionUniforms.raster`): the software raster on or off, the edge a cluster goes to
 *  the hardware raster at, the tessellation, the span of the depth buckets — what decides which list a cluster is appended to and its
 *  tag (`./shader/visibleWgsl.ts`). */
function sameRaster(a: SelectionUniforms['raster'], b: SelectionUniforms['raster']) {
  if (!a || !b) return a === b
  if (
    a.software !== b.software ||
    a.hardwareEdge !== b.hardwareEdge ||
    a.tessellation !== b.tessellation
  )
    return false
  return a.buckets?.minZ === b.buckets?.minZ && a.buckets?.maxZ === b.buckets?.maxZ
}

/**
 * WHETHER THE MAIN VIEW'S LAST CUT STANDS FOR THE NEXT IMAGE (#1598): cut again under `next`, it would write the same lists, and the
 * image may draw the ones it left. So when the last cut was made in one pass — no occlusion, which reads the pyramid of the image
 * before it, an image of its own (`twoPassOf`) — under the same uniforms, planes and render matrix included, so no jitter moved it
 * (`stampMatches`), the rasters judged alike (`sameRaster`), the same residency and poses; it is the last the shared tables ran (`CutOwner.serial`: no view aside cut on them
 * since), its readout is `out`'s, its readback taken, its list of visible clusters the one the image draws (a growth made another,
 * `../visible/visibleGrowth.ts`), no row waits on the hand-over its camera asks for (`asking.ts`: a row that enters makes the next cut
 * another), and no diagnostic repeat asks the cut be encoded again. A still view's cut is made so (`../../frame/render/cutRest.ts`):
 * its planes the camera's own, widened past any jitter, its occlusion off where the readback said it hid nothing.
 */
export function cutStands(cut: StandingCut, next: SelectionUniforms) {
  const { resources, state } = cut,
    { owner } = resources,
    main = owner.cuts[MAIN_VIEW - 1]
  if (twoPassOf(next) || resources.repeat || resources.asking.count > 0) return false
  if (!main || main.serial !== owner.serial || owner.outOwner !== MAIN_VIEW) return false
  if (cut.visible !== resources.visible) return false
  if (!sameRaster(main.uniforms.raster, next.raster)) return false
  return stampMatches(main, next, state) && readFor(state, next)
}
