import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { materialInstance } from '../../../../sdk-core/src/world/material/materialInstance.ts'
import type { HeldComponent } from './component.ts'
import type { TerrainSamples } from './samples.ts'
import type { TerrainLayer } from './layers.ts'
import { spanWithin } from './grid.ts'

/**
 * THE WEIGHTS A COMPONENT IS DRAWN WITH: one RGBA texture of `grain + 1` texels a side per four
 * layers, a texel a sample, read by the surface at the vertex's own
 * texel coordinate (`levelMesh.ts`) under the texture parameters `terrainWeights0`,
 * `terrainWeights1`… the terrain's material names (`blendLayers`). Each held component wears an instance of the terrain's material holding its own textures
 * (`material.instance`): one program, no compile. A material that names none is worn as it is.
 * A four of masks alone (`TerrainLayer.mask`) has no texture: the graph never reads it.
 */

/** The name of the texture parameter of the weights of layers `4k` to `4k + 3`. */
export const weightsParameter = (group: number) => `terrainWeights${group}`

/** Whether layers `4 · group` to `4 · group + 3` of `layers` hold one drawn: a four the surface
 *  reads, a texture of its own; a four of masks alone, none. */
export const groupDrawn = (layers: readonly TerrainLayer[], group: number) =>
  layers.slice(4 * group, 4 * group + 4).some((layer) => !layer.mask)

/** Whether `material`'s graph reads the weights of one of `layers`' fours drawn (`groupDrawn`):
 *  the parameter of any of them, the first a four of masks alone never names. */
function readsWeights(material: Material, layers: readonly TerrainLayer[]) {
  const names = new Set<unknown>()
  for (let group = 0; group < ceilDiv(layers.length, 4); group++)
    if (groupDrawn(layers, group)) names.add(weightsParameter(group))
  return !!material.graph?.nodes.some(
    (node) => node.kind === 'textureParameter' && names.has(node.props.name),
  )
}

/** The weights of layers `4 · group` to `4 · group + 3` over samples `[x0, z0, x1, z1]` of `held`,
 *  its own (`spanWithin`), written into its texture's texels. */
function writeTexels(
  data: TerrainSamples,
  held: HeldComponent,
  group: number,
  texels: Uint8Array,
  span: ArrayLike<number>,
) {
  const { grain, samplesX } = data.grid,
    count = data.layers.length,
    side = grain + 1,
    sx = held.x * grain,
    sz = held.z * grain
  for (let j = span[1]; j <= span[3]; j++)
    for (let i = span[0]; i <= span[2]; i++) {
      const texel = 4 * ((j - sz) * side + (i - sx)),
        at = (j * samplesX + i) * count
      for (let k = 0; k < 4; k++) {
        const layer = 4 * group + k
        texels[texel + k] = layer < count ? data.weights[at + layer] : 0
      }
    }
}

/** A texture of `side` texels a side over `texels`, read as plain numbers, clamped at its edges. */
function weightsTexture(texels: Uint8Array, side: number) {
  const texture = new Texture({ data: texels, width: side, height: side })
  texture.colorSpace = 'linear'
  texture.wrapS = texture.wrapT = 'clamp'
  return texture
}

/** What `held` wears: an instance of `material` holding its weights' textures, made with them —
 *  zero but `written`, their rows written one at a time by a load (`weightsMoved`) —, `textures`
 *  by their four, none at a four of masks alone (`groupDrawn`); or `material` itself, which reads
 *  none. */
export function dressComponent(
  data: TerrainSamples,
  held: HeldComponent,
  material: Material,
  written = true,
) {
  if (!readsWeights(material, data.layers)) return { material, textures: [] }
  const { grain } = data.grid,
    side = grain + 1,
    all = [held.x * grain, held.z * grain, (held.x + 1) * grain, (held.z + 1) * grain] as const
  const textures: Texture[] = []
  const values: Record<string, Texture> = {}
  for (let group = 0; group < ceilDiv(data.layers.length, 4); group++) {
    if (!groupDrawn(data.layers, group)) continue
    const texels = new Uint8Array(4 * side * side)
    if (written) writeTexels(data, held, group, texels, all)
    values[weightsParameter(group)] = textures[group] = weightsTexture(texels, side)
  }
  return { material: materialInstance(material, values) as Material, textures }
}

const moved = new Float64Array(4)

/** The weights of samples `region` written into `held`'s textures, the rows of texels they cross
 *  told written (`Texture.writeRows`): the surface reads them again at the next frame, the upload
 *  sends those rows alone. */
export function weightsMoved(data: TerrainSamples, held: HeldComponent, region: ArrayLike<number>) {
  if (!spanWithin(data.grid, held.x, held.z, region, moved)) return
  const sz = held.z * data.grid.grain
  held.dress.textures.forEach((texture, group) => {
    writeTexels(data, held, group, (texture.image as { data: Uint8Array }).data, moved)
    texture.writeRows(moved[1] - sz, moved[3] - sz)
  })
}
