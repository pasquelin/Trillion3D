import { clamp } from '../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import {
  DEFAULT_LIGHTING_CHANNELS,
  lightingChannelMask,
} from '../../../../sdk-core/src/contracts/lightingChannelsAbi.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import type { BoxSphere } from './boxSphere.ts'

/** The deep shadows an image draws at most, one for each light and macro group that meet. */
export const HAIR_DEEP_SHADOW_MAX_SLOTS = 32
/** The sizes of tile the atlas holds, a power of two each from the least: this many. */
export const HAIR_DEEP_SHADOW_TILE_BINS = 6
/** The least a light's frustum reaches in front of a group, in metres: the reference's centimetre. */
export const HAIR_DEEP_SHADOW_MIN_NEAR = 0.01
/** The words of a slot's light (`DeepLight`). */
export const HAIR_DEEP_SHADOW_LIGHT_WORDS = 8
/** The bytes of a slot's view info (`DeepShadowViewInfo`). */
export const HAIR_DEEP_SHADOW_VIEW_INFO_BYTES = 160

/** The settings of the deep shadows (`hairDeepShadow*`, `hairShadowRasterizationScale`). */
export interface HairDeepShadowSettings {
  readonly resolution: number
  readonly minResolution: number
  /** The widest half frustum of a local light, in radians. */
  readonly maxHalfFov: number
  readonly aabbScale: number
  /** The scale of the least width a strand is drawn with in the shadow views. */
  readonly rasterizationScale: number
  readonly kernelType: number
  readonly kernelAperture: number
  readonly densityScale: number
  readonly depthBiasScale: number
}

/** A light that draws a deep shadow: where it is, or the way it shines, and how its layers are spread. */
export interface HairDeepShadowLight {
  readonly directional: boolean
  /** The direction a directional light shines in, or the place a local one is, in metres. */
  readonly vector: readonly [number, number, number]
  /** 0 spreads the four layers evenly, 1 gathers them near the front. */
  readonly layerDistribution: number
  /** A local light's reach in metres, 0 for none. */
  readonly range: number
  readonly lightChannels: number
}

/** The properties of a light that say whether it draws a deep shadow (`castHairDeepShadow`, off) and how its
 *  layers are spread (`hairDeepShadowLayerDistribution`, 0.5). */
type DeepShadowSource = SceneLight & {
  castHairDeepShadow?: boolean
  hairDeepShadowLayerDistribution?: number
}

/** The default spread of the layers of a deep shadow. */
const HAIR_DEEP_SHADOW_LAYER_DISTRIBUTION = 0.5

/**
 * The depths of the four layers of a deep shadow, in the clip space before it is reversed: the fifths of
 * the range, raised to an exponent that goes from 1 (an even spread) to 6.2 (layers gathered near the front)
 * with `distribution`. Written into `into` from `at` where given (an image's block, which makes
 * nothing), else into a list of their own.
 */
export function deepShadowLayerDepths(distribution: number): number[]
export function deepShadowLayerDepths<T extends { [at: number]: number }>(
  distribution: number,
  into: T,
  at?: number,
): T
export function deepShadowLayerDepths(
  distribution: number,
  into: { [at: number]: number } = [0, 0, 0, 0],
  at = 0,
) {
  const exponent = clamp(distribution, 0, 1) * 5.2 + 1
  for (let layer = 0; layer < 4; layer++) into[at + layer] = LAYER_FIFTHS[layer]! ** exponent
  return into
}

/** The fifths of the range the four layers lie at before the exponent (`deepShadowLayerDepths`). */
const LAYER_FIFTHS = [0.2, 0.4, 0.6, 0.8] as const

/** Whether `source` draws a deep shadow (`castHairDeepShadow`). */
const castsDeepShadow = (source: SceneLight) => !!(source as DeepShadowSource).castHairDeepShadow

/** Whether `source` has a way it shines (a directional light) or a place (a local one): what the strands read it by. */
const hasPlace = (source: SceneLight) =>
  !!(source.kind === 'directional' ? source.direction : source.position)

/** A light as the strands read it, written in place (`strandLightOf`): a record a frame keeps from one image to the next. */
export interface StrandLight extends HairDeepShadowLight {
  directional: boolean
  readonly vector: [number, number, number]
  layerDistribution: number
  range: number
  lightChannels: number
}

/** A light of nothing yet, for `strandLightOf` to write. */
export const blankStrandLight = (): StrandLight => ({
  directional: false,
  vector: [0, 0, 0],
  layerDistribution: 0,
  range: 0,
  lightChannels: 0,
})

/** Whether `light` draws a deep shadow: it casts one and has a way or a place. */
export const drawsDeepShadow =(light: SceneLight) => castsDeepShadow(light) && hasPlace(light)

/** The light `source` as the passes over the strands read it, in the camera's translated world (`eye` at the origin): a
 *  directional light by the way it shines, a local one by its place, written into `into` (an image's record, which makes
 *  nothing; a record of its own where none is given); none for a light that has neither. */
export function strandLightOf(
  source: SceneLight,
  eye: ArrayLike<number>,
  into: StrandLight = blankStrandLight(),
): StrandLight | undefined {
  const light = source as DeepShadowSource
  const directional = light.kind === 'directional'
  const at = directional ? light.direction : light.position
  if (!at) return undefined
  into.directional = directional
  for (let axis = 0; axis < 3; axis++)
    into.vector[axis] = directional ? at[axis]! : at[axis]! - eye[axis]!
  into.layerDistribution =
    light.hairDeepShadowLayerDistribution ?? HAIR_DEEP_SHADOW_LAYER_DISTRIBUTION
  into.range = directional ? 0 : (light.range ?? 0)
  into.lightChannels = lightingChannelMask(light.lightingChannels ?? DEFAULT_LIGHTING_CHANNELS)
  return into
}

/** The lights of `lights` that draw a deep shadow: those that cast one (`strandLightOf`), written into the records of `found`
 *  (an image's list, refilled in place: a record is made only where the list grows). Directional lights shine over the whole
 *  scene, a local light over its range. */
export function deepShadowLights(
  lights: readonly { readonly light: SceneLight }[],
  eye: ArrayLike<number>,
  found: StrandLight[] = [],
): StrandLight[] {
  let count = 0
  for (let at = 0; at < lights.length; at++) {
    const light = lights[at]!.light
    if (drawsDeepShadow(light)) strandLightOf(light, eye, (found[count++] ??= blankStrandLight()))
  }
  found.length = count
  return found
}

/** The place, among the deep shadows' lights of `lights` (`deepShadowLights`), of the light named `id`; none where it draws
 *  none. A walk: an image asks it making nothing. */
export function deepShadowIndex(lights: readonly { readonly light: SceneLight }[], id: string) {
  let index = 0
  for (let at = 0; at < lights.length; at++) {
    const light = lights[at]!.light
    if (!drawsDeepShadow(light)) continue
    if (light.id === id) return index
    index++
  }
  return undefined
}

/** Whether `light` reaches the macro group of `bounds`: a directional light always, a local one when its
 *  range meets the group's sphere. */
export function deepShadowReaches(light: HairDeepShadowLight, bounds: BoxSphere) {
  if (light.directional || !(light.range > 0)) return true
  const { sphere } = bounds
  const distance = length3(
    sphere[0]! - light.vector[0],
    sphere[1]! - light.vector[1],
    sphere[2]! - light.vector[2],
  )
  return distance <= light.range + sphere[3]!
}
