import type { TileCounters } from '../../../materials/virtual/counters.ts'
import { forEachMaterialTexture } from '../../../materials/classes/materialTextures.ts'
import { layerSlot } from '../../../geometry/rows/page/pageRowMaterial.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'

/** The slots the session gave the textures in its two atlases (`SessionVis.mapLayer`, `dataLayer`). */
interface TextureSlots {
  readonly mapLayer: ReadonlyMap<Texture, number>
  readonly dataLayer: ReadonlyMap<Texture, number>
}

/** The textures a surface wears and the atlas each is read through, made again only when the surface is written (its `version`). */
const worn = new WeakMap<
  object,
  { version: number; textures: { texture: Texture; kind: 'color' | 'data' }[] }
>()

function texturesOf(surface: PageSurface) {
  const held = worn.get(surface)
  if (held && held.version === surface.version) return held.textures
  const textures: { texture: Texture; kind: 'color' | 'data' }[] = []
  forEachMaterialTexture(surface, (texture, kind) => void textures.push({ texture, kind }))
  worn.set(surface, { version: surface.version, textures })
  return textures
}

/**
 * Whether a texture `surface` wears has its coarsest tile level pending (`TileCounters.missingCoarse`, the pump's own count told by texture): the
 * equivalent of a mesh with data pending in the reference (`StaticMeshHasPendingStreaming`), which is held back from
 * its imprints till it is whole (the reference's mesh update, lines 845-870 of its imprint scene file). The imprints read the coarse level; the finer
 * ones the view asks for refine it later and are no wait of theirs. Every texture the surface wears counts
 * (`forEachMaterialTexture`: its maps, those of its graph, its lobes and its height); a texture the atlas holds no slot of is not pending.
 */
export function texturesPending(
  counters: Pick<TileCounters, 'coarseMissing'>,
  slots: TextureSlots,
  surface: object | undefined,
) {
  if (!surface) return false
  // A root wears a page surface (`ImprintRoot.worn`, which names the part of it the placements read).
  const textures = texturesOf(surface as PageSurface)
  for (let i = 0; i < textures.length; i++) {
    const { texture, kind } = textures[i]
    const slot = layerSlot(kind === 'color' ? slots.mapLayer : slots.dataLayer, texture)
    if (slot > 0 && counters.coarseMissing(kind, slot)) return true
  }
  return false
}

/** The atlases' textures by slot (`WebgpuTileAtlas.textures`), what `landed` is counted on. */
interface LandedTextures {
  readonly color: { readonly textures: readonly ({ landed?: number } | undefined)[] }
  readonly data: { readonly textures: readonly ({ landed?: number } | undefined)[] }
}

/**
 * The tiles landed of the textures `surface` wears, in either atlas (`TileTexture.landed`): a sum that moves when a tile of one of them lands
 * or leaves, which changes what a capture of the surface samples; a tile of any other texture does not (`skyTilesLanded`, the sky's rule).
 * Which level a capture samples is the GPU's to know: every level of a texture it wears counts.
 */
export function texturesLanded(
  atlases: LandedTextures,
  slots: TextureSlots,
  surface: object | undefined,
) {
  if (!surface) return 0
  const textures = texturesOf(surface as PageSurface)
  let landed = 0
  for (let i = 0; i < textures.length; i++) {
    const { texture, kind } = textures[i]
    const color = kind === 'color'
    const slot = layerSlot(color ? slots.mapLayer : slots.dataLayer, texture)
    if (slot > 0) landed += (color ? atlases.color : atlases.data).textures[slot]?.landed ?? 0
  }
  return landed
}
