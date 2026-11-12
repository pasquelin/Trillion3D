/**
 * AN ASSET BOUND TO A SKELETON, as Unreal binds a physics asset's bodies to a skeletal mesh by their
 * bones' names (`UBodySetup::BoneName`, `USkinnedMeshComponent::GetBoneIndex`): a part naming its
 * bone (`boneName`) moves the one bone of that name, whatever its rank there — a file saved again
 * ranks its nodes anew —, its `bone` that bone's rank; of several bones of that name, the one of
 * its rank, which tells them apart; a part naming none moves the bone of its rank, as before
 * names. A name is the one the bone's file gives it, as the compiler writes it, whatever the
 * loader made of it for its clips' paths (`RagdollSkeleton.named`). Its problems told by part and
 * field as the check tells them (`checkRagdollAsset`): a name no bone bears, or several none of
 * its rank, then the bound asset's own. O(parts).
 */
import type {
  RagdollAsset,
  RagdollPart,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  checkRagdollAsset,
  type RagdollProblem,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
import type { RagdollSkeleton } from './ragdollSkeleton.ts'

/** `part` on the bone of `skeleton` it names — of several, the one of its rank —, or why none: a
 *  part naming no bone — or naming it wrongly, which the check tells — as it is. */
function bindPart(part: RagdollPart, skeleton: RagdollSkeleton): RagdollPart | string {
  const { boneName } = part
  if (typeof boneName !== 'string' || !boneName) return part
  const ranks = skeleton.named(boneName)
  if (ranks.includes(part.bone)) return part
  if (ranks.length === 1) return { ...part, bone: ranks[0] }
  return ranks.length
    ? `bones ${ranks.join(' and ')} of ${skeleton.label} are named ${boneName}: a name binds one bone`
    : `no bone of ${skeleton.label} is named ${boneName}`
}

/** `asset` bound to `skeleton`, and its problems there: none for an asset a ragdoll is made of. */
export function bindAsset(asset: RagdollAsset, skeleton: RagdollSkeleton) {
  const parts = (asset as { parts?: unknown } | null)?.parts
  if (!Array.isArray(parts)) return { asset, problems: checkRagdollAsset(asset, skeleton.has) }
  const unbound: RagdollProblem[] = []
  const { tuning } = asset
  const bound: RagdollAsset = {
    ...(tuning === undefined ? {} : { tuning }),
    parts: parts.map((part: RagdollPart, k) => {
      const at = part && typeof part === 'object' ? bindPart(part, skeleton) : part
      if (typeof at !== 'string') return at
      unbound.push({ part: k, field: 'boneName', message: at })
      return part
    }),
  }
  // A part its name binds to no bone is not told again by its rank.
  const missed = new Set(unbound.map(({ part }) => part))
  const ranked = checkRagdollAsset(bound, skeleton.has).filter(
    ({ part, field }) => field !== 'bone' || !missed.has(part),
  )
  return { asset: bound, problems: [...unbound, ...ranked].sort((a, b) => a.part - b.part) }
}
