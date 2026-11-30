import type { LoadOptions } from './scene.ts'
import { placeModel, type LoadedModel } from './models/loadedModel.ts'
import type { ModelReading } from './models/modelLoad.ts'
import { families } from '../host/families.ts'
import { answerModelInstances } from './models/modelInstances.ts'
import { loadModelOfAnyFormat } from './models/modelFormat.ts'
import type { PageCache } from '../../geometry/streaming/pageCache.ts'
import { createDeferred, settledAll } from '../../../../sdk-core/src/runtime/deferred.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { JobProgress } from '../../../../sdk-core/src/runtime/jobs/jobs.ts'

/** Who hears the models a world reads. */
type Hears = {
  /** Each model the scene adds, once it holds it: the world reads its scene settings. */
  added?: (model: LoadedModel) => void
  /** Each manifest once read, before its scene: a session running asks what the model will draw
   *  with (`Engine.foreseeManifest`). */
  foreseen?: (metadata: ClusterManifest) => void
  /** Whether the world's models deform now, the deformation module's word: a manifest read while
   *  it is off starts none of the deformation's code (`ModelReading.deforms`). */
  deforms?: () => boolean
  /** Each load as it begins: what hears its progress, and its end once its model is in the scene
   *  or its load failed — the world's loading (`loading/state.ts`). */
  started?: () => { progress(event: JobProgress): void; ended(): void }
}

/** The scope a model is asked at, and the key the world reads it once by: that scope and its
 *  address. */
function askOf(url: string, options: LoadOptions) {
  const scope =
    options.scope === undefined ? undefined : options.scope === 'full' ? 'full' : 'slice'
  const at = new URL(url, globalThis.document?.baseURI ?? 'http://localhost/').href
  return { scope, key: `${scope ?? ''} ${at}` } as const
}

/** A compiled model's read (`loadModel`), of the manifest's family, which its read begins with:
 *  fetched first, as the manifest's read fetched it. */
const readModel = async (url: string, reading: ModelReading) =>
  (await families.manifestLoad.load()).loadModel(url, reading)

/** The loads a world's models are in flight by, each settled once the scene holds its model
 *  (`added`) or once its load failed: those the first session waits for (`waited`), and all. */
function loadFlights() {
  const waited = new Set<Promise<void>>(),
    flying = new Set<Promise<void>>()
  /** What settles each load once the scene says it holds the model (`added`). */
  const holding = new Map<LoadedModel, () => void>()
  return {
    /** `loading` flies until its model is in the scene; a session not yet opened waits for it
     *  when `waits`. */
    fly(loading: Promise<LoadedModel>, waits: boolean, ended?: () => void) {
      const { promise, resolve: settle } = createDeferred<void>()
      const landed: Promise<void> = promise.then(
        () => void (waited.delete(landed), flying.delete(landed), ended?.()),
      )
      flying.add(landed)
      if (waits) waited.add(landed)
      loading.then((model) => void holding.set(model, settle), settle)
    },
    waited: () => settledAll(waited),
    flying: () => settledAll(flying),
    added(model: LoadedModel) {
      holding.get(model)?.()
      holding.delete(model)
    },
  }
}

/**
 * The one door for every model a world's scene loads: its format is read from its content, then
 * its loader — today the compiled manifest's alone — reads it (`models/modelFormat.ts`), once the world
 * holds its device. A world that draws nothing yet opens its first session once the models asked
 * for meanwhile are in its scene (`loading`): one session opens on all of them. Each model leaves
 * its baked images to its cache, whose levels the session reads. A world already holding a session
 * (`held`) waits for nothing: a model it loads joins that session in place (`models/modelJoin.ts`).
 * A manifest the world read already — the same address at the same scope — is never read again:
 * its load resolves to another placement of the model read first (`placeModel`), its own world
 * over the same manifest, graph, images, pages and buffers, which the world draws as one more row
 * of the same sources. A manifest read is told at once (`foreseen`), before the scene it names is
 * read: a session already running asks the pipelines the model will draw with beside that read.
 */
export function worldModelLoader(
  ready: Promise<unknown>,
  signal: AbortSignal | undefined,
  /** The world's page cache, which its models and sessions read through. */
  pageCache: PageCache,
  /** Whether a session is open or opening: it can no more be based on a model not yet loaded. */
  held: () => boolean = () => false,
  /** Who hears the models the world reads (`Hears`). */
  hears: Hears = {},
) {
  // Every model a page holds was read by a loader: `object.instances` of one is answered.
  answerModelInstances()
  /** The load of each manifest the world read, by its address: a manifest asked again is placed
   *  again (`placeModel`), never read again. */
  const read = new Map<string, Promise<LoadedModel>>()
  const flights = loadFlights()
  /** The model `url` names at `scope`: read once per world, placed again for every later ask. */
  const modelAt = (url: string, options: LoadOptions) => {
    const { scope, key } = askOf(url, options)
    const first = read.get(key)
    if (first) return first.then(placeModel)
    const reading = {
      scope,
      signal: options.signal ?? signal,
      onProgress: options.onProgress,
      pageCache,
      onManifest: hears.foreseen,
      deforms: hears.deforms,
    } as const
    const loading = ready.then(() => loadModelOfAnyFormat(url, reading, { manifest: readModel }))
    read.set(key, loading)
    // A read that failed is asked again by the next load.
    loading.catch(() => read.get(key) === loading && read.delete(key))
    return loading
  }
  const load = async (url: string, options: LoadOptions) => {
    const waits = !held()
    const heard = hears.started?.()
    const onProgress = (event: JobProgress) => (heard?.progress(event), options.onProgress?.(event))
    const loading = modelAt(url, heard ? { ...options, onProgress } : options)
    flights.fly(loading, waits, heard?.ended)
    return loading
  }
  return Object.assign(load, {
    /** The loads a session about to open waits for; none when there are none. */
    loading: flights.waited,
    /** Every load in flight, until its model is in the scene or its load failed; none when there
     *  are none: what a wait for the world's image waits for. */
    flying: flights.flying,
    /** The scene holds `model` (`Scene.load`): the world hears it, a session waiting for it may
     *  open. */
    added(model: LoadedModel) {
      hears.added?.(model)
      flights.added(model)
    },
  })
}
