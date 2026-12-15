import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { groupDrawn, weightsParameter } from './layerTextures.ts'
import type { TerrainLayer } from './layers.ts'
import { terrainRefusal } from './grid.ts'

/** A wire of a material graph (`g.constant`, `g.textureSample`…). */
export type Pin = ReturnType<MaterialGraph['constant']>

/** The texture a weights parameter holds until a component's instance gives it its own: no layer. */
const NO_WEIGHTS = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
NO_WEIGHTS.colorSpace = 'linear'

/** The weights of layers `4 · group` to `4 · group + 3`, read in `g` from the component's texture
 *  (`weightsParameter`) at `uv`, the vertex's texel coordinate (`texCoord(0)`): one read, its
 *  channels `'rgba'` the four layers' weights. */
export const weightsRead = (g: MaterialGraph, group: number, uv: Pin = g.texCoord(0)) =>
  g.textureSample(undefined, {
    texture: g.textureParameter(weightsParameter(group), NO_WEIGHTS),
    uv,
  })

/** The weight of each layer of `layers` drawn, read in `g` from the component's textures at the
 *  vertex's texel coordinate (`texCoord(0)`): one read a four layers holding one drawn — none for a
 *  four of masks alone —, a mask's weight none (`TerrainLayer.mask`). */
function layerWeightPins(g: MaterialGraph, layers: readonly TerrainLayer[]) {
  const uv = g.texCoord(0)
  const reads: Pin[] = []
  for (let group = 0; group < ceilDiv(layers.length, 4); group++)
    if (groupDrawn(layers, group)) reads[group] = weightsRead(g, group, uv)
  return layers.map((layer, l) =>
    layer.mask ? undefined : g.channel(reads[l >> 2]!, 'rgba'[l & 3]),
  )
}

/**
 * A LANDSCAPE LAYER BLEND, in a material graph:
 * `inputs[l]` (any wire: a colour, a roughness, a normal) mixed by the weights the terrain paints.
 * A `'weight'` layer adds its input times its weight; a `'height'` one takes the weight `clamp(lerp(-1,
 * 1, w) + height, 0.0001, 1)`, `heights[l]` its height input (0.5 unwired), and then every weighted
 * layer is renormalised by their sum; an `'alpha'` layer is laid last, over the others by its weight
 * (`lerp`). A mask (`TerrainLayer.mask`) is left out: its input, if any, is never read. Returns the
 * mixed wire; output it where it belongs. The weights are read under the texture parameters
 * `terrainWeights0`… that each component's instance fills. Refused by name (`INVALID_TERRAIN`): a
 * layer drawn without its input.
 */
export function blendLayers(
  g: MaterialGraph,
  layers: readonly TerrainLayer[],
  inputs: readonly (Pin | undefined)[],
  heights: readonly (Pin | undefined)[] = [],
): Pin {
  const drawn = layers.flatMap((layer, l) => (layer.mask ? [] : [l]))
  for (const l of drawn)
    if (inputs[l] === undefined)
      throw terrainRefusal('blendLayers takes an input for each layer drawn, a mask’s none', {
        layer: layers[l]!.name,
      })
  const weights = layerWeightPins(g, layers)
  const kinds = layers.map((layer) => layer.blend ?? 'weight')
  const renormalise = drawn.some((l) => kinds[l] === 'height')
  const held = layers.map((_, l) =>
    weights[l] === undefined
      ? undefined
      : kinds[l] === 'height'
        ? g.clamp(g.add(g.lerp(-1, 1, weights[l]), heights[l] ?? 0.5), 0.0001, 1)
        : weights[l],
  )
  let sum: Pin = g.constant(0)
  for (const l of drawn) if (kinds[l] !== 'alpha') sum = g.add(sum, held[l]!)
  const scale = renormalise ? g.divide(1, sum) : g.constant(1)
  let out: Pin = g.constant(0)
  for (const l of drawn)
    if (kinds[l] !== 'alpha') out = g.add(out, g.multiply(inputs[l]!, g.multiply(held[l]!, scale)))
  for (const l of drawn) if (kinds[l] === 'alpha') out = g.lerp(out, inputs[l]!, weights[l]!)
  return out
}
