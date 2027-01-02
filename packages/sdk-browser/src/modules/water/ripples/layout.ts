import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'

/**
 * THE FINE RIPPLES OF THE WATER (`thinWaterRipples`): small waves too short for the mesh, which turn the normal of the surface and
 * carry it nowhere. Two layers of one kind of image, the slopes of a noise that tiles, slide over the water: the near layer and one
 * wider, slower to repeat, in its own direction. Their sum repeats nowhere: the ratio of the two tiles is no fraction, and neither
 * lies along the other. The water's fragment, the front layer and the caustics' map read the same slopes at the same point.
 */

/** The format of the water's own images, these and the caustics' map, whose levels one program makes (`../levels.ts`). */
export const WATER_LEVELS_FORMAT: GPUTextureFormat = 'rgba16float'
/** Texels a side of an image, the noises it holds, one a layer, and its levels, down to the texel that holds the mean. */
export const RIPPLE_SIDE = 256
export const RIPPLE_LAYERS = 2
export const RIPPLE_LEVELS = 9
export const RIPPLE_TEXTURE = {
  size: [RIPPLE_SIDE, RIPPLE_SIDE, RIPPLE_LAYERS],
  format: WATER_LEVELS_FORMAT,
  mipLevelCount: RIPPLE_LEVELS,
}
/** The noises an image sums: the cells of each across the image, and the share of the slope it brings. */
export const RIPPLE_OCTAVES = [
  { cells: 6, slope: 0.6 },
  { cells: 12, slope: 0.8 },
  { cells: 24, slope: 0.55 },
] as const
/** What takes the slope of that sum to 1, root mean square. */
export const RIPPLE_GAIN = 0.766
/** The width of the near layer's tile over the wide one's. */
export const RIPPLE_RATIO = 0.381966
/** The way each layer slides over the water, radians from x to z, along which its tile lies. */
export const RIPPLE_TURNS = [0.6, 2.7] as const
/** The share of each layer's slope: the squares of the two sum to 1, so the slope is as steep as either image's. */
export const RIPPLE_SHARE = Math.SQRT1_2

/** The group the water's fragments read the images from, after the water's own, and its bindings; the last in the front layer's
 *  stage alone, whose group holds where the ripples lie: the water's own programs read it from their view (`WaterParams`), their
 *  fragments holding every uniform WebGPU guarantees a stage. */
export const RIPPLE_GROUP = 3
export const RIPPLE_BINDINGS = { images: 0, sampler: 1, params: 2 } as const
/** The rest levels a view's ripples lie on. */
export const RIPPLE_WATERS = 4
/** Where the ripples lie: where their layers are read, the rest levels of the water and how far its crests reach from each, the
 *  tiles a metre and the slope. */
export const RIPPLE_FIELDS = [
  ['rippleSlide', 'vec4f'],
  ['rippleLevels', 'vec4f'],
  ['rippleReaches', 'vec4f'],
  ['ripplePerMetre', 'f32'],
  ['rippleStrength', 'f32'],
] as const
/** That alone, as the front layer's stage reads it. */
export const RIPPLE_LAYOUT = fieldLayout('WaterRipples', RIPPLE_FIELDS)
