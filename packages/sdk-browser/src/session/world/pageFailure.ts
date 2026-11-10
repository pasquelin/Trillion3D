import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { LoadedModel } from './models/loadedModel.ts'

/**
 * What `world.awaitPages` rejects with when a page its view reads cannot arrive — read past its
 * tries (`../../geometry/streaming/failures.ts`), its request given up once it brought nothing for
 * the loader's wait (`../../geometry/cluster/activityWatch.ts`) —: the read's failure, named by the
 * model whose page it is, as Unreal's streaming names the package a request failed for. A page is
 * a model's when it lies in the folder the model's files are read against (`ModelRecord.base`), the
 * deepest such folder among `models`. Any other error, and a page of no model, as it came.
 */
export function namedPageFailure(error: unknown, models: Iterable<LoadedModel>) {
  if (!(error instanceof EngineError) || error.code !== 'PAGE_STREAM_FAILED') return error
  const { key } = error.details
  if (typeof key !== 'string') return error
  let owner: LoadedModel | undefined
  for (const model of models) {
    const { base } = model.record
    if (key.startsWith(base) && base.length > (owner?.record.base.length ?? -1)) owner = model
  }
  if (!owner) return error
  const model = owner.record.manifestUrl
  const named = new EngineError('PAGE_STREAM_FAILED', `${model}: ${error.message}`, {
    ...error.details,
    model,
  })
  return Object.assign(named, { cause: error })
}
