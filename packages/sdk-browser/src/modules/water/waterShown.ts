// WHETHER THE IMAGE MAY SHOW THE WATER, known on the CPU before anything of it is encoded: the box of each water surface, its waves
// included, against the frustum of the camera the image is drawn with (`gate.cam`, the drawn view's own — a mirror's or a capture's
// for theirs), read afresh at each ask. Never read back from the GPU: the image the water enters in is the first to draw it. A box
// the frustum leaves out holds no pixel of the water, so an image without its passes is the same image; what is not certain — a
// surface without a box or that its box may not hold, a box that touches the frustum — is drawn.
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { frustumExcludesBox } from '../../../../math/src/geometry/frustum/box.ts'
import { FRUSTUM_PLANE_VALUES } from '../../../../math/src/geometry/frustum/frustum.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { outgrowsBox, readWavedBox } from '../../blend/worlds.ts'
import { jitteredFrustumPlanes } from '../../post/taa/jitter.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'
import { notDrawn } from '../../placement/hidden.ts'
import { boxRect } from '../effects/engine.ts'
import { rowFree } from '../../placement/rows/rows.ts'
import { waterTilesAllowed, waterWanted } from './waterAsked.ts'
import { WATER_TILE_PIXELS } from './waterLayout.ts'
import type { WaterItem } from './waterWaves.ts'

/** The box under test. */
const grown = new Float64Array(BOX_VALUES)

/** Whether the frustum `planes` may hold a pixel of the surface: its box where its waves may carry it (`readWavedBox`), or any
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

const RECT = new Float64Array(4)

/** The rectangle about the box of `item`, waves included, into `out`: pixels of the image, held to it (`boxRect`); the whole image without a box. */
function surfaceRect(out: Float64Array, rt: WebgpuPagesRuntime, item: WaterItem) {
  const [width, height] = rt.gpu.targetSize,
    box = !outgrowsBox(item) && readWavedBox(item, grown, 0) ? grown : undefined
  return boxRect(out, box, rt.run.gate.cam.viewProjection, width, height)
}

/** The share of the image the rectangles about the waters in its view (`surfaceInView`) cover, each counted whole: never less than what the water itself
 *  covers, and past 1 where they lie one over another. One behind the eye has no rectangle but the whole image: it is left out before it is asked.
 *  @internal Shared with the module's tests. */
export function waterRectShare(rt: WebgpuPagesRuntime) {
  const { waterItems } = rt.blendState,
    [width, height] = rt.gpu.targetSize,
    planes = drawnFrustum(rt)
  let covered = 0
  for (const item of waterItems) {
    if (!surfaceInView(item, planes)) continue
    const rect = surfaceRect(RECT, rt, item)
    covered += Math.max(0, rect[2]! - rect[0]!) * Math.max(0, rect[3]! - rect[1]!)
  }
  return covered / (width * height)
}

/** The share of the image past which the rectangles about the waters (`waterRectShare`) make whole copies the cheaper way: the scene's depths turned at
 *  each read, the water shaded apart and laid back cost what the copies do at a sixteenth of the view, more at a quarter. */
const TILED_SHARE = 0.2

/** Whether the settings (`waterTilesAllowed`) and the waters' share of the image (`TILED_SHARE`) let the water be drawn over its tiles alone. */
export const waterFitsTiles = (rt: WebgpuPagesRuntime) =>
  waterTilesAllowed(rt) && waterRectShare(rt) <= TILED_SHARE

/** The rectangle about the waters `kept` keeps, into `out`: that of no water ends before it begins. */
function unionRect(out: Float64Array, rt: WebgpuPagesRuntime, kept: (item: WaterItem) => boolean) {
  out[0] = out[1] = Infinity
  out[2] = out[3] = -Infinity
  for (const item of rt.blendState.waterItems) {
    if (!kept(item)) continue
    const rect = surfaceRect(RECT, rt, item)
    for (let side = 0; side < 4; side++)
      out[side] = side < 2 ? Math.min(out[side]!, rect[side]!) : Math.max(out[side]!, rect[side]!)
  }
  return out
}

/** Whether `item`, hidden or not, stands within the frustum `planes`: one removed (`rowFree`) does not. */
const standsIn = (item: WaterItem, planes: Float64Array) =>
  !item.retired && !rowFree(item.placement) && boxInView(item, planes)

const FAR = new Float64Array(FRUSTUM_PLANE_VALUES)
const FAR_SIZE = [0, 0]
/** The frustum of the image, `margin` pixels wider on each side. */
function widerFrustum({ gpu, run }: WebgpuPagesRuntime, margin: number) {
  // `jitteredFrustumPlanes` widens by half a pixel a side: of a pixel `2 * margin` wide here.
  FAR_SIZE[0] = gpu.targetSize[0] / (2 * margin)
  FAR_SIZE[1] = gpu.targetSize[1] / (2 * margin)
  return jitteredFrustumPlanes(FAR, run.gate.cam.viewProjection, FAR_SIZE)
}

/** The rectangle about the waters within `margin` pixels of the image, into `out`, for what an image makes that the next ones read: those `onlyWaterFar`
 *  asks after, a hidden one where it would show, one removed not at all. One past the image's edge takes the rectangle to that edge. */
export function waterRect(out: Float64Array, rt: WebgpuPagesRuntime, margin: number) {
  const planes = widerFrustum(rt, margin)
  return unionRect(out, rt, (item) => standsIn(item, planes))
}

const TILES = new Uint32Array(4)
/** The tiles of the view that may hold water of this image, a rectangle of them: the first, across and down, then the one past the last. A pixel is added about the waters'
 *  rectangle, more than the image's jitter moves them. */
export function waterTileRect(rt: WebgpuPagesRuntime) {
  const planes = drawnFrustum(rt),
    rect = unionRect(TILE_RECT, rt, (item) => surfaceInView(item, planes)),
    { targetSize } = rt.gpu
  for (let axis = 0; axis < 2; axis++) {
    const most = ceilDiv(targetSize[axis]!, WATER_TILE_PIXELS)
    TILES[axis] = clamp(Math.floor((rect[axis]! - 1) / WATER_TILE_PIXELS), 0, most)
    TILES[axis + 2] = clamp(ceilDiv(rect[axis + 2]! + 1, WATER_TILE_PIXELS), TILES[axis]!, most)
  }
  return TILES
}
const TILE_RECT = new Float64Array(4)

/** Whether this image draws the water's passes, as far as its camera goes: the water is wanted (`waterWanted`) and in view. */
export const waterShown = (rt: WebgpuPagesRuntime) => waterWanted(rt) && anySurfaceInView(rt)

/** Whether every transparent the pass draws is a water, and there is one. The waters a class move retired are left out of both counts. */
export function onlyWater(rt: WebgpuPagesRuntime) {
  if (!waterWanted(rt)) return false
  const { waterItems } = rt.blendState
  let waters = 0
  for (let k = 0; k < waterItems.length; k++) if (!waterItems[k]!.retired) waters++
  return waters > 0 && waters === drawnBlendItems(rt.blendState)
}

/** Whether every transparent the image would draw is a water it does not show: nothing of them covers a pixel, and the image is the one
 *  without them. The one question that leaves the transparents' passes out (`prepareBlend`). */
export const onlyWaterUnseen = (rt: WebgpuPagesRuntime) => onlyWater(rt) && !anySurfaceInView(rt)

/** As `onlyWaterUnseen`, for what an image makes that the next ones read: every water lies more than `margin` pixels outside the image,
 *  one that is hidden (`notDrawn`) judged where it would show, as it may at the next image, one removed (`rowFree`) not at all. */
export function onlyWaterFar(rt: WebgpuPagesRuntime, margin: number) {
  if (!onlyWater(rt)) return false
  const planes = widerFrustum(rt, margin)
  for (const item of rt.blendState.waterItems) if (standsIn(item, planes)) return false
  return true
}
