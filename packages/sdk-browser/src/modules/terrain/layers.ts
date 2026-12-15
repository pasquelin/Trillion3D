import { clamp, isShare } from '../../../../math/src/scalar/reals.ts'
import { checkedRegion, terrainRefusal, type TerrainRegion } from './grid.ts'
import { MAX_TERRAIN_LAYERS } from '../../../../sdk-core/src/modules/terrain/terrainOptions.ts'
import type { TerrainSamples } from './samples.ts'

/** What a quad is made of for the physics, rays and contacts: the physical material of a layer. */
export type TerrainPhysicalMaterial = {
  /** Its name, which `surfaceAt` gives back at the point a ray or a contact met: a footstep's
   *  sound, a tyre's grip. */
  name: string
  /** Friction, 0 and up. Left out, the world's default, 0.7. */
  friction?: number
  /** Restitution (bounciness), 0 to 1. Left out, the world's default, 0. */
  restitution?: number
  /** The share of a sliding tyre's rubber it keeps, 0 to 1 (the tyre marks, `world.marks`): 1 a
   *  road, near 0 a loose or soft ground. Left out, 1. */
  rubber?: number
  /** The share of print a loaded tyre or track presses into it, 0 to 1: 0 a hard ground, 0.5 sand,
   *  0.6 snow, 0.8 mud (`PHYSICS_MATERIALS`). Left out, 0. */
  print?: number
}

/** A painted layer: its weight a sample, blended in the surface (`blendLayers`), and what its quads
 *  are made of where it dominates — or, a mask (`mask`), a weight painted for what reads it alone. */
export type TerrainLayer = {
  /** Its name. */
  name: string
  /** A layer painted only to be read by what names it — a grass's `layer` or `heightLayer`: a
   *  mown strip, a path —, never drawn: `blendLayers` takes no input for it and leaves it out of
   *  the mix, it dominates no quad (`surfaceAt`, the physics), and it takes no `blend`,
   *  `physicalMaterial` nor `minimumWeight` (refused by name). @defaultValue false */
  mask?: boolean
  /** How the surface mixes it: by its weight, by its weight raised by its height, or over the
   *  others by its weight. @defaultValue "weight" */
  blend?: 'weight' | 'height' | 'alpha'
  /** What its quads are made of where it dominates. Left out, the terrain's. */
  physicalMaterial?: TerrainPhysicalMaterial
  /** The least weight, 0 to 1, that lets it dominate a quad for the physics
   *  @defaultValue 0 */
  minimumWeight?: number
}

/** `material` checked: none, or named, its friction a number from 0 up, its restitution, rubber
 *  and print within 0 to 1 — what the physics and the tyre marks take
 *  (`PhysicsHeightField.materials`); a frozen copy of its own, so a page writing into its record
 *  later moves none of what the physics, the surface and a save read. */
export function checkedPhysicalMaterial(
  material: TerrainPhysicalMaterial | undefined,
): Readonly<TerrainPhysicalMaterial> | undefined {
  if (material === undefined) return material
  const { name, friction = 0, restitution = 0, rubber = 1, print = 0 } = material
  if (
    typeof name !== 'string' ||
    !(Number.isFinite(friction) && friction >= 0) ||
    !isShare(restitution) ||
    !isShare(rubber) ||
    !isShare(print)
  )
    throw terrainRefusal(
      'a physical material is named, its friction 0 and up, its restitution, rubber and print within 0 to 1',
      { material },
    )
  return Object.freeze({ ...material })
}

/** The fields of a layer drawn in the surface, none a mask's (`TerrainLayer.mask`). */
const DRAWN_FIELDS = ['blend', 'physicalMaterial', 'minimumWeight'] as const

/** `layer` refused by name unless its `mask` is left out, `true` or `false`, and a mask gives none
 *  of the fields of a layer drawn (`DRAWN_FIELDS`). */
function checkedMask(layer: TerrainLayer) {
  const { mask } = layer
  if (mask !== undefined && typeof mask !== 'boolean')
    throw terrainRefusal('a layer’s `mask` is true or false', { name: layer.name, mask })
  if (mask)
    for (const field of DRAWN_FIELDS)
      if (layer[field] !== undefined)
        throw terrainRefusal(`a mask layer is never drawn: \`${field}\` is a drawn layer’s`, {
          name: layer.name,
          [field]: layer[field],
        })
}

/** `layers` checked: named, at most `MAX_TERRAIN_LAYERS`, weights within 0 to 1, each physical
 *  material too (`checkedPhysicalMaterial`), a mask none of a drawn layer's fields
 *  (`checkedMask`). Frozen copies, the list and each layer with its physical material: what a
 *  layer is — a mask, its least weight (`TerrainSamples.leastSums`), what the physics and a save
 *  read — is set at the terrain's making and never moves. */
export function checkedLayers(
  layers: readonly TerrainLayer[] | undefined,
): readonly TerrainLayer[] {
  const list = layers ?? []
  if (list.length > MAX_TERRAIN_LAYERS)
    throw terrainRefusal(`at most ${MAX_TERRAIN_LAYERS} layers`, { layers: list.length })
  const checked = list.map((layer) => {
    if (typeof layer.name !== 'string' || !isShare(layer.minimumWeight ?? 0))
      throw terrainRefusal('a layer is named and its minimumWeight lies within 0 to 1', { layer })
    const physicalMaterial = checkedPhysicalMaterial(layer.physicalMaterial)
    checkedMask(layer)
    return Object.freeze(physicalMaterial ? { ...layer, physicalMaterial } : { ...layer })
  })
  return Object.freeze(checked)
}

/** `layer` of `data`, or a refusal. */
function checkedLayer(data: TerrainSamples, layer: number) {
  if (!(layer >= 0 && layer < data.layers.length))
    throw terrainRefusal(`no layer ${layer}`, { layer })
  return layer
}

/** The weights (0 to 1) of layer `layer` over the samples of `region`, row by row along x: the
 *  layer and the region checked before the list is made. */
export function readLayerWeights(data: TerrainSamples, layer: number, region: TerrainRegion) {
  const { samplesX, samplesZ } = data.grid,
    count = data.layers.length
  checkedRegion(region, samplesX, samplesZ, 'weights')
  checkedLayer(data, layer)
  const out = new Float32Array(region.width * region.depth)
  for (let j = 0; j < region.depth; j++)
    for (let i = 0; i < region.width; i++) {
      const at = (region.z + j) * samplesX + region.x + i
      out[j * region.width + i] = data.weights[at * count + layer] / 255
    }
  return out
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
  checkedLayer(data, layer)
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
 * samples, at least its `minimumWeight` on average — a mask never, its least sum past any weight
 * (`TerrainSamples.leastSums`) —; -1 for none (the terrain's own material).
 */
export function dominantLayer(data: TerrainSamples, i: number, j: number) {
  const { weights, leastSums } = data,
    count = leastSums.length,
    below = data.grid.samplesX * count
  let best = -1,
    most = 0
  // Layer `l`'s weight at the quad's four corners: `c`, `c` a sample along x, a row along z, both.
  for (let l = 0, c = (j * data.grid.samplesX + i) * count; l < count; l++, c++) {
    const sum = weights[c] + weights[c + count] + weights[c + below] + weights[c + below + count]
    if (sum > most && sum >= leastSums[l]) {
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
