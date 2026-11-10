import { clamp } from '../../../math/src/scalar/reals.ts'
import { checkedRegion, terrainRefusal, type TerrainRegion } from './grid.ts'
import { MAX_TERRAIN_LAYERS } from '../../../sdk-core/src/contracts/terrainOptions.ts'
import type { TerrainSamples } from './samples.ts'

/** What a quad is made of for the physics, rays and contacts: the reference's physical material
 *  of a layer info (`ULandscapeLayerInfoObject::PhysMaterial`). */
export type TerrainPhysicalMaterial = {
  /** The name rays and contacts give back: a footstep's sound, a tyre's grip. */
  name: string
  /** Friction, 0 and up. Left out, the world's default, 0.7. */
  friction?: number
  /** Restitution (bounciness), 0 to 1. Left out, the world's default, 0. */
  restitution?: number
}

/** A painted layer: its weight a sample, blended in the surface (`blendLayers`), and what its quads
 *  are made of where it dominates. */
export type TerrainLayer = {
  /** Its name. */
  name: string
  /** How the surface mixes it (the reference's `LB_WeightBlend`, `LB_HeightBlend`,
   *  `LB_AlphaBlend`): by its weight, by its weight raised by its height, or over the others by
   *  its weight. @defaultValue "weight" */
  blend?: 'weight' | 'height' | 'alpha'
  /** What its quads are made of where it dominates. Left out, the terrain's. */
  physicalMaterial?: TerrainPhysicalMaterial
  /** The least weight, 0 to 1, that lets it dominate a quad for the physics
   *  (`MinimumCollisionRelevanceWeight`). @defaultValue 0 */
  minimumWeight?: number
}

/** `layers` checked: named, at most `MAX_TERRAIN_LAYERS`, weights within 0 to 1. */
export function checkedLayers(layers: readonly TerrainLayer[] | undefined) {
  const list = layers ?? []
  if (list.length > MAX_TERRAIN_LAYERS)
    throw terrainRefusal(`at most ${MAX_TERRAIN_LAYERS} layers`, { layers: list.length })
  for (const layer of list) {
    const minimum = layer.minimumWeight ?? 0
    if (typeof layer.name !== 'string' || !(minimum >= 0 && minimum <= 1))
      throw terrainRefusal('a layer is named and its minimumWeight lies within 0 to 1', { layer })
  }
  return list.map((layer) => ({ ...layer }))
}

/** `weights` (0 to 1, row by row along x) written over the samples of `region` of layer `layer`. */
export function writeLayerWeights(
  data: TerrainSamples,
  layer: number,
  region: TerrainRegion,
  weights: ArrayLike<number>,
) {
  const { samplesX, samplesZ } = data.grid,
    count = data.layers.length
  if (!(layer >= 0 && layer < count)) throw terrainRefusal(`no layer ${layer}`, { layer })
  checkedRegion(region, samplesX, samplesZ, 'weights', { length: weights.length, stride: 1 })
  for (let j = 0; j < region.depth; j++)
    for (let i = 0; i < region.width; i++) {
      const at = (region.z + j) * samplesX + region.x + i,
        weight = clamp(weights[j * region.width + i], 0, 1)
      data.weights[at * count + layer] = Math.round(weight * 255)
    }
}

/**
 * The layer that dominates quad `(i, j)` for the physics: the one of most weight over its four
 * samples, at least its `minimumWeight` on average; -1 for none (the terrain's own material).
 */
export function dominantLayer(data: TerrainSamples, i: number, j: number) {
  const { samplesX } = data.grid,
    { layers, weights } = data,
    count = layers.length
  let best = -1,
    most = 0
  const corner = j * samplesX + i
  for (let l = 0; l < count; l++) {
    const sum =
      weights[corner * count + l] +
      weights[(corner + 1) * count + l] +
      weights[(corner + samplesX) * count + l] +
      weights[(corner + samplesX + 1) * count + l]
    if (sum > most && sum >= 4 * 255 * (layers[l].minimumWeight ?? 0)) {
      best = l
      most = sum
    }
  }
  return best
}

/** What a point is made of (`Terrain.surfaceAt`). */
export type TerrainSurface = {
  /** The quad under the point, along x and z. */
  readonly quad: readonly [number, number]
  /** The layer dominating it (`dominantLayer`), -1 for none. */
  readonly layer: number
  /** Its name, none for no layer. */
  readonly name: string | undefined
  /** What the quad is made of: its layer's, else its component's, else the terrain's. */
  readonly physicalMaterial: TerrainPhysicalMaterial | undefined
}

/** The quad under local point `(x, z)` (metres), none outside the terrain. */
export function quadAt(data: TerrainSamples, x: number, z: number) {
  const { quad, samplesX, samplesZ } = data.grid
  const i = Math.floor(x / quad),
    j = Math.floor(z / quad)
  if (!(x >= 0 && z >= 0) || i > samplesX - 1 || j > samplesZ - 1) return undefined
  return [Math.min(i, samplesX - 2), Math.min(j, samplesZ - 2)] as const
}
