import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { weightsParameter } from './layerTextures.ts'
import type { TerrainLayer } from './layers.ts'

/** A wire of a material graph (`g.constant`, `g.textureSample`…). */
export type Pin = ReturnType<MaterialGraph['constant']>

/** The texture a weights parameter holds until a component's instance gives it its own: no layer. */
const NO_WEIGHTS = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
NO_WEIGHTS.colorSpace = 'linear'

/** The weight of each layer of `layers`, read in `g` from the component's textures at the
 *  vertex's texel coordinate (`texCoord(0)`): one read a four layers. */
function layerWeightPins(g: MaterialGraph, count: number) {
  const uv = g.texCoord(0)
  const reads = Array.from({ length: ceilDiv(count, 4) }, (_, group) =>
    g.textureSample(undefined, {
      texture: g.textureParameter(weightsParameter(group), NO_WEIGHTS),
      uv,
    }),
  )
  return Array.from({ length: count }, (_, layer) =>
    g.channel(reads[layer >> 2], 'rgba'[layer & 3]),
  )
}

/**
 * THE REFERENCE'S LANDSCAPE LAYER BLEND, in a material graph (`MaterialExpressionLandscapeLayerBlend`):
 * `inputs[l]` (any wire: a colour, a roughness, a normal) mixed by the weights the terrain paints.
 * A `'weight'` layer adds its input times its weight; a `'height'` one takes the weight
 * `clamp(lerp(-1, 1, w) + height, 0.0001, 1)`, `heights[l]` its height input (0.5 unwired), and
 * then every weighted layer is renormalised by their sum; an `'alpha'` layer is laid last, over the
 * others by its weight (`lerp`). Returns the mixed wire; output it where it belongs. The weights
 * are read under the texture parameters `terrainWeights0`… that each component's instance fills.
 */
export function blendLayers(
  g: MaterialGraph,
  layers: readonly TerrainLayer[],
  inputs: readonly Pin[],
  heights: readonly (Pin | undefined)[] = [],
): Pin {
  const weights = layerWeightPins(g, layers.length)
  const kinds = layers.map((layer) => layer.blend ?? 'weight')
  const renormalise = kinds.includes('height')
  const held = kinds.map((kind, l) =>
    kind === 'height'
      ? g.clamp(g.add(g.lerp(-1, 1, weights[l]), heights[l] ?? 0.5), 0.0001, 1)
      : weights[l],
  )
  let sum: Pin = g.constant(0)
  for (let l = 0; l < layers.length; l++) if (kinds[l] !== 'alpha') sum = g.add(sum, held[l])
  const scale = renormalise ? g.divide(1, sum) : g.constant(1)
  let out: Pin = g.constant(0)
  for (let l = 0; l < layers.length; l++)
    if (kinds[l] !== 'alpha') out = g.add(out, g.multiply(inputs[l], g.multiply(held[l], scale)))
  for (let l = 0; l < layers.length; l++)
    if (kinds[l] === 'alpha') out = g.lerp(out, inputs[l], weights[l])
  return out
}
