import { visSlotPipeline } from '../../frame/prepare/pipelineFor.ts'
import {
  BASE_SLOTS,
  BIN_KIND,
  BIN_NONE,
  CULL_BINS,
  HALF_SLOTS,
  type BinKind,
} from '../bins/contract.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { twinOf, voxelTwinComing, voxelTwinOf, type VisRaster } from './pipelines.ts'
import { visGroupFor } from './visGroup.ts'
import type { RenderCommands } from '../../gpu/core/renderBundles.ts'
import { prepared } from '../../frame/backend/state/prepared.ts'
import { presentClassKeys, type PresentClasses } from '../../gpu/core/presentClasses.ts'
import { FEATURE_CLASS_KEYS } from '../shader/materialClass.ts'
import { CLASS_FEATURE } from '../shader/classWords.ts'
import { graphClassOf } from '../../materials/graph/surfaceClasses.ts'

/** The kind of rows bin `bin` of a half holds (`BIN_KIND`). */
const binKind = (bin: number) => Math.floor(bin / CULL_BINS) as BinKind

/** What a feature's reading last found for a set of classes, and the listing it found it in. */
type FeatureSeen = WeakMap<PresentClasses, { revision: number; present: boolean }>

/** Whether a class of the resident clusters is one `wears` keeps: read again only when the classes
 *  were listed anew, what was found kept in `seen`. */
function classPresent(rt: WebgpuPagesRuntime, wears: (key: number) => boolean, seen: FeatureSeen) {
  const classes = rt.vis.presentClasses,
    keys = presentClassKeys(classes)
  let held = seen.get(classes)
  if (held?.revision === classes.revision) return held.present
  let present = false
  for (let i = 0; !present && i < keys.length; i++) present = wears(keys[i])
  if (!held) seen.set(classes, (held = { revision: 0, present }))
  held.revision = classes.revision
  held.present = present
  return present
}
const voxelsSeen: FeatureSeen = new WeakMap(),
  cutoutsSeen: FeatureSeen = new WeakMap()
/** A voxel's class; a class whose rows may cut their pixels out (`FLAG_MASK`, which sets `HAS_MASK`
 *  among its features: `materialClassKey`), a graph's read off the features its rows are worn on
 *  (`GraphClass.features`): a graph whose surface masks nothing cuts nothing. */
const voxelClass = (key: number) => key < FEATURE_CLASS_KEYS && (key & CLASS_FEATURE.VOXEL) !== 0,
  cutoutClass = (key: number) =>
    ((graphClassOf(key)?.features ?? key) & CLASS_FEATURE.HAS_MASK) !== 0

/** Whether the scene holds a voxel cluster: a class of the resident clusters is a voxel's. The voxel
 *  slots are walked only then. */
export const voxelsPresent = (rt: WebgpuPagesRuntime) => classPresent(rt, voxelClass, voxelsSeen)

/** Whether layer 0's slots may hold rows of coplanar units: the session draws one layer alone, and
 *  the detector lifted a placement over another in one plane (`../../placement/coplanar/`) — its
 *  slots asked, not in place yet (`grantDepthLayers`), its rows capped into layer 0 (`slotOf`).
 *  Those slots then draw with the twins that write each row's key, its coplanar units in it: the
 *  rasterizer's own depth would drop them, and the two faces would fight. Layer 0 draws without its
 *  early depth rejection meanwhile: slots the device refused are asked again at each frame entry
 *  (`flushCoplanarLayers`), the refusal said once (`coplanar-layers-refused`). */
export const liftedOnLayerZero = (rt: Pick<WebgpuPagesRuntime, 'vis'>) =>
  rt.vis.drawLayerSlots === 1 && (rt.vis.coplanar?.layers.deepest ?? 0) > 0

/** Whether the scene holds a cutout cluster (`cutoutClass`): the software raster's plane of keys is
 *  seeded with the hardware depth only then (`../raster/depthSeed.ts`). */
export const cutoutsPresent = (rt: WebgpuPagesRuntime) => classPresent(rt, cutoutClass, cutoutsSeen)

/** Whether bin `bin` of a half is walked: a voxel bin only while the scene holds a voxel cluster,
 *  and never the two-sided one, which no voxel cluster takes (`FLAG_BACK`); a software bin only by a
 *  walk that shows every triangle the cut submitted (`software`, the x-ray view's): the hardware
 *  raster draws none of its clusters. */
const walked = (bin: number, voxels: boolean, software: boolean) => {
  const kind = binKind(bin)
  if (kind === BIN_KIND.SOFTWARE) return software
  return kind !== BIN_KIND.VOXEL || (voxels && bin % CULL_BINS !== BIN_NONE)
}

/** What a half's walk drew, and whether every slot with a pipeline found its group. */
export type SlotWalk = { draws: number; complete: boolean }

/**
 * Walks a half's slots (`rest` false the main pass's half, true the post pass's) into `encoder`:
 * each slot with a pipeline is set its pipeline where `own` — its twin in `raster`, the drawn
 * view's set (`drawnRaster`), of the kind of rows its bin holds and, for rows of no coplanar units
 * (`ownDepth`: a slot of layer 0, unless a lifted placement waits for its slots,
 * `liftedOnLayerZero`), the own-depth one (`twinOf`), else its raster pipeline itself; a voxel slot
 * `raster`'s voxel twin (`voxelTwinOf`) —, else draws with the one its caller set for every slot;
 * then binds its group and draws its indirect command. A slot with a pipeline whose group cannot be
 * made yet leaves the walk incomplete. A coplanar layer is one more set of slots, drawn in the same
 * order with the same pipelines and twins but layer 0's own-depth ones: its clusters carry their
 * layer in their row (`page.depthBias`).
 * The raster's halves (`recordSlots`, `own` true) and the x-ray and mesh edge passes (`./xray.ts`,
 * `./meshEdges.ts`, `software` true: the software raster's rows too) walk them so.
 */
export function walkSlots(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: RenderCommands,
  rest: boolean,
  own: boolean,
  raster?: VisRaster,
  software = false,
): SlotWalk {
  const { vis } = rt,
    indirect = prepared(vis, 'gpuBins').indirectBuffer
  const walk = { draws: 0, complete: true }
  // No layout: no slot binds this frame, the key holding it.
  if (!vis.visBindGroupLayout) return walk
  // A voxel cluster draws on layer 0 alone (`../bins/binsWgsl.ts`).
  const voxels = voxelsPresent(rt),
    lifted = liftedOnLayerZero(rt)
  for (let layer = 0; layer < vis.drawLayerSlots; layer++) {
    const start = layer * BASE_SLOTS + (rest ? HALF_SLOTS : 0)
    for (let bin = 0; bin < HALF_SLOTS; bin++) {
      if (!walked(bin, voxels && layer === 0, software)) continue
      const s = start + bin,
        pipeline = visSlotPipeline(rt, s)
      if (!pipeline) continue
      // A voxel slot draws with `raster`'s twin once it, asked now, landed — never its boxes as
      // triangles —, the walk walked again till then.
      const kind = binKind(bin),
        voxelSlot = own && kind === BIN_KIND.VOXEL
      const voxel = voxelSlot ? voxelTwinOf(raster, pipeline) : undefined
      if (voxelSlot && !voxel) {
        if (voxelTwinComing(raster, pipeline)) walk.complete = false
        continue
      }
      const group = visGroupFor(rt, device, s)
      if (!group) {
        walk.complete = false
        continue
      }
      // Layer 0 holds only rows of no coplanar units, which need no depth of their own — `slotOf`
      // caps a row's layer at the session's last, and a source's layers are granted before its
      // pages draw (`grantDepthLayers`) —, unless it is the last (`liftedOnLayerZero`).
      if (own)
        encoder.setPipeline(
          voxel ?? twinOf(raster, pipeline, kind, layer === 0 && !lifted) ?? pipeline,
        )
      encoder.setBindGroup(0, group)
      encoder.drawIndirect(indirect, s * 16)
      walk.draws++
    }
  }
  return walk
}
