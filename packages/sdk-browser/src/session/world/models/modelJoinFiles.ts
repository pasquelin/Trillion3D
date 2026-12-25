import type { MeshFile } from '../../../lighting/meshFiles.ts'
import type { LoadedModel, ModelRecord } from './loadedModel.ts'
import type { JoinContext, ModelSession } from './modelJoin.ts'

/** The first rank of `model`'s meshes; none for one that cannot be placed, whose join says why. */
function offsetOf({ models }: JoinContext, model: LoadedModel) {
  try {
    return models.drawsOf(model).offset
  } catch {
    return undefined
  }
}

/** Tells `session` whose meshes' fields and imprints the scene reads, where that changed or it was
 *  never told: each record the session holds a model of — drawn, parked, joining, or destroyed and
 *  drawn till what replaces it is — and each a model of `members` is about to join. One refused
 *  brings none. A joining model's are read beside its pages. */
export function followFiles(
  ctx: JoinContext,
  members: ReadonlySet<LoadedModel>,
  session: ModelSession,
) {
  if (!session.followMeshFiles) return
  const { held } = ctx
  let changed = !ctx.files
  const files = (ctx.files ??= new Map<ModelRecord, MeshFile>()),
    drawn = new Set<ModelRecord>()
  for (const [model, { state }] of held) if (state !== 'refused') drawn.add(model.record)
  for (const model of members) {
    const { record } = model
    if (held.get(model)?.state === 'refused') continue
    drawn.add(record)
    if (files.has(record)) continue
    const offset = offsetOf(ctx, model)
    if (offset === undefined) continue
    files.set(record, { metadata: record.metadata, base: record.base, offset })
    changed = true
  }
  for (const record of files.keys()) if (!drawn.has(record)) changed = files.delete(record)
  if (changed) session.followMeshFiles([...files.values()])
}
