import type {
  RagdollAsset,
  RagdollPart,
} from '../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { RagdollProblem } from '../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
import type { BrowserListOptions, BrowserSource } from '../compiler/browserCompile.ts'
import type { LoadedModel } from '../session/world/models/loadedModel.ts'
import { families } from '../session/host/families.ts'

export type { RagdollProblem }

/** How a ragdoll is fitted at run time (`ragdoll.refit`): the model's sources and the compile's
 *  options — `ragdoll` the job's settings (Unreal's body generation settings), the others how the
 *  compiler runs in the page and reads its sources (`listNodesInBrowser`'s). */
export type RagdollFitOptions = BrowserListOptions & {
  /** The files the model was compiled from, and the one compiled: the fit reads its skin there,
   *  as its compile did. */
  source: BrowserSource
}

/** How one part is fitted (`ragdoll.fitPart`): a fit's options, and the asset the part joins. */
export type RagdollPartFitOptions = RagdollFitOptions & {
  /** The asset the part joins: its `parent` is the rank there of the part above its bone. Left
   *  out, the model's own ragdoll (`skeleton.ragdoll`). */
  asset?: RagdollAsset | null
}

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
  /**
   * The whole asset the compile fits to `model` with `options.ragdoll` — Unreal's Physics Asset
   * regenerated from its body settings —, by the compiler itself run in the page on the model's
   * sources (`listNodesInBrowser`'s run): the very rules, numbers and order of a compile's
   * `skeleton.ragdoll`. `null` for none: no skin, no body worth one, or `ragdoll: false`.
   * @param model - The model it is fitted to.
   * @param options - The model's sources, the job's `ragdoll` settings, how the compiler runs.
   * @returns The asset, or `null`.
   * @throws RangeError for sources whose skin names bones the model lacks; EngineError as
   *   `listNodesInBrowser` throws one.
   */
  refit(model: LoadedModel, options: RagdollFitOptions): Promise<RagdollAsset | null>
  /**
   * The part the compile fits to `bone` once it is made a part whatever its size or its name —
   * Unreal's editor adding a body to a bone (`MakeNewBody`) —: its capsule and turn, its joint and
   * its share of the body's mass, its role and side, from the vertices it holds and those of the
   * bones below it that hold no part, by the compiler itself (`refit`'s run). Its `parent` is the
   * rank in `options.asset` of the part on the nearest bone above it, -1 for none.
   * @param model - The model it is fitted to.
   * @param bone - Its bone: a rank (`ModelBone.index`) or a name.
   * @param options - `refit`'s, and the asset the part joins.
   * @returns The part.
   * @throws RangeError for a bone the model lacks, or one no vertex of its skin weighs on, as
   *   `refit` throws.
   */
  fitPart(
    model: LoadedModel,
    bone: number | string,
    options: RagdollPartFitOptions,
  ): Promise<RagdollPart>
}

/** The `ragdoll` family of the page (`RagdollCalls`). */
export const ragdoll: RagdollCalls = {
  check: async (asset, model) => (await families.ragdoll.load()).checkRagdoll(asset, model),
  refit: async (model, options) => (await families.ragdoll.load()).refitRagdoll(model, options),
  fitPart: async (model, bone, options) =>
    (await families.ragdoll.load()).fitRagdollPart(model, bone, options),
}
