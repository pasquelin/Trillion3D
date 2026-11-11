/**
 * THE IMAGES OF A COMPILED MODEL SHOWN LIVE, a family of their own (`../../host/families.ts`,
 * `modelImages`), behind `LoadedModel.setImage` and `resetImage`: Unreal's texture asset updated in
 * place (`UTexture::UpdateResource`), which every material and component sampling it reads from the
 * next frame, its cooked mips left on disk.
 *
 * An image of the model is every texture record its scene built over it, copies included
 * (`TextureCache.shown`): one set for every placement of its record in its world — the record's
 * placements, instances and cells draw the same surfaces —, so one write reaches them all, and a
 * placement loaded later wears them already. Each record is marked live (`liveImages`, and
 * `writtenImages` for good) and given the picture: its texture journal tells every session's texture
 * pages, whose slot laid out from the cooked chain no longer fits it and takes a new one from the
 * picture by the append's own path (`../../../frame/io/appendTexture.ts`, `reseatWebgpuTexture`) —
 * under the texture budget, the old slot drawn until the new one is, never a frame without the
 * model. A picture given again of the same size is copied in place. Given back, each record shows
 * the picture it showed before and its slot reads the cooked chain again; the live slot, its working
 * texture and the picture are let go — so they are when the last model of the record standing in
 * its world is destroyed, and the slots when the world's session closes. Each new slot, and each
 * copy in place, moves the scene of the sessions drawing it in place there, in the follow of the
 * texture records: a path traced image starts over, whichever placement wrote the picture — one off
 * the scene included —; the world of the placement that wrote it is asked a frame
 * (`WorldSceneLink.image`).
 *
 * The compile's flattened HLOD actors draw images of their own, baked from the cooked one: where
 * they draw the model far and wear none of this image, the world says so by name
 * (`image-override-not-drawn`), as for a material (`material-override-not-drawn`).
 */
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { liveImages, writtenImages } from '../../../materials/texture/liveImages.ts'
import { pictureExtent } from '../../../materials/texture/imageExtent.ts'
import { forEachMaterialTexture } from '../../../materials/classes/materialTextures.ts'
import { drawnWorldRoots } from '../../../geometry/hlod/drawnChain.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import type { WorldNotice, WorldSceneLink } from '../scene.ts'
import {
  modelsStanding,
  modelWorldRoots,
  type LoadedModel,
  type ModelImage,
  type ModelRecord,
} from './loadedModel.ts'

/** The textures of one image shown live, each with the picture it showed before. */
type Shown = { texture: Texture; was: unknown }[]

/** The images of each record shown live, by image rank; and those whose HLOD notice was said. */
const live = new WeakMap<ModelRecord, Map<number, Shown>>()
const said = new WeakMap<ModelRecord, Set<number>>()

/** The images of `record` shown live, made on first ask. */
function liveOf(record: ModelRecord) {
  let images = live.get(record)
  if (!images) live.set(record, (images = new Map()))
  return images
}

/** Every texture `record`'s scene built over image `index`, with the picture it shows now. */
function texturesOf(record: ModelRecord, index: number): Shown {
  const shown: Shown = []
  for (const cache of record.scene.textureCaches)
    for (const [texture, image] of cache.shown ?? [])
      if (image === index) shown.push({ texture, was: texture.image })
  return shown
}

/** What `model`'s world says, once a record and image, where image `index` is not drawn: far away
 *  where its compile's HLOD actors draw it and none of their flattened surfaces wears it. */
function notDrawn(model: LoadedModel, index: number, shown: Shown): WorldNotice | undefined {
  const { record } = model,
    chain = drawnWorldRoots(modelWorldRoots(model))
  let told = said.get(record)
  if (!chain || told?.has(index)) return undefined
  const textures = new Set<object>(shown.map(({ texture }) => texture))
  const worn = (surface: PageSurface) => forEachMaterialTexture(surface, (map) => textures.has(map))
  if (chain.surfaces.some(worn)) return undefined
  if (!told) said.set(record, (told = new Set()))
  told.add(index)
  const what = `image ${index} of ${record.manifestUrl}`
  const reason = "the compile's HLOD actors draw it far"
  return {
    kind: 'image-override-not-drawn',
    message: `${what} is not drawn where ${reason}: drawn there in their flattened images`,
    context: { kind: 'warning', what, reason },
  }
}

/** `model`'s world is asked a frame (`WorldSceneLink.image`), saying `notice`. */
const tell = (model: LoadedModel, notice?: WorldNotice) =>
  (model._link as Partial<WorldSceneLink> | null)?.image?.(notice)

/**
 * Image `index` of `model`'s record shows `image` in every texture built over it
 * (`LoadedModel.setImage`): each marked live, then given the picture, which its journal tells the
 * texture pages. A picture of no pixels is refused by name (`INVALID_IMAGE`); a record none of whose
 * models stands any more takes none.
 */
export function setModelImage(model: LoadedModel, index: number, image: ModelImage) {
  const [width, height] = pictureExtent(image)
  if (!(width > 0 && height > 0))
    throw new EngineError('INVALID_IMAGE', `image ${index} is given a picture of no pixels`, {
      index,
      width,
      height,
    })
  const { record } = model
  if (!modelsStanding(record)) return
  const images = liveOf(record)
  let shown = images.get(index)
  if (!shown) images.set(index, (shown = texturesOf(record, index)))
  for (const { texture } of shown) {
    liveImages.add(texture)
    writtenImages.add(texture)
    texture.image = image
  }
  tell(model, notDrawn(model, index, shown))
}

/** Image `index` of `model`'s record reads its cooked chain again (`LoadedModel.resetImage`): each
 *  texture shows the picture it showed before, its live mark taken off; one not shown live is left. */
export function resetModelImage(model: LoadedModel, index: number) {
  const images = live.get(model.record),
    shown = images?.get(index)
  if (!shown) return
  images!.delete(index)
  for (const { texture, was } of shown) {
    liveImages.delete(texture)
    texture.image = was
  }
  tell(model)
}

/** The last model of `model`'s record standing is destroyed: every image of it shown live reads its
 *  cooked chain again, its picture let go. */
export function releaseModelImages(model: LoadedModel) {
  for (const index of [...(live.get(model.record)?.keys() ?? [])]) resetModelImage(model, index)
}
