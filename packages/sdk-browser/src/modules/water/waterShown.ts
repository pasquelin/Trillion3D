// WHETHER THE IMAGE MAY SHOW THE WATER, known on the CPU before anything of it is encoded: the box of each water surface, its waves
// included, against the frustum of the camera the image is drawn with (`gate.cam`, the drawn view's own — a mirror's or a capture's
// for theirs), read afresh at each ask. Never read back from the GPU: the image the water enters in is the first to draw it. A box
// the frustum leaves out holds no pixel of the water, so an image without its passes is the same image; what is not certain — a
// surface without a box, a box that touches the frustum — is drawn.
import { frustumExcludesBox } from '../../../../math/src/geometry/frustum/box.ts'
import { readThinWaterSetting } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'
import { notDrawn } from '../../placement/hidden.ts'
import { waterCausticsOn } from './caustics/causticsLent.ts'
import { waterWanted } from './waterTargets.ts'
import { carriedBy, type WaterItem } from './waterWaves.ts'

/** @internal Whether the frustum `planes` may hold a pixel of the surface: the box of its mesh at rest, grown by the highest its waves
 *  reach up and down, and by the farthest they push a point aside. */
export function surfaceInView(item: WaterItem, planes: Float64Array) {
  if (notDrawn(item)) return false
  const box = item.bounds
  if (!box) return true
  const waves = carriedBy(item),
    up = waves?.crest ?? 0,
    lateral = waves?.waveModel.lateral
  let aside = 0
  if (lateral) for (let k = 0; k < lateral.length; k++) aside += lateral[k]!
  return !frustumExcludesBox(
    planes,
    box[0]! - aside,
    box[1]! - up,
    box[2]! - aside,
    box[3]! + aside,
    box[4]! + up,
    box[5]! + aside,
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

function anySurfaceInView({ blendState: { waterItems }, run }: WebgpuPagesRuntime) {
  const { planes } = run.gate.cam
  for (let k = 0; k < waterItems.length; k++) if (surfaceInView(waterItems[k]!, planes)) return true
  return false
}

/** Whether this image draws the water's passes, as far as its camera goes: the water is wanted (`waterWanted`) and in view. */
export const waterShown = (rt: WebgpuPagesRuntime) => waterWanted(rt) && anySurfaceInView(rt)

/** Whether every transparent the image would draw is a water it does not show: nothing of them covers a pixel. */
export const onlyWaterUnseen = (rt: WebgpuPagesRuntime) =>
  waterWanted(rt) &&
  rt.blendState.waterItems.length === drawnBlendItems(rt.blendState) &&
  !anySurfaceInView(rt)

/** Whether the image shows the water or the light it throws on its floor: what the time of the water alone changes. */
export function waterOrFloorShown(rt: WebgpuPagesRuntime) {
  if (waterShown(rt)) return true
  if (!waterCausticsOn(rt)) return false
  const { waterItems } = rt.blendState,
    { planes } = rt.run.gate.cam,
    depth = readThinWaterSetting(rt, 'thinWaterCausticsDepth')
  for (let k = 0; k < waterItems.length; k++)
    if (floorInView(waterItems[k]!, planes, depth)) return true
  return false
}
