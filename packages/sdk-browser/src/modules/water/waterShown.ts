// WHETHER THE IMAGE MAY SHOW THE WATER, known on the CPU before anything of it is encoded: the box of each water surface, its waves
// included, against the frustum of the camera the image is drawn with (`gate.cam`, the drawn view's own — a mirror's or a capture's
// for theirs), read afresh at each ask. Never read back from the GPU: the image the water enters in is the first to draw it. A box
// the frustum leaves out holds no pixel of the water, so an image without its passes is the same image; what is not certain — a
// surface without a box or that its box may not hold, a box that touches the frustum — is drawn.
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { frustumExcludesBox } from '../../../../math/src/geometry/frustum/box.ts'
import { FRUSTUM_PLANE_VALUES } from '../../../../math/src/geometry/frustum/frustum.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { outgrowsBox, readWavedBox } from '../../blend/worlds.ts'
import { jitteredFrustumPlanes } from '../../post/taa/jitter.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'
import { notDrawn } from '../../placement/hidden.ts'
import { rowFree } from '../../placement/rows/rows.ts'
import { waterWanted } from './waterTargets.ts'
import type { WaterItem } from './waterWaves.ts'

/** The box under test. */
const grown = new Float64Array(BOX_VALUES)

/** @internal Whether the frustum `planes` may hold a pixel of the surface: its box where its waves may carry it (`readWavedBox`), or any
 *  where no box holds it. */
export const surfaceInView = (item: WaterItem, planes: Float64Array) =>
  !notDrawn(item) && boxInView(item, planes)

function boxInView(item: WaterItem, planes: Float64Array) {
  if (outgrowsBox(item) || !readWavedBox(item, grown, 0)) return true
  return !frustumExcludesBox(
    planes,
    grown[0]!,
    grown[1]!,
    grown[2]!,
    grown[3]!,
    grown[4]!,
    grown[5]!,
  )
}

/** The frustum the image is judged by: its camera's, wide enough for its jitter, as the GPU's verdict reads it (`encodeDraws.ts`). */
const FRUSTUM = new Float64Array(FRUSTUM_PLANE_VALUES)
export const drawnFrustum = ({ gpu, run }: WebgpuPagesRuntime) =>
  jitteredFrustumPlanes(FRUSTUM, run.gate.cam.viewProjection, gpu.targetSize)

function anySurfaceInView(rt: WebgpuPagesRuntime) {
  const { waterItems } = rt.blendState,
    planes = drawnFrustum(rt)
  for (let k = 0; k < waterItems.length; k++) if (surfaceInView(waterItems[k]!, planes)) return true
  return false
}

/** Whether this image draws the water's passes, as far as its camera goes: the water is wanted (`waterWanted`) and in view. */
export const waterShown = (rt: WebgpuPagesRuntime) => waterWanted(rt) && anySurfaceInView(rt)

/** Whether every transparent the pass draws is a water, and there is one. The waters a class move retired are left out of both counts. */
function onlyWater(rt: WebgpuPagesRuntime) {
  if (!waterWanted(rt)) return false
  const { waterItems } = rt.blendState
  let waters = 0
  for (let k = 0; k < waterItems.length; k++) if (!waterItems[k]!.retired) waters++
  return waters > 0 && waters === drawnBlendItems(rt.blendState)
}

/** Whether every transparent the image would draw is a water it does not show: nothing of them covers a pixel, and the image is the one
 *  without them. The one question that leaves the transparents' passes out (`prepareBlend`). */
export const onlyWaterUnseen = (rt: WebgpuPagesRuntime) => onlyWater(rt) && !anySurfaceInView(rt)

const FAR = new Float64Array(FRUSTUM_PLANE_VALUES)
const FAR_SIZE = [0, 0]

/** As `onlyWaterUnseen`, for what an image makes that the next ones read: every water lies more than `margin` pixels outside the image,
 *  one that is hidden (`notDrawn`) judged where it would show, as it may at the next image, one removed (`rowFree`) not at all. */
export function onlyWaterFar(rt: WebgpuPagesRuntime, margin: number) {
  if (!onlyWater(rt)) return false
  const { waterItems } = rt.blendState,
    { targetSize } = rt.gpu
  // `jitteredFrustumPlanes` widens by half a pixel a side: of a pixel `2 * margin` wide here.
  FAR_SIZE[0] = targetSize[0] / (2 * margin)
  FAR_SIZE[1] = targetSize[1] / (2 * margin)
  const planes = jitteredFrustumPlanes(FAR, rt.run.gate.cam.viewProjection, FAR_SIZE)
  for (const item of waterItems)
    if (!item.retired && !rowFree(item.placement) && boxInView(item, planes)) return false
  return true
}
