import type {
  RagdollAsset,
  RagdollPart,
  RagdollProblem,
} from '../../../sdk-core/src/physics/ragdoll/engine.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { refuseFitOff, type BrowserListOptions, type BrowserSource } from '../compiler/engine.ts'
import type { Ragdoll, RagdollCatalogue, RagdollOptions } from '../physics/ragdoll/engine.ts'
import { families } from '../session/host/families.ts'
import { loadModuleFamily } from '../session/world/liveModuleState.ts'

export type { RagdollProblem }

/** How a ragdoll is fitted at run time (`ragdoll.refit`): its root's sources and the compile's
 *  options — `ragdoll` the job's settings (Unreal's body generation settings), the others how the
 *  compiler runs in the page and reads its sources (`listNodesInBrowser`'s). */
export type RagdollFitOptions = BrowserListOptions & {
  /** The files the root was compiled or built from, and the one compiled: the fit reads its skin
   *  there, as its compile did. */
  source: BrowserSource
}

/** How one part is fitted (`ragdoll.fitPart`): a fit's options, and the asset the part joins. */
export type RagdollPartFitOptions = RagdollFitOptions & {
  /** The asset the part joins: its `parent` is the rank there of the part above its bone. Left
   *  out, a compiled model's own ragdoll (`skeleton.ragdoll`); none on another root. */
  asset?: RagdollAsset | null
}

/** The page's `ragdoll` family: a ragdoll made on any skeleton, what the Physics Asset editor asks
 *  of a ragdoll's asset, and the catalogue a gallery lists (`catalogue`); its code the ragdoll
 *  family's, fetched by the first call — the catalogue's a family of its own. A skeleton
 *  is a root's — a compiled model, whose bones are its file's nodes at rest (`model.skeleton`), or
 *  any node whose subtree holds skinned meshes, whose bones are their skeletons' joints
 *  (`Skeleton.ranks`) at their bind pose —, an asset's part binding to the bone it names
 *  (`boneName`, Unreal's `BoneName`), else to the bone of its rank. */
export interface RagdollCalls {
  /**
   * The ragdoll of `asset` on `root`'s skeleton, as Unreal's physics asset simulates on any
   * skeletal mesh component: simulated while `root` is in a world whose physics runs, its bones
   * posed through their nodes so every skinned mesh they bend follows on the GPU, its parts
   * colliding with the world (`Ragdoll`). `model.ragdoll(asset)` is this call on a compiled
   * model.
   * @param root - A compiled model, or a node whose subtree holds skinned meshes sharing their
   *   bones (`mesh.skeleton`).
   * @param asset - Its parts, each on the bone of `root`'s skeleton it names (`boneName`) — of
   *   several, the one of its rank —, else on the bone of its rank (`bone`).
   * @param options - What its parts are to the other bodies.
   * @returns The ragdoll, `'animated'`.
   * @throws RangeError for a root that holds no skinned mesh, or whose skeletons give two bones
   *   one rank; for a root that holds a ragdoll not disposed (swap its asset: `setAsset`); for an
   *   asset no ragdoll can be made of there (`check`'s first problem: a name no bone bears, or
   *   several none of its part's rank, among them).
   * @example const body = await ragdoll.make(figure, asset); body.fall()
   */
  make(root: Object3D, asset: RagdollAsset, options?: RagdollOptions): Promise<Ragdoll>
  /**
   * Every problem of `asset` (`checkRagdollAsset`), by part and field, the check going on past
   * each, as the Physics Asset editor validates a body: no part; a part out of the tree's order; a
   * bone name `root`'s skeleton binds none by; a bone `root`'s skeleton lacks (any rank from 0 with
   * no root), or two parts on one bone; a role or a side none of the contract's; a radius, half
   * height, mass, cone or twist limit, a cone's middle or a soft limit's number past its bound
   * (`RAGDOLL_SCHEMA`), a cone its middle turns past a half turn of the rest pose; a turn or an
   * axis not of unit length, a plane axis not normal to the twist axis; a tuning's behaviour or
   * value the table lacks, or a value past its bounds (`RAGDOLL_TUNING`). Empty for an asset
   * `make(root, asset)` makes a ragdoll of.
   * @param asset - The asset to check.
   * @param root - The skeleton's root it is made for: its bones are checked against it.
   * @returns The problems, `{ part, field, message }` each: `part` -1 for the asset itself.
   * @throws RangeError for a root `make` refuses.
   */
  check(asset: RagdollAsset, root?: Object3D): Promise<RagdollProblem[]>
  /**
   * The whole asset the compile fits to `root` with `options.ragdoll` — Unreal's Physics Asset
   * regenerated from its body settings —, by the compiler itself run in the page on its sources
   * (`listNodesInBrowser`'s run): the very rules, numbers and order of a compile's
   * `skeleton.ragdoll`. `null` for none: no skin, no body worth one, or `ragdoll: false`.
   * @param root - The skeleton's root it is fitted to.
   * @param options - Its sources, the job's `ragdoll` settings, how the compiler runs.
   * @returns The asset, or `null`.
   * @throws RangeError for sources whose skin names bones the skeleton lacks, a root `make`
   *   refuses; EngineError as `listNodesInBrowser` throws one, and `MODULE_OFF` for a root under
   *   the scene of a world whose `compiler` module is off, before anything is fetched.
   */
  refit(root: Object3D, options: RagdollFitOptions): Promise<RagdollAsset | null>
  /**
   * The part the compile fits to `bone` once it is made a part whatever its size or its name —
   * Unreal's editor adding a body to a bone (`MakeNewBody`) —: its capsule and turn, its joint and
   * its share of the body's mass, its role and side, from the vertices it holds and those of the
   * bones below it that hold no part, by the compiler itself (`refit`'s run). Its `parent` is the
   * rank in `options.asset` of the part on the nearest bone above it, -1 for none.
   * @param root - The skeleton's root it is fitted to.
   * @param bone - Its bone: a rank (`ModelBone.index`, `Skeleton.ranks`), or the name one bone
   *   of the skeleton bears.
   * @param options - `refit`'s, and the asset the part joins.
   * @returns The part.
   * @throws RangeError for a bone the skeleton lacks, a name two of its bones bear, or a bone no
   *   vertex of its skin weighs on; what `refit` throws besides, `MODULE_OFF` among it.
   */
  fitPart(
    root: Object3D,
    bone: number | string,
    options: RagdollPartFitOptions,
  ): Promise<RagdollPart>
  /**
   * The ragdoll's catalogue, loaded once: its behaviours by family (`RAGDOLL_BEHAVIOURS`,
   * `ragdollBehaviour`) and the closed lists their rows name, its acts (`RAGDOLL_ACTS`), the
   * asset's closed lists and controls, the staging of a showing (`RAGDOLL_STAGING`) and the tuning
   * with its scales (`RAGDOLL_TUNING`, `defaultTuning`, `scaledTuning`) — what a gallery, an
   * editor or a form lists —, a family of its own fetched by the first call, which runs nothing
   * and loads no ragdoll's code: a page that lists none never downloads it. Each value is the very
   * object the package's synchronous export of that name is.
   * @returns The catalogue (`RagdollCatalogue`), the same object at every call.
   * @throws EngineError `FAMILY_LOAD_FAILED` where the family could not load; a later call tries
   *   again.
   * @example const { RAGDOLL_BEHAVIOURS, ragdollBehaviour } = await ragdoll.catalogue()
   */
  catalogue(): Promise<RagdollCatalogue>
}

/** The `ragdoll` family of the page (`RagdollCalls`). */
export const ragdoll: RagdollCalls = {
  make: async (root, asset, options) =>
    (await families.ragdoll.load()).makeRagdoll(root, asset, options),
  check: async (asset, root) => (await families.ragdoll.load()).checkRagdoll(asset, root),
  refit: async (root, options) => {
    const code = await loadModuleFamily(families.ragdoll, () => refuseFitOff(root))
    return code.refitRagdoll(root, options)
  },
  fitPart: async (root, bone, options) => {
    const code = await loadModuleFamily(families.ragdoll, () => refuseFitOff(root))
    return code.fitRagdollPart(root, bone, options)
  },
  catalogue: () => families.ragdollCatalogue.load(),
}
