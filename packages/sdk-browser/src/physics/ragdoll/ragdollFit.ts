/**
 * A RAGDOLL FITTED AT RUN TIME, as the Physics Asset editor regenerates its bodies or adds one to a
 * bone (`FPhysicsAssetUtils::CreateFromSkeletalMesh`, `FPhysicsAssetEditorSharedData::MakeNewBody`):
 * by the compiler itself, run in the page (`../../compiler/pageCompile.ts`, `--fit-ragdoll`), on
 * the model's sources with the job's `ragdoll` settings — the one fit a compile runs, never a second
 * rule here. The page only checks what comes back against the skeleton it is for — a compiled
 * model's, or the skinned meshes' of any root (`ragdollSkeleton.ts`) — and, for one part, ranks
 * the part above it in the asset it joins.
 */
import type {
  RagdollAsset,
  RagdollPart,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { RagdollFitOptions, RagdollPartFitOptions } from '../../api/ragdollFamily.ts'
import { compilerForFit } from '../../compiler/engine.ts'
import { bindAsset } from './ragdollBind.ts'
import { ownAsset, skeletonOf, type RagdollSkeleton } from './ragdollSkeleton.ts'

/** The rank of `bone` — a rank, or the name of one bone — in `skeleton`; `RangeError` for one it
 *  lacks, or a name two bones bear. */
function rankOf(skeleton: RagdollSkeleton, bone: number | string) {
  const [rank, other] = typeof bone === 'number' ? [bone] : skeleton.named(bone)
  if (other !== undefined)
    throw new RangeError(`${skeleton.label} has two bones named ${bone}: a name binds one bone.`)
  if (rank === undefined || !skeleton.has(rank))
    throw new RangeError(`${skeleton.label} has no bone ${bone}.`)
  return rank
}

/** The compile's fit of the sources of `root`, whose skeleton is `skeleton`, the bones of `forced`
 *  made parts too; `MODULE_OFF` while the compiler module of the world whose scene holds `root` is
 *  off (`compilerForFit`), `RangeError` when its bones are not the skeleton's — sources of another
 *  model. */
async function fitOf(
  root: Object3D,
  skeleton: RagdollSkeleton,
  options: RagdollFitOptions,
  forced: readonly number[],
) {
  const { source, ...job } = options
  const { fitRagdollInPage } = await compilerForFit(root)
  const { ragdoll } = await fitRagdollInPage(source, job, forced)
  const foreign =
    ragdoll && bindAsset(ragdoll, skeleton).problems.find(({ field }) => field.startsWith('bone'))
  if (foreign)
    throw new RangeError(`The sources fit bones ${skeleton.label} lacks: ${foreign.message}.`)
  return ragdoll
}

/** The rank in `asset`, bound to `skeleton`, of the part on the nearest bone above `rank`; -1 for
 *  none. */
function parentIn(skeleton: RagdollSkeleton, rank: number, asset: RagdollAsset | null) {
  const parts = asset ? bindAsset(asset, skeleton).asset.parts : []
  for (let at = skeleton.parentOf(rank); at >= 0; at = skeleton.parentOf(at)) {
    const found = parts.findIndex(({ bone }) => bone === at)
    if (found >= 0) return found
  }
  return -1
}

/**
 * `fitted`'s part on bone `rank` of `skeleton`, as it joins `asset`: its `parent` the rank in
 * `asset` of the part on the nearest bone above it, -1 for none; `RangeError` when the fit made
 * none — a bone no vertex of the skin weighs on, as Unreal makes no body for one.
 */
function partOfFit(
  skeleton: RagdollSkeleton,
  rank: number,
  fitted: RagdollAsset | null,
  asset: RagdollAsset | null,
): RagdollPart {
  const part = fitted?.parts.find(({ bone }) => bone === rank)
  if (!part)
    throw new RangeError(
      `${skeleton.label}'s bone ${rank} holds no vertex of its skin: no part fits it.`,
    )
  return Object.freeze({ ...part, parent: parentIn(skeleton, rank, asset) })
}

/** `ragdoll.refit`: the whole asset the compile fits to `root`'s sources with `options.ragdoll`. */
export const refitRagdoll = (root: Object3D, options: RagdollFitOptions) =>
  fitOf(root, skeletonOf(root), options, [])

/** `ragdoll.fitPart`: the part the compile fits to `bone` once it is made one, as it joins
 *  `options.asset` (a compiled model's own ragdoll by default). */
export async function fitRagdollPart(
  root: Object3D,
  bone: number | string,
  options: RagdollPartFitOptions,
) {
  const skeleton = skeletonOf(root),
    rank = rankOf(skeleton, bone)
  const { asset = ownAsset(root), ...fit } = options
  return partOfFit(skeleton, rank, await fitOf(root, skeleton, fit, [rank]), asset)
}
