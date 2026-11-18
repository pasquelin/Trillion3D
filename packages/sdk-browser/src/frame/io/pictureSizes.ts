import { errorText } from '../../../../sdk-core/src/runtime/errorText.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import { videoWithoutFrame } from '../../materials/texture/imageExtent.ts'
import { sourceSize } from '../../materials/texture/pictureSize.ts'
import { pictureFits } from '../../materials/virtual/live.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { reseatWebgpuTexture, slotsOf } from './appendTexture.ts'

/** The room a picture was refused in: the size it asked, the lanes' tails, which a slot taken or given back writes anew, and the budget. */
type Refused = { size: string; tails: unknown; budget: number }
/** The pictures of one atlas of a session taking a slot, those told their size meanwhile, and
 *  where each was last refused. */
type PictureSizes = {
  reseating: Set<Texture>
  owed: Set<Texture>
  refused: WeakMap<Texture, Refused>
}
const pictureSizes = (): PictureSizes => ({
  reseating: new Set(),
  owed: new Set(),
  refused: new WeakMap(),
})
const sizes = new WeakMap<WebgpuPagesRuntime, Record<'color' | 'data', PictureSizes>>()

/** A session closed or its device lost refuses nothing by its budget, and asks nothing more. */
const closed = (rt: WebgpuPagesRuntime) => rt.signal.aborted || rt.run.lost

/**
 * A picture that no longer fits its slot, seen by the frame that went to copy it
 * (`../../materials/virtual/sources/sources.ts`) — its size moved, or it went live over its cooked
 * chain or was given back (`../../materials/virtual/live.ts`, `pictureFits`) —, takes a new one
 * (`reseatWebgpuTexture`), one at a time in each atlas it lies in. A video with no frame keeps the
 * slot it draws: its size may be none, and its frame moves the picture again. A refusal, the
 * budget's, is said by name: the slot draws what it drew, and the picture asks again at another
 * size, or once a slot or the budget moved. A picture that moved again while it took its slot — a
 * new version of its record — is followed at the end, as the frames told nothing meanwhile; one
 * that did not asks nothing more until it moves.
 */
export function followPictureSize(
  rt: WebgpuPagesRuntime,
  texture: Texture,
  kind: 'color' | 'data',
) {
  if (videoWithoutFrame(texture.image)) return
  let atlases = sizes.get(rt)
  if (!atlases) sizes.set(rt, (atlases = { color: pictureSizes(), data: pictureSizes() }))
  const { reseating, owed, refused } = atlases[kind]
  if (reseating.has(texture)) {
    owed.add(texture)
    return
  }
  const size = sourceSize(texture).join('x'),
    { version } = texture,
    tails = rt.setup.texturePools?.tails[kind],
    budget = rt.setup.texturePoolBudget,
    last = refused.get(texture)
  if (last && last.size === size && last.tails === tails && last.budget === budget) return
  reseating.add(texture)
  reseatWebgpuTexture(rt, texture, kind)
    .then(() => refused.delete(texture))
    .catch((error: unknown) => {
      if (closed(rt)) return
      refused.set(texture, { size, tails, budget })
      rt.context.onContentRefused?.(
        'a picture',
        `it stays drawn as it was, ${size} refused: ${errorText(error)}`,
      )
    })
    .finally(() => {
      reseating.delete(texture)
      const told = owed.delete(texture)
      if (closed(rt) || (!told && texture.version === version)) return
      const slot = slotsOf(rt, kind).get(texture),
        entry = slot === undefined ? undefined : rt.vis.textures?.[kind].textures[slot]
      if (entry && !pictureFits(entry)) followPictureSize(rt, texture, kind)
    })
}

/** A model's image copied in place in the pages (`../../materials/virtual/sources/sources.ts`,
 *  `onPictureMoved`): a session that holds its slot moves its scene in place, as after a material
 *  written — a path traced image starts over, never mixing the old picture's samples in —, as a
 *  new slot does (`reseatWebgpuTexture`); one that does not holds still. */
export function followPictureMoved(
  rt: WebgpuPagesRuntime,
  texture: Texture,
  kind: 'color' | 'data',
) {
  if (slotsOf(rt, kind).has(texture)) rt.run.gate.movedInPlace(CAUSE.materialChanged)
}
