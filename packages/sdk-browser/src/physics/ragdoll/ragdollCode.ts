/**
 * The ragdoll family (`families.ragdoll`): its code is fetched by the first `model.ragdoll()`,
 * `helper.ragdoll()` or `ragdoll.*` call, never by a page without one. Loaded, it tells every
 * physics session how its ragdolls are made (`ragdollSessions`), which they read at their next
 * reconcile.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { checkRagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
import { installRich } from '../../../../sdk-core/src/world/animation/mixerRich.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { ragdollSessions } from '../session/ragdollHook.ts'
import { hasBoneOf, RagdollHandle } from './ragdoll.ts'
import { createSessionRagdolls } from './ragdollSession.ts'
import type { Ragdoll, RagdollOptions } from './ragdollTypes.ts'

export { fillRagdollHelper } from './ragdollHelper.ts'
export { fitRagdollPart, refitRagdoll } from './ragdollFit.ts'

ragdollSessions.make = createSessionRagdolls
// The get-up plays its clip as a montage (`ragdollGetUp.ts`), posed the frame it rises: the
// mixer's update of layers and fades comes with this family, as with the graph's.
installRich()

/** `ragdoll.check`: every problem of `asset`, its bones checked against `model`'s skeleton when
 *  given. */
export const checkRagdoll = (asset: RagdollAsset, model?: LoadedModel) =>
  checkRagdollAsset(asset, model && hasBoneOf(model))

/** `model`'s ragdoll of `asset`, its compile's (`skeleton.ragdoll`) when none is given. Throws
 *  `RangeError` for a model that carries none, and for an asset no ragdoll can be made of
 *  (`assertRagdollAsset`). */
export function makeRagdoll(
  model: LoadedModel,
  asset?: RagdollAsset,
  options: RagdollOptions = {},
): Ragdoll {
  const parts = asset ?? model.skeleton.ragdoll
  if (!parts)
    throw new RangeError(
      `Model ${model.name || model.record.manifestUrl} carries no ragdoll: give one (model.ragdoll(asset)).`,
    )
  return new RagdollHandle(model, parts, options.collision ?? { profile: 'Ragdoll' })
}
