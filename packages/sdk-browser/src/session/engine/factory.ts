import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { families } from '../host/families.ts'
import { mathBatchModule } from '../../geometry/decode/batchState.ts'
import type { Engine, EngineContext } from './types.ts'

/** The engine's id, its WebGPU page raster's: what a report and its stage profile name it by. */
export const WEBGPU_ENGINE_ID = 'webgpu-page-raster'

/** What builds the engine from the session's context: `webgpuEngine`, or the factory a measured
 *  page hands the session (`MeasuredWorldOptions.engine`). */
export type EngineFactory = (context: EngineContext) => Engine

/**
 * The engine as the core holds it (#1353): its renderer is a family, a chunk the page downloads
 * beside the scene so neither waits for the other (`loadEngine`), and this factory builds through
 * it once it has arrived. A session handed its engine (`MeasuredWorldOptions.engine`) loads none.
 */
export const webgpuEngine: EngineFactory = (context) => {
  const code = families.webgpu.get()
  if (!code) throw new EngineError('FAMILY_LOAD_FAILED', 'The WebGPU renderer is not loaded')
  return code.webgpuPagesEngine(context)
}

/** Starts the renderer family; rejects as a family refusal does (`FAMILY_LOAD_FAILED`). Awaited
 *  before the engine is built: a session that fails first leaves it unheard. */
export function loadEngine() {
  const loading = families.webgpu.load()
  loading.catch(() => undefined)
  return loading
}

/** What the engine is built on, whatever the factory: the SDK module, checked against the
 *  batches' contract (`mathBatchModule`) — the tables of a catalogue of ranks live in its arena
 *  from the engine's making and every growth after (`../../geometry/streaming/hostRanks.ts`), and
 *  nothing else loads it on the main thread for a page whose meshes are cut in the page worker or
 *  recalled from the cut store —, and the renderer family unless the session is handed its
 *  factory (`own`, `MeasuredWorldOptions.engine`). Rejects as either does; awaited before the
 *  engine is built, a session that fails first leaving it unheard. */
export function loadEngineCode(own: EngineFactory | undefined) {
  const loading = Promise.all([mathBatchModule(), own ? undefined : loadEngine()])
  loading.catch(() => undefined)
  return loading
}
