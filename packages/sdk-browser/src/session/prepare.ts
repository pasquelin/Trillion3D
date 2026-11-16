import { signalWith } from '../../../sdk-core/src/runtime/followSignal.ts'
import type { EngineContext, Engine } from './engine/types.ts'
import { configureExplorer } from './capabilities.ts'
import { probeExplorerCapabilities } from './capabilityProbe.ts'
import { prepareExplorerEngine } from './engine.ts'
import { createExplorerCamera } from '../camera/session/camera.ts'
import { openExplorerPageSources, type ExplorerPageSources } from './pageSources.ts'
import {
  STREAMING_RULES,
  type StreamingOptions,
} from '../../../sdk-core/src/contracts/streamingOptions.ts'
import { readSetting } from '../../../sdk-core/src/contracts/settingRules.ts'
import { primeFirstView, sessionScene } from './sessionScene.ts'
import { streamFailed } from '../scene/drive/streaming.ts'
import { loadPreparedScene } from '../scene/drive/loadScene.ts'
import { sessionFrameBudget, type FrameClock } from '../geometry/integration/frameBudget.ts'
import { sessionFamilies } from './familyUse.ts'
import { loadEngineCode, webgpuEngine } from './engine/factory.ts'
import type { ExplorerSession } from './session.ts'
import { standServed } from '../geometry/streaming/served.ts'
import type { ViewCamera } from '../camera/world.ts'
import type { SceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'
import { graphsArriving } from '../materials/graph/graphCompiler.ts'
import type { DrawSource } from '../geometry/selection/drawSource.ts'

/** What a session owns as it opens, released by whoever ends it: by its failure path before the
 *  runtime exists (`explorer.ts`), by the runtime's disposal after. */
export type ExplorerResources = {
  source?: EngineContext['source']
  gpuDevice?: GPUDevice
  /** The session's one engine, once prepared. */
  engine?: Engine
  /** The session's read queue, from its opening: an opening that fails closes it. */
  streamer?: ExplorerPageSources['streamer']
  /** Aborted once the opening failed: what a branch of it builds later, it releases itself. */
  opening?: AbortController
}

/** The scene a loader builds: what `loadPreparedScene` returns. */
export type ExplorerScene = Awaited<ReturnType<typeof loadPreparedScene>>

/** A scene the caller already holds, handed to `openMeasuredWorld` in place of a manifest URL. */
export type ExplorerSource = {
  manifestUrl: string
  metadataUrl: string
  base: string
  metadata: import('../../../sdk-core/src/contracts/geometry.ts').ClusterManifest
  scene: Omit<ExplorerScene, 'associations'>
  /** Puts the session's camera where the page draws from, before anything is read for it: a
   *  partitioned scene reads and sizes its cells for that camera, not the framing one. */
  placeCamera?: (camera: ViewCamera) => void
  /** Moves a node of the page's own scene by name, when the session draws a world built in code
   *  (`world/runtime.ts`): its engines hold that scene as rows, not as named nodes. */
  moveNamed?: (nodeName: string, matrix: Float32Array) => void
  /** Declares the page's own lights, its environment and the lit view into the session's store
   *  before its engine prepares (`world/runtimeParts.ts`): the preparation compiles the programs
   *  the lit first image binds beside the others, never at the first frames (`engine.ts`). */
  lights?: (store: SceneLightStore) => void
}

export type Inputs = {
  scene?: ExplorerSource['scene']
  placeCamera?: ExplorerSource['placeCamera']
  lights?: ExplorerSource['lights']
  manifestUrl: string
  metadataUrl: string
  base: string
  resources: ExplorerResources
  progress: (phase: string, completed: number, total: number, message: string) => void
}

/** A session's prepared engine and streams (`prepareExplorer`): not the partitions it opened with,
 *  handed beside them to its frame alone (`createSessionFrame`). */
export type PreparedExplorer = ReturnType<typeof preparedExplorer>['prepared']

/** The scene the opening loaded (`sessionScene`). */
type LoadedScene = Awaited<ReturnType<typeof sessionScene>>

/** The camera the first view is framed with, placed, and the first view primed through it. Framing
 *  replays the buffer reserved at load, then returns it: it is its last reader. */
async function frameFirstView(
  session: ExplorerSession,
  inputs: Inputs,
  loadedScene: LoadedScene,
  pageSources: ExplorerPageSources,
) {
  const { canvas, options } = session
  const cameraState = createExplorerCamera(
    loadedScene.source,
    canvas,
    options,
    loadedScene.framingLot,
  )
  loadedScene.framingLot?.release()
  inputs.placeCamera?.(cameraState.camera)
  await primeFirstView(session, loadedScene, cameraState.camera, pageSources.streamer)
  return cameraState
}

/** What the opening hands the session — the scene it loaded, the engine built over it, the
 *  capabilities of the machine and the camera the first view was framed by —, and beside it the
 *  partitions it opened with, which the session's frame takes and follows: no one else keeps the
 *  list, nor a placement among them once its cells leave (#1286). */
function preparedExplorer(
  loadedScene: LoadedScene,
  pageSources: Parameters<typeof prepareExplorerEngine>[1]['pageSources'],
  capabilities: Awaited<ReturnType<typeof probeExplorerCapabilities>>['capabilities'],
  built: Pick<
    Awaited<ReturnType<typeof prepareExplorerEngine>>,
    'viewport' | 'context' | 'engine' | 'hostBytes'
  >,
  frameBudget: FrameClock,
  cameraState: Awaited<ReturnType<typeof frameFirstView>>,
) {
  const { viewport, context, engine, hostBytes } = built
  const prepared = {
    source: loadedScene.source,
    pageSources,
    capabilities,
    viewport,
    context,
    /** The world roots the engine's host tables count (`hostBytes`): a model joining adds its own. */
    worldRoots: loadedScene.worldRoots,
    frameBudget,
    engine,
    /** The CPU bytes the engine's host tables and the world roots hold now, which each frame
     *  reserves off the page cache (`streamer.reserve`). */
    hostBytes,
    ...cameraState,
  }
  return { prepared, partitions: loadedScene.partitions }
}

/** The pages' sources, opened on the queue the opening owns; `retries` reads the streaming tries. */
function openPageSources(
  session: ExplorerSession,
  inputs: Inputs,
  live: AbortSignal,
  retries: () => number,
) {
  const { options, metadata, diagnosticChannel } = session
  const { base, resources, progress } = inputs
  return openExplorerPageSources(
    metadata,
    options,
    base,
    live,
    () => resources.engine,
    diagnosticChannel,
    progress,
    (detail, failedPages, givenUp) =>
      streamFailed(session, resources.engine, { failedPages, givenUp }, detail),
    retries,
  )
}

/** The graphs the surfaces of `draws` wear, one declaration or each of a list: what the session's
 *  preparation fetches the material graph's compiler for before its engine reads them. */
function* drawnGraphs(draws: readonly DrawSource[]) {
  for (const { declaration } of draws)
    if (Array.isArray(declaration)) for (const surface of declaration) yield surface.graph
    else yield declaration.graph
}

export async function prepareExplorer(session: ExplorerSession, inputs: Inputs) {
  const { options, signal, diagnosticChannel } = session
  const { manifestUrl, metadataUrl, base, resources } = inputs
  // The optional families the first frame draws with load beside the scene (#1353).
  const families = sessionFamilies(options, diagnosticChannel.enabled)
  // So does the material graph's compiler, where the scene handed in wears a graph (`drawnGraphs`).
  void graphsArriving(drawnGraphs(inputs.scene?.draws ?? []))
  // The machine is read before the scene: a browser that grants no WebGPU device is refused by
  // name before anything is read for it.
  const { capabilities, gpuDevice } = await probeExplorerCapabilities(session)
  resources.gpuDevice = gpuDevice
  // The WebGPU page raster on the device granted above: its renderer, its own chunk (#1353), and
  // the SDK module load beside the scene; a page's own factory carries its code (`loadEngineCode`).
  const factory = options.engine ?? webgpuEngine
  const engineCode = loadEngineCode(options.engine)
  // The queue first, the scene loaded through it beside the pages it preloads: their longest
  // wait, not their sum. The queue is the opening's until the session takes it (`resources`).
  // Both branches stop once the opening fails (`failedOpening`): what lands later is released.
  const failed = (resources.opening = new AbortController()).signal
  const live = signalWith(failed, signal)
  // The streaming settings the queue reads its tries again from: the session's options till its
  // engine is built, then the engine's context, which `explorer.setStreaming` writes.
  let streaming: StreamingOptions = options
  const opening = openPageSources(session, inputs, live, () =>
    readSetting(STREAMING_RULES, streaming, 'streamingNumRetries'),
  )
  resources.streamer = opening.streamer
  const [pageSources, loadedScene] = await Promise.all([
    opening.sources,
    sessionScene(session, inputs, opening.streamer, live),
  ])
  const { source } = loadedScene
  await configureExplorer(session, {
    ...{ manifestUrl, metadataUrl, base },
    draws: loadedScene.draws,
    pageSources,
  })
  const cameraState = await frameFirstView(session, inputs, loadedScene, pageSources)
  // The frame's one main-thread clock: cells, arrivals, the engine's row records and texture tiles;
  // on a fixed time step, one that stands within a frame (`sessionFrameBudget`).
  const frameBudget = sessionFrameBudget(options.fixedTimeStep)
  // So do the reads served from memory, while the session is open (`standServed`).
  if (options.fixedTimeStep !== undefined && signal) standServed(signal)
  await engineCode // the engine is built once its code and the SDK module have arrived
  const built = await prepareExplorerEngine(session, {
    ...{ source, pageSources, gpuDevice, factory, base, frameBudget },
    lights: inputs.lights,
    orthographic: !!cameraState.camera.orthographic,
    draws: loadedScene.draws,
    textureCaches: loadedScene.textureCaches,
    worldRoots: loadedScene.worldRoots,
  })
  resources.engine = built.engine
  streaming = built.context
  await families
  return preparedExplorer(loadedScene, pageSources, capabilities, built, frameBudget, cameraState)
}
