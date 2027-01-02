import { blendFrontLit } from './frontStageWgsl.ts'
import {
  BLEND_ITEM_WORDS,
  itemIsCopy,
  ITEM_DEFORM_WORD,
  ITEM_FLAGS_WORD,
  ITEM_WPO_WORD,
  ITEM_HLOD,
  ITEM_NEEDS,
  itemHlodBits,
  writeBlendItemRecord,
  writeItemCopy,
} from './items.ts'
import { keepBlendPlan, refreshBlendPlan } from './plan/plan.ts'
import { refreshBlendWorlds } from './worlds.ts'
import { itemFilterWord } from './expand/expansionViews.ts'
import { forgetViews } from './expand/viewRoom.ts'
import type { BlendGpuItem } from './state.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { sameMatrixFloat32 } from '../../../math/src/matrix/matrixElements.ts'
import { frontStageOf } from './frontStage.ts'
import { programsResponsive } from '../frame/prepare/responsiveTarget.ts'
import { drawnBlendItems } from './drawnItems.ts'
import { copyFadesOf } from '../frame/render/placementTables.ts'

/**
 * Records and the encode plan, rebuilt after a scene change.
 *
 * This is the ONLY remaining loop over items, and a camera that moves does not trigger it: it
 * only restarts on a matrix move or a resource mount. With `poses` — a frame whose scene moved
 * (`../frame/render/render.ts`), its poses walked first when `moved` (`refreshBlendWorlds`), a row
 * turned to its HLOD actor when `proxies` —, only the poses can have moved: a record holds none of its
 * surface's values, which its record in the material table does (`../materials/table/materialTable.ts`),
 * and each item compares its sixteen matrix words, the moved ones sent as one span
 * (`writeBlendPoses`), and the plan is kept where it stands (`keepBlendPlan`). What a record reads
 * besides — its flags, its lobe and deformation words — moves with a surface's summary or a
 * texture's sampling (a whole rewrite, the render's `followSceneInputs`) or a new scene (`prepare`).
 */
export function refreshBlendScene(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  poses?: 'moved' | 'proxies',
) {
  const { blendState, vis } = rt,
    buffer = blendState.itemBuffer,
    moved = poses === 'moved',
    flipped = moved && refreshBlendWorlds(blendState)
  // Only retired items stand, their scene buffers let go (`followDrawnItems`): no pose to send, but their records still say what the
  // programs are compiled for, so that the move back waits for none.
  const parked = !buffer && blendState.parkedUnmounted
  if (parked && poses) return
  if ((!buffer && !parked) || !blendState.blendGpu.length) {
    // No item left: no lobe either, so the lobes target and the lobed programs are dropped too,
    // and no responsiveness.
    blendState.lobed = false
    blendState.responsive = false
    blendState.unposed = blendState.deformed = false
    blendState.channelled = false
    blendState.skyItems = []
    blendState.skyRanks = []
    blendState.skyCut = 0
    blendState.translucencyPasses = 0
    blendState.frontOutputs = 0
    blendState.frontLit = false
    // And no water body: the camera's test reads none (`waterViewOf`), and what was held by the plan's
    // ranks goes (`waterExclusionVolumes`).
    if (blendState.waterItems.length) blendState.planPass++
    blendState.waterItems = []
    blendState.waterRanks = []
    return
  }
  if (poses && buffer) {
    const written = writeBlendPoses(blendState, device.queue, buffer, rt.run.frame)
    if (moved && !flipped && !written) keepBlendPlan(blendState)
    else refreshBlendPlan(blendState, moved)
    return
  }
  writeBlendRecords(rt, device.queue, buffer)
  // Records written whole may hold any pose: a see-through surface may have moved (`layerMovers`).
  blendState.posesMovedAt = rt.run.frame
  noteUnposed(blendState)
  refreshBlendPlan(blendState)
  // A blending or a responsiveness written on a surface starts its compile here, off the frame
  // (`reach.ts`), for every item the pass holds (`programsResponsive`): the frames wait for it
  // where an item is drawn; while none is — every one a class move retired —, none waits, as for a
  // layer about to join (`prepare`), and the move back finds it made.
  const programs = vis.blendPipelines
  if (!programs) return
  const widening = {
    variants: blendState.planVariants,
    responsive: programsResponsive(rt),
    refracts: false,
    chromatic: blendState.chromatic,
    filtered: blendState.filtersDisplay,
  }
  if (drawnBlendItems(blendState) > 0) programs.reach(widening)
  else void programs.prepare(widening)
}

/** Whether an item is deformed (`deformed`), or that or offset (`unposed`), as the records just written name them. */
function noteUnposed(blendState: WebgpuPagesRuntime['blendState']) {
  blendState.deformed = namesWord(blendState, ITEM_DEFORM_WORD)
  blendState.unposed = blendState.deformed || namesWord(blendState, ITEM_WPO_WORD)
}

/** Whether the record of an item, not a sky surface — a layer of none —, names what `word` holds: its deformation or its surface's offset
 *  (`ITEM.deform`, `ITEM.wpo`), by which its layer may move by itself with its pose standing (`WebgpuBlendState.unposed`). */
const namesWord = (
  { blendGpu, itemInts, itemWords }: WebgpuPagesRuntime['blendState'],
  word: number,
) => blendGpu.some((item, i) => item.surface.sky !== true && itemInts[i * itemWords + word] !== 0)

/** The copies' fade groups the records carry the words of: none while the session draws no copy, or
 *  while its records are not the copies' (`blendItemWords`), whose programs read none. */
const copyFadesOfRecords = (blendState: WebgpuPagesRuntime['blendState']) =>
  blendState.itemWords === BLEND_ITEM_WORDS ? undefined : blendState.copyFades

/** Every record written whole, the lobe and responsive switches derived from them, and what the
 *  front pass writes; sent to `buffer` where the scene's stands. */
function writeBlendRecords(rt: WebgpuPagesRuntime, queue: GPUQueue, buffer: GPUBuffer | undefined) {
  const { blendState, vis } = rt,
    items = blendState.blendGpu,
    packed = blendState.itemPacked
  let lobed = false,
    responsive = false,
    channelled = false,
    passes = 0
  const sky: BlendGpuItem[] = [],
    skyRanks: number[] = []
  // A copy among the items: the session draws copies (`drawsCopies`), its words in this very write.
  if (!vis.drawsCopies && items.some(itemIsCopy)) {
    vis.drawsCopies = true
    blendState.copyFades ??= copyFadesOf(rt)
  }
  const words = blendState.itemWords,
    fades = copyFadesOfRecords(blendState)
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const needs = writeBlendItemRecord(packed, blendState.itemInts, i, item, vis, words)
    if (fades) writeItemCopy(packed, blendState.itemInts, i * words, item, fades)
    item.lobed = (needs & ITEM_NEEDS.lobed) !== 0
    const pass = needs >> ITEM_NEEDS.passShift
    // A sky surface is a layer of none: the sky pass draws it, ahead of the layers (`expansionViews.ts`), and the passes and
    // the responsiveness of the layers are the others'.
    const isSky = item.surface.sky === true
    if (isSky) {
      sky.push(item)
      skyRanks.push(i)
    } else {
      lobed ||= item.lobed
      responsive ||= (needs & ITEM_NEEDS.responsive) !== 0
      channelled ||= (needs & ITEM_NEEDS.channelled) !== 0
      passes |= 1 << pass
    }
    // The words the expansion's views filter the item by: its pass and its responsiveness, or its being a sky surface.
    blendState.drawsPacked[i * 4 + 3] = itemFilterWord(
      pass,
      (needs & ITEM_NEEDS.responsive) !== 0,
      isSky,
    )
  }
  // The rows of the deformed clusters copy words of these records
  // (`../modules/deformation/blendedRows.ts`).
  if (vis.deformedEntries) vis.deformedEntries.stale = true
  blendState.expand?.uploadDraws(blendState.drawsPacked)
  forgetViews(blendState)
  blendState.lobed = lobed
  blendState.responsive = responsive
  blendState.channelled = channelled
  blendState.translucencyPasses = passes
  blendState.skyItems = sky
  blendState.skyRanks = skyRanks
  // The view being prepared cuts them again (`cutSkyItems`).
  blendState.skyCut = 0
  const layers = sky.length ? items.filter((item) => item.surface.sky !== true) : items
  blendState.frontOutputs = frontStageOf(layers)
  blendState.frontLit = layers.some((item) => blendFrontLit(item.surface))
  if (buffer) queue.writeBuffer(buffer, 0, packed.buffer, 0, packed.byteLength)
}

/** The poses alone, in the image `frame`: each item whose matrix, HLOD 0 actor bit or copy's words
 *  (`writeItemCopy`) moved writes them, and the span from the first moved to the last is sent — none
 *  when nothing moved; an item whose matrix moved stamps the image (`posesMovedAt`). Returns whether
 *  an item's surface was written since the plan read it. */
function writeBlendPoses(
  blendState: WebgpuPagesRuntime['blendState'],
  queue: GPUQueue,
  buffer: GPUBuffer,
  frame: number,
) {
  const items = blendState.blendGpu,
    packed = blendState.itemPacked
  let first = -1,
    last = -1,
    written = false
  const ints = blendState.itemInts,
    versions = blendState.planVersions,
    words = blendState.itemWords,
    fades = copyFadesOfRecords(blendState)
  for (let i = 0; i < items.length; i++) {
    const pose = items[i].matrix.elements,
      base = i * words,
      flags = base + ITEM_FLAGS_WORD
    if (!written && items[i].surface.version !== versions[i]) written = true
    // The HLOD index its placement draws as (`ITEM_HLOD`), beside it.
    const proxied =
      ((ints[flags] & ~(ITEM_HLOD.mask << ITEM_HLOD.shift)) | itemHlodBits(items[i])) >>> 0
    const still = sameMatrixFloat32(packed, pose, base)
    // A sky surface is a layer of none (`writeBlendRecords`): its pose moves no see-through surface.
    if (!still && items[i].surface.sky !== true) blendState.posesMovedAt = frame
    const copied = !!fades && writeItemCopy(packed, ints, base, items[i], fades)
    if (still && proxied === ints[flags] && !copied) continue
    packed.set(pose, base)
    ints[flags] = proxied
    if (first < 0) first = i
    last = i
  }
  if (first < 0) return written
  const at = first * words * 4
  const bytes = (last - first + 1) * words * 4
  queue.writeBuffer(buffer, at, packed.buffer, at, bytes)
  return written
}
