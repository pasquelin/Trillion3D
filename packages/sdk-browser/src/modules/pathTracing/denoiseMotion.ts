import {
  DN_MIP_STEP,
  DN_SLICES,
  blurSize,
  removesSelfOffset,
  usesSubPixel,
  usesTotalVariation,
} from './denoiseParams.ts'
import { DN_FLAG_SUBPIXEL, DN_FLAG_TOTAL_VARIATION } from './denoiseMotionWgsl.ts'
import type { DenoisePasses } from './denoisePasses.ts'
import type { DenoiseGpu, DenoiseMotion } from './denoiseGpu.ts'
import type { DenoisePipelines } from './denoisePipelines.ts'
import type { PathTracingSettings } from './framePlan.ts'

/** What the motion estimate is run with. */
export interface MotionContext {
  readonly passes: DenoisePasses
  readonly pipelines: DenoisePipelines
  readonly dgpu: DenoiseGpu
  readonly motion: DenoiseMotion
  readonly settings: PathTracingSettings
}

/** The width of level `level` of the view of `size`, and its height. */
const widthAt = (size: readonly [number, number], level: number) => Math.max(size[0] >> level, 1)
const heightAt = (size: readonly [number, number], level: number) => Math.max(size[1] >> level, 1)

/** The pyramid of `levels` (a view of each level of its texture) made from `source`: the first level a copy, each of the others the
 *  bilinear half of the one before. */
export function fillPyramid(
  { passes, pipelines, dgpu }: MotionContext,
  levels: readonly GPUTextureView[],
  source: GPUTextureView,
) {
  passes.bind(source, levels[0]!)
  passes.run(pipelines.mip, dgpu.size[0], dgpu.size[1])
  for (let level = 1; level < levels.length; level++) {
    passes.bind(levels[level - 1]!, levels[level]!)
    passes.run(pipelines.mip, widthAt(dgpu.size, level), heightAt(dgpu.size, level))
  }
}

/** The distances of a level, blurred layer by layer: horizontal-and-vertical pairs of 3 by 3 taps, as many as the level asks (`blurSize`). */
function blurDistances(
  { passes, pipelines, motion }: MotionContext,
  mip: number,
  width: number,
  height: number,
) {
  const blur = motion.views.blur[mip]!
  for (let layer = 0; layer < DN_SLICES; layer++) {
    const distances = motion.views.distanceLayers[layer]![mip]!
    for (let at = 0; at < blurSize(mip); at++) {
      passes.params.mip = mip
      passes.bind(distances, blur)
      passes.run(pipelines.blur, width, height)
      passes.params.mip = mip
      passes.bind(blur, distances)
      passes.run(pipelines.blur, width, height)
    }
  }
}

/** The distances of the 25 shifts of `newer` against `older` at a level, blurred, then the best shift merged into the level of
 *  `target` (a view of each level) with the motion `previous` (the level two coarser) added. */
function alignAndMerge(
  context: MotionContext,
  mip: number,
  patchId: number,
  older: GPUTextureView,
  newer: GPUTextureView,
  previous: GPUTextureView,
  target: readonly GPUTextureView[],
) {
  const { passes, pipelines, motion, settings, dgpu } = context
  const width = widthAt(dgpu.size, mip),
    height = heightAt(dgpu.size, mip)
  passes.params.mip = mip
  passes.params.metric = settings.pathTracingTemporalDenoiserDistanceMetrics
  passes.bind(previous, older, newer, motion.views.distanceLevels[mip]!)
  passes.run(pipelines.align, width, height, DN_SLICES)
  blurDistances(context, mip, width, height)
  passes.params.mip = mip
  passes.params.patchId = patchId
  passes.params.flags =
    (usesSubPixel(settings, mip) ? DN_FLAG_SUBPIXEL : 0) |
    (usesTotalVariation(settings, mip) ? DN_FLAG_TOTAL_VARIATION : 0)
  passes.bind(previous, motion.views.distances, target[mip]!)
  passes.run(pipelines.merge, width, height)
}

/**
 * THE MOTION OF THE NEWER IMAGE AGAINST THE OLDER, level by level down the pyramid, two levels at a time (the coarsest first): at each, the image's own motion against itself when the level asks (its
 * error is what the sub-pixel fit leaves), the motion of the newer image against the older one, searched around where the coarser level pointed, and the first minus the second. The `patchId`th best match is
 * taken at the finest levels (more than one patch is the bilateral accumulation of several candidates). Returns the finest level's texture, the motion with its distance to the match and its total variation.
 */
export function estimateMotion(context: MotionContext, patchId: number) {
  const { passes, pipelines, motion, settings, dgpu } = context
  const { views } = motion
  const older = views.olderWhole,
    newer = views.newerWhole,
    empty = dgpu.emptyView
  const levels = motion.offsets.mipLevelCount
  for (let mip = levels - 1; mip >= 0; mip -= DN_MIP_STEP) {
    const previous = mip === levels - 1 ? empty : views.offsets[mip + DN_MIP_STEP]!
    const own = removesSelfOffset(settings, mip)
    if (own) alignAndMerge(context, mip, patchId, older, older, empty, views.own)
    alignAndMerge(context, mip, patchId, older, newer, previous, own ? views.merged : views.offsets)
    if (own) {
      passes.params.mip = mip
      passes.bind(views.merged[mip]!, views.own[mip]!, views.offsets[mip]!)
      passes.run(pipelines.subtract, widthAt(dgpu.size, mip), heightAt(dgpu.size, mip))
    }
  }
  return motion.offsets
}
