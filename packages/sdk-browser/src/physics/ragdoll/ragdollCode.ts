/**
 * The ragdoll family (`families.ragdoll`): its code is fetched by the first `ragdoll.*`,
 * `model.ragdoll()` or `helper.ragdoll()` call, never by a page without one. Loaded, it tells every
 * physics session how its ragdolls are made (`ragdollSessions`), which they read at their next
 * reconcile.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { checkRagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
import { installRich } from '../../../../sdk-core/src/world/animation/mixerRich.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { ragdollSessions } from '../session/ragdollHook.ts'
import { RagdollHandle } from './ragdoll.ts'
import { bindAsset } from './ragdollBind.ts'
import { createSessionRagdolls } from './ragdollSession.ts'
import { ownAsset, skeletonOf } from './ragdollSkeleton.ts'
import type { Ragdoll, RagdollOptions } from './ragdollTypes.ts'

export { fillRagdollHelper } from './ragdollHelper.ts'
export { fitRagdollPart, refitRagdoll } from './ragdollFit.ts'

ragdollSessions.make = createSessionRagdolls
// The get-up plays its clip as a montage (`ragdollGetUp.ts`), posed the frame it rises: the
// mixer's update of layers and fades comes with this family, as with the graph's.
installRich()

/** `ragdoll.check`: every problem of `asset`, bound to `root`'s skeleton when given. */
export const checkRagdoll = (asset: RagdollAsset, root?: Object3D) =>
  root ? bindAsset(asset, skeletonOf(root)).problems : checkRagdollAsset(asset)

/** `ragdoll.make` and `model.ragdoll`: `root`'s ragdoll of `asset`, a compiled model's own
 *  (`skeleton.ragdoll`) when none is given. Throws `RangeError` for a root that carries none,
 *  holds no skeleton or holds a ragdoll not disposed, and for an asset no ragdoll can be made of
 *  there (`checkRagdoll`'s first problem). */
export function makeRagdoll(
  root: Object3D,
  asset?: RagdollAsset | null,
  options: RagdollOptions = {},
): Ragdoll {
  const parts = asset ?? ownAsset(root)
  if (!parts)
    throw new RangeError(`${skeletonOf(root).label} carries no ragdoll: give one (its asset).`)
  return new RagdollHandle(root, parts, options.collision ?? { profile: 'Ragdoll' })
}
