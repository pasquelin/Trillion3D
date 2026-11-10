import type { RagdollAsset } from '../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { RagdollProblem } from '../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
import type { LoadedModel } from '../session/world/models/loadedModel.ts'
import { families } from '../session/host/families.ts'

export type { RagdollProblem }

/** The page's `ragdoll` family: what the Physics Asset editor asks of a ragdoll's asset, its code
 *  the ragdoll family's (`model.ragdoll`), fetched by the first call. */
export interface RagdollCalls {
  /**
   * Every problem of `asset` (`checkRagdollAsset`), by part and field, the check going on past
   * each, as the Physics Asset editor validates a body: no part; a part out of the tree's order; a
   * bone `model`'s skeleton lacks (any rank from 0 with no model), or two parts on one bone; a role
   * or a side none of the contract's; a radius, half height, mass, cone or twist limit past its
   * bound (`RAGDOLL_SCHEMA`); a turn or an axis not of unit length, a plane axis not normal to the
   * twist axis. Empty for an asset `model.ragdoll(asset)` makes a ragdoll of.
   * @param asset - The asset to check.
   * @param model - The model it is made for: its bones are checked against its skeleton.
   * @returns The problems, `{ part, field, message }` each: `part` -1 for the asset itself.
   */
  check(asset: RagdollAsset, model?: LoadedModel): Promise<RagdollProblem[]>
}

/** The `ragdoll` family of the page (`RagdollCalls`). */
export const ragdoll: RagdollCalls = {
  check: async (asset, model) => (await families.ragdoll.load()).checkRagdoll(asset, model),
}
