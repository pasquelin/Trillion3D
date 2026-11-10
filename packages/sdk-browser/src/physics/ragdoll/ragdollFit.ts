/**
 * A RAGDOLL FITTED AT RUN TIME, as the Physics Asset editor regenerates its bodies or adds one to a
 * bone (`FPhysicsAssetUtils::CreateFromSkeletalMesh`, `FPhysicsAssetEditorSharedData::MakeNewBody`):
 * by the compiler itself, run in the page (`../../compiler/pageCompile.ts`, `--fit-ragdoll`), on
 * the model's sources with the job's `ragdoll` settings — the one fit a compile runs, never a second
 * rule here. The page only checks what comes back against the model it is for and, for one part,
 * ranks the part above it in the asset it joins.
 */
import type {
  RagdollAsset,
  RagdollPart,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { checkRagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
import type { RagdollFitOptions, RagdollPartFitOptions } from '../../api/ragdollFamily.ts'
import { families } from '../../session/host/families.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { boneRank } from '../../session/world/models/modelSkeleton.ts'
import { hasBoneOf } from './ragdoll.ts'

/** The name `model` is told by in a refusal. */
const nameOf = (model: LoadedModel) => model.name || model.record.manifestUrl

/** The rank of `bone` — a rank or a name — in `model`'s skeleton; `RangeError` for one it lacks. */
function rankOf(model: LoadedModel, bone: number | string) {
  const rank = typeof bone === 'number' ? bone : boneRank(model.record, bone)
  if (!model.skeleton.bones.some(({ index }) => index === rank))
    throw new RangeError(`Model ${nameOf(model)} has no bone ${bone}.`)
  return rank
}

/** The compile's fit of `model`'s sources, the bones of `forced` made parts too; `RangeError` when
 *  its bones are not `model`'s — sources of another model. */
async function fitOf(model: LoadedModel, options: RagdollFitOptions, forced: readonly number[]) {
  const { source, ...job } = options
  const { fitRagdollInPage } = await families.browserCompiler.load()
  const { ragdoll } = await fitRagdollInPage(source, job, forced)
  const foreign =
    ragdoll && checkRagdollAsset(ragdoll, hasBoneOf(model)).find((p) => p.field === 'bone')
  if (foreign)
    throw new RangeError(`The sources fit bones model ${nameOf(model)} lacks: ${foreign.message}.`)
  return ragdoll
}

/** The rank in `asset` of the part on the nearest bone above `rank` in `model`'s skeleton; -1 for
 *  none. */
function parentIn(model: LoadedModel, rank: number, asset: RagdollAsset | null) {
  const above = new Map(model.skeleton.bones.map(({ index, parent }) => [index, parent]))
  for (let at = above.get(rank) ?? -1; at >= 0; at = above.get(at) ?? -1) {
    const found = asset?.parts.findIndex(({ bone }) => bone === at) ?? -1
    if (found >= 0) return found
  }
  return -1
}

/**
 * `fitted`'s part on bone `rank` of `model`, as it joins `asset`: its `parent` the rank in `asset` of
 * the part on the nearest bone above it, -1 for none; `RangeError` when the fit made none — a bone
 * no vertex of the skin weighs on, as Unreal makes no body for one.
 */
function partOfFit(
  model: LoadedModel,
  rank: number,
  fitted: RagdollAsset | null,
  asset: RagdollAsset | null,
): RagdollPart {
  const part = fitted?.parts.find(({ bone }) => bone === rank)
  if (!part)
    throw new RangeError(
      `Model ${nameOf(model)}'s bone ${rank} holds no vertex of its skin: no part fits it.`,
    )
  return Object.freeze({ ...part, parent: parentIn(model, rank, asset) })
}

/** `ragdoll.refit`: the whole asset the compile fits to `model`'s sources with `options.ragdoll`. */
export const refitRagdoll = (model: LoadedModel, options: RagdollFitOptions) =>
  fitOf(model, options, [])

/** `ragdoll.fitPart`: the part the compile fits to `bone` once it is made one, as it joins
 *  `options.asset` (the model's own ragdoll by default). */
export async function fitRagdollPart(
  model: LoadedModel,
  bone: number | string,
  options: RagdollPartFitOptions,
) {
  const rank = rankOf(model, bone)
  const { asset = model.skeleton.ragdoll, ...fit } = options
  return partOfFit(model, rank, await fitOf(model, fit, [rank]), asset)
}
