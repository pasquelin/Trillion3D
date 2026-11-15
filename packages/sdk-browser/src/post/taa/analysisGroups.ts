import { namedEntries } from '../../gpu/core/computeBindings.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import type { TaaInputs } from './inputs.ts'
import type { AnalysisLayouts } from './analysisLayouts.ts'
import type { AnalysisTargetViews } from './analysisTargets.ts'
import type { FrameSlices } from './historyFrames.ts'
import type { HistoryFrame } from './historyTargets.ts'
import { VELOCITY_BINDINGS } from './nearestVelocityWgsl.ts'
import { REPROJECT_BINDINGS } from './reprojectWgsl.ts'
import { THIN_GEOMETRY_BINDINGS, THIN_RELAXATION_BINDINGS } from './thinGeometryWgsl.ts'
import { REJECT_SHADING_BINDINGS } from './rejectionWgsl.ts'
import { SPATIAL_AA_BINDINGS } from './spatialAntiAliasingWgsl.ts'
import { FUSED_FLATTEN_SLOTS } from '../../modules/effects/motionBlur/flattenWgsl.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import type { FusedFlatten } from '../../modules/effects/motionBlur/motionBlurLayout.ts'

/** What the analysis reads of the frame (`TaaInputs`), in its groups' identity order. */
const ANALYSIS_INPUTS = [
  'current',
  'depth',
  'vectors',
  'translucency',
  'responsive',
  'layerMotion',
  'distortion',
] as const

/** What a group is made of: the device, the layouts and the uniform and sampler its groups name. */
type Context = {
  device: GPUDevice
  layouts: AnalysisLayouts
  uniform: GPUBuffer
  sampler: GPUSampler
}

/** What the nearest velocity names: the depth, the velocity stage's vectors, the
 *  responsiveness of the layers over each pixel and the targets. */
const velocityEntries = ({ uniform }: Context, inputs: TaaInputs, t: AnalysisTargetViews) =>
  namedEntries(VELOCITY_BINDINGS, {
    view: { buffer: uniform },
    depth: inputs.depth,
    closest: t.closest,
    marks: t.marks,
    occluders: { buffer: t.occluders },
    vectors: inputs.vectors,
    responsive: inputs.responsive!,
    jacobian: t.jacobian,
    boundary: t.boundary,
  })

/** The group of the nearest velocity. */
const velocityGroup = (context: Context, inputs: TaaInputs, t: AnalysisTargetViews) =>
  context.device.createBindGroup({
    layout: context.layouts.velocity,
    entries: velocityEntries(context, inputs, t),
  })

/** The group of the nearest velocity that also flattens the motion blur's motion: the same, and the
 *  blur's uniform, the flattened motion and the tile ranges it writes. */
const fusedVelocityGroup = (
  context: Context,
  inputs: TaaInputs,
  t: AnalysisTargetViews,
  flatten: FusedFlatten,
) =>
  context.device.createBindGroup({
    layout: context.layouts.fusedVelocity(flatten.variant),
    entries: [
      ...velocityEntries(context, inputs, t),
      ...namedEntries(FUSED_FLATTEN_SLOTS, {
        params: { buffer: flatten.params },
        flat: flatten.flat,
        tiles: flatten.tiles,
        ...(flatten.tilesSecond && { tilesSecond: flatten.tilesSecond }),
      }),
    ],
  })

/** The group of the reprojection: the velocity stage's vectors and depth, the image, the
 *  translucency, the layers' motion and the distortion's offsets, and the targets. */
const reprojectGroup = (
  { device, layouts, uniform }: Context,
  inputs: TaaInputs,
  t: AnalysisTargetViews,
) =>
  device.createBindGroup({
    layout: layouts.reproject,
    entries: namedEntries(REPROJECT_BINDINGS, {
      view: { buffer: uniform },
      marks: t.marks,
      closest: t.closest,
      vectors: inputs.vectors,
      occluders: { buffer: t.occluders },
      word: t.reprojected,
      field: t.field,
      prevThin: t.thinHistory,
      depth: inputs.depth,
      current: inputs.current,
      sceneColor: { buffer: t.sceneColor },
      luma: t.luma,
      translucency: inputs.translucency!,
      layerMotion: inputs.layerMotion!,
      distortion: inputs.distortion!,
    }),
  })

/** The group of the thin geometry detection. */
const thinGroup = (
  { device, layouts, uniform }: Context,
  inputs: TaaInputs,
  t: AnalysisTargetViews,
) =>
  device.createBindGroup({
    layout: layouts.thin,
    entries: namedEntries(THIN_GEOMETRY_BINDINGS, {
      view: { buffer: uniform },
      depth: inputs.depth,
      luma: t.measureLuma,
      coverage: t.measureCoverage,
      marks: t.marks,
      word: t.reprojected,
      thinOut: t.thin,
    }),
  })

/** The group of the thin geometry's weight relaxation. */
const relaxationGroup = (
  { device, layouts, uniform }: Context,
  inputs: TaaInputs,
  t: AnalysisTargetViews,
) =>
  device.createBindGroup({
    layout: layouts.relaxation,
    entries: namedEntries(THIN_RELAXATION_BINDINGS, {
      view: { buffer: uniform },
      thin: t.thin,
      current: inputs.current,
      translucency: inputs.translucency!,
      maskOut: t.thinMask,
      historyOut: t.thinHistory,
    }),
  })

/** The group of the shading rejection reading the shading histories of the frames `previous` and
 *  `resurrection` of `slices` and writing the one of the frame `current`, reading the flicker
 *  history of slot `flicker` while it writes the other, and the colour history `color` of the frame
 *  `previous`. */
function rejectShadingGroup(
  { device, layouts, uniform, sampler }: Context,
  inputs: TaaInputs,
  t: AnalysisTargetViews,
  { previous, resurrection, current }: FrameSlices,
  flicker: number,
  color: GPUTextureView,
) {
  return device.createBindGroup({
    layout: layouts.rejectShading,
    entries: namedEntries(REJECT_SHADING_BINDINGS, {
      view: { buffer: uniform },
      current: inputs.current,
      translucency: inputs.translucency!,
      word: t.reprojected,
      prevGuide: t.guides[previous],
      resurrectGuide: t.guides[resurrection],
      historySampler: sampler,
      nearestSampler: postSamplers(device).point,
      vectors: inputs.vectors,
      marks: t.marks,
      thin: t.thinMask,
      thinHistory: t.thinHistory,
      depth: inputs.depth,
      guideOut: t.guides[current],
      rejection: t.rejection,
      field: t.field,
      prevFlicker: t.flickers[flicker],
      measuredLuma: t.measureLuma,
      flickerOut: t.flickers[1 - flicker],
      layerMotion: inputs.layerMotion!,
      distortion: inputs.distortion!,
      colorHistory: color,
    }),
  })
}

/** What one identity of the inputs holds: the groups that do not depend on the frames' slots, and
 *  the shading rejection's, which does — by the frames read and written and the flicker history
 *  read, beside the colour history it names —, as they were made. */
interface HeldGroups {
  groups: GPUBindGroup[]
  rejectShading: Map<number, { color: GPUTextureView; group: GPUBindGroup }>
  /** The nearest velocity's that flattens the blur's motion, by the image it flattens into. */
  fused: Map<
    GPUTextureView,
    {
      params: GPUBuffer
      tiles: GPUTextureView
      tilesSecond: GPUTextureView | undefined
      group: GPUBindGroup
    }
  >
}

/** The group of the spatial anti-aliaser: the LDR luma the reprojection wrote, the rejection and
 *  the reprojection word it reads, the target it stores to and the occluder words it empties. */
const antiAliasGroup = ({ device, layouts, uniform }: Context, t: AnalysisTargetViews) =>
  device.createBindGroup({
    layout: layouts.antiAlias,
    entries: namedEntries(SPATIAL_AA_BINDINGS, {
      luma: t.luma,
      view: { buffer: uniform },
      rejection: t.rejection,
      word: t.reprojected,
      out: t.antiAliasing,
      occluders: { buffer: t.occluders },
    }),
  })

/** The place of the group the slots of the frames decide, in the order of the dispatches. */
const REJECT_SHADING_AT = 4

/** The groups of a new identity of the inputs: those that do not depend on the frames' slots, the
 *  shading rejection's left to `of` (`REJECT_SHADING_AT`). */
function heldGroupsOf(context: Context, inputs: TaaInputs, t: AnalysisTargetViews): HeldGroups {
  const placed = undefined as never
  return {
    groups: [
      velocityGroup(context, inputs, t),
      reprojectGroup(context, inputs, t),
      thinGroup(context, inputs, t),
      relaxationGroup(context, inputs, t),
      placed,
      antiAliasGroup(context, t),
    ],
    rejectShading: new Map(),
    fused: new Map(),
  }
}

/** The group of the nearest velocity that flattens the blur's motion into `flatten`, made once for
 *  each image it flattens into and again where any view it binds is another (the tiles too, not
 *  only the flat image). */
function fusedGroupOf(
  context: Context,
  { fused }: HeldGroups,
  inputs: TaaInputs,
  t: AnalysisTargetViews,
  flatten: FusedFlatten,
) {
  let made = fused.get(flatten.flat)
  const { params, tiles, tilesSecond } = flatten
  if (!made || made.params !== params || made.tiles !== tiles || made.tilesSecond !== tilesSecond) {
    // One blur flattens here: the images it left are gone.
    fused.clear()
    made = { params, tiles, tilesSecond, group: fusedVelocityGroup(context, inputs, t, flatten) }
    fused.set(flatten.flat, made)
  }
  return made.group
}

/**
 * THE GROUPS OF THE ANALYSIS'S DISPATCHES that name the frame's inputs, in the order of their
 * pipelines: one set for each identity of the inputs, two held — the lit image is one of two
 * targets taking turns —, made again where what they name moved (`of`) and forgotten with the
 * targets they name (`clear`). The shading rejection's, which names the shading histories of the
 * frames, the flicker histories and the last image's colour history, is made once for each slots the
 * history walks (`FrameSlices`) and flicker history it reads, and again where the colour history of
 * those slots is another (the history's frames made again).
 */
export function createAnalysisGroups(
  device: GPUDevice,
  layouts: AnalysisLayouts,
  uniform: GPUBuffer,
  sampler: GPUSampler,
) {
  const identity = createWebgpuBindIdentity(2)
  /** Per identity slot: each dispatch's group. */
  const held: (HeldGroups | undefined)[] = []
  const context: Context = { device, layouts, uniform, sampler }
  return {
    /** The groups naming the frame's `inputs` and the targets `t`, for the frames of `slices`, the
     *  flicker history of slot `flicker` read and the history's frames `history` (`HistoryFrame`). */
    of(
      inputs: TaaInputs,
      t: AnalysisTargetViews,
      slices: FrameSlices,
      flicker: number,
      history: readonly HistoryFrame[],
    ) {
      const { next } = identity
      for (let i = 0; i < ANALYSIS_INPUTS.length; i++) next[i] = inputs[ANALYSIS_INPUTS[i]]
      const moved = identity.moved()
      let kept = held[identity.slot]
      if (moved || !kept) held[identity.slot] = kept = heldGroupsOf(context, inputs, t)
      const { groups } = kept
      const frames = t.guides.length
      const key =
        ((slices.previous * frames + slices.resurrection) * frames + slices.current) * 2 + flicker
      const color = history[slices.previous].color
      let made = kept.rejectShading.get(key)
      if (!made || made.color !== color) {
        made = { color, group: rejectShadingGroup(context, inputs, t, slices, flicker, color) }
        kept.rejectShading.set(key, made)
      }
      groups[REJECT_SHADING_AT] = made.group
      return groups
    },
    /** The group of the nearest velocity that flattens the blur's motion into `flatten`, for the
     *  inputs the last `of` was asked. */
    fused(inputs: TaaInputs, t: AnalysisTargetViews, flatten: FusedFlatten) {
      return fusedGroupOf(context, held[identity.slot]!, inputs, t, flatten)
    },
    clear() {
      identity.clear()
      held.length = 0
    },
  }
}
