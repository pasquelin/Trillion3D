// WHETHER THE IMAGE MAY SHOW THE WATER, known on the CPU before anything of it is encoded: the box of each water surface, its waves
// included, against the frustum of the camera the image is drawn with (`gate.cam`, the drawn view's own — a mirror's or a capture's
// for theirs), read afresh at each ask. Never read back from the GPU: the image the water enters in is the first to draw it. A box
// the frustum leaves out holds no pixel of the water, so an image without its passes is the same image; what is not certain — a
// surface without a box or that its box may not hold, a box that touches the frustum — is drawn.
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { frustumExcludesBox } from '../../../../math/src/geometry/frustum/box.ts'
import { FRUSTUM_PLANE_VALUES } from '../../../../math/src/geometry/frustum/frustum.ts'
import { readThinWaterSetting } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { readWavedBox } from '../../blend/worlds.ts'
import { jitteredFrustumPlanes } from '../../post/taa/jitter.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'
import { notDrawn } from '../../placement/hidden.ts'
import { waterCausticsOn } from './caustics/causticsLent.ts'
import { waterWanted } from './waterTargets.ts'
import { carriedBy, waterNodeOf, type WaterItem } from './waterWaves.ts'

/** Whether more than its waves may move the surface past its box at rest: bones, a morph, a soft body, vertices the page rewrites, or
 *  its material's offset. */
function outgrowsBox(item: WaterItem) {
  const node = waterNodeOf(item) as
    { skeleton?: object; morphTargetInfluences?: number[]; softSource?: object } | undefined
  return (
    !!item.drawSource?.dynamic ||
    !!node?.skeleton ||
    !!node?.morphTargetInfluences?.length ||
    !!node?.softSource ||
    item.surface?.graph?.outputs.worldPositionOffset !== undefined
  )
}

/** The box under test. */
const grown = new Float64Array(BOX_VALUES)

/** @internal Whether the frustum `planes` may hold a pixel of the surface: its box where its waves may carry it (`readWavedBox`), or any
 *  where no box holds it. */
export function surfaceInView(item: WaterItem, planes: Float64Array) {
  if (notDrawn(item)) return false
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

/** Whether the frustum may hold a floor the water's caustics light: under its surface at rest, down to where the pattern has
 *  faded out (`depth` metres), over the box `causticPlan.ts` plans them in. */
function floorInView(item: WaterItem, planes: Float64Array, depth: number) {
  const waves = carriedBy(item)
  if (!waves) return false
  const box = item.bounds!
  return !frustumExcludesBox(
    planes,
    box[0]!,
    waves.level - depth,
    box[2]!,
    box[3]!,
    waves.level,
    box[5]!,
  )
}

/** The frustum the image is judged by: its camera's, wide enough for its jitter, as the GPU's verdict reads it (`encodeDraws.ts`). */
const FRUSTUM = new Float64Array(FRUSTUM_PLANE_VALUES)
const drawnFrustum = ({ gpu, run }: WebgpuPagesRuntime) =>
  jitteredFrustumPlanes(FRUSTUM, run.gate.cam.viewProjection, gpu.targetSize)

function anySurfaceInView(rt: WebgpuPagesRuntime) {
  const { waterItems } = rt.blendState,
    planes = drawnFrustum(rt)
  for (let k = 0; k < waterItems.length; k++) if (surfaceInView(waterItems[k]!, planes)) return true
  return false
}

/** Whether this image draws the water's passes, as far as its camera goes: the water is wanted (`waterWanted`) and in view. */
export const waterShown = (rt: WebgpuPagesRuntime) => waterWanted(rt) && anySurfaceInView(rt)

/** Whether every transparent the image would draw is a water it does not show: nothing of them covers a pixel. The waters a class move
 *  retired are left out of both counts. */
export function onlyWaterUnseen(rt: WebgpuPagesRuntime) {
  if (!waterWanted(rt)) return false
  const { waterItems } = rt.blendState
  let waters = 0
  for (let k = 0; k < waterItems.length; k++) if (!waterItems[k]!.retired) waters++
  return waters === drawnBlendItems(rt.blendState) && !anySurfaceInView(rt)
}

/** Whether the image shows the water or the light it throws on its floor: what the time of the water alone changes. */
export function waterOrFloorShown(rt: WebgpuPagesRuntime) {
  if (waterShown(rt)) return true
  if (!waterCausticsOn(rt)) return false
  const { waterItems } = rt.blendState,
    planes = drawnFrustum(rt),
    depth = readThinWaterSetting(rt, 'thinWaterCausticsDepth')
  for (let k = 0; k < waterItems.length; k++)
    if (floorInView(waterItems[k]!, planes, depth)) return true
  return false
}
