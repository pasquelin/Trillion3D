import { signalWith } from '../../../sdk-core/src/runtime/followSignal.ts'
import { explorerSwitch } from '../../../sdk-core/src/runtime/explorerSwitches.ts'
import { trackSettings } from '../../../sdk-core/src/contracts/settingRules.ts'
import {
  exposureCurveScaleTable,
  exposureCurveTable,
} from '../../../sdk-core/src/contracts/exposureCurveTable.ts'
import { resolveExposureMeterMask } from '../../../sdk-core/src/contracts/exposureMeterMask.ts'
import { resolveAmbientCubemap } from '../../../sdk-core/src/contracts/ambientCubemapOptions.ts'
import type { WorldRootsHold } from '../geometry/hlod/worldRoots.ts'
import { drawnWorldRoots } from '../geometry/hlod/drawnChain.ts'
import { isCancelled, pixelRatioOf } from './engine/common.ts'
import { resolvedFamilies } from './engine/familySettings.ts'
import { createMeshFiles, readMeshLight, type MeshLight } from '../lighting/meshFiles.ts'
import { rayTracingReader } from '../lighting/rays/sceneTrace/rayTracingLoad.ts'
import { hairStrandsReader } from '../modules/hair/file/engine.ts'
import { lightmapAtOpen, bakedLightVolumeReader } from '../modules/bakedLight/file/engine.ts'
import { unmetered } from '../geometry/cluster/byteMeter.ts'
import {
  createSceneLightStore,
  type SceneLightStore,
} from '../../../sdk-core/src/scene/light/store.ts'
import { createSceneFogVolumeStore } from '../../../sdk-core/src/scene/volume/store.ts'
import { createSceneDecalStore } from '../../../sdk-core/src/scene/decal/store.ts'
import { createScenePlanarReflectionStore } from '../../../sdk-core/src/scene/planarReflection/store.ts'
import { createSceneFogSphereStore } from '../../../sdk-core/src/scene/fogSphere/store.ts'
import { createSceneCubeCaptureStore } from '../../../sdk-core/src/scene/cubeCapture/store.ts'
import { createSceneDensityVolumeStore } from '../../../sdk-core/src/scene/densityVolume/store.ts'
import { sparseVolumesReader } from '../modules/volumes/file/engine.ts'
import { dagWarningsDiagnostic } from '../../../sdk-core/src/contracts/dagWarnings.ts'
import { createTextureCaches, type TextureCache } from '../materials/texture/textureCaches.ts'
import { resolveDiagnosticGpuVariant } from '../diagnostic/experiments/gpuVariant.ts'
import { declareImportedLights, loadImportedLights } from '../lighting/importedLights.ts'
import { lightProfileReader } from '../modules/lightProfiles/file/engine.ts'
import type { EngineContext, Engine } from './engine/types.ts'
import type { EngineFactory } from './engine/factory.ts'
import type { ExplorerPageSources } from './pageSources.ts'
import type { ExplorerSession } from './session.ts'
import { moduleGatesOf } from './moduleGatesOf.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { drawingSize } from '../gpu/core/drawingSize.ts'
import { checkFixedTimeStep } from './interactiveOptions.ts'
import { reportUncaught } from './thrown.ts'

type Inputs = {
  source: Object3D
  draws: EngineContext['draws']
  /** The caches the scene's textures come from: its own, or each model of a world. */
  textureCaches: readonly TextureCache[]
  /** The first rank of the meshes of the scene's own cache in a world (`WorldRanks.model`): none for
   *  a world opened on no model, or a scene that is no world's. */
  meshOffset?: number
  pageSources: ExplorerPageSources
  gpuDevice?: GPUDevice
  /** What builds the session's engine: the WebGPU page raster's factory. */
  factory: EngineFactory
  /** The page's own lights, declared into the store before the engine prepares (`ExplorerSource.lights`). */
  lights?: (store: SceneLightStore) => void
  /** Whether the camera the first view is framed through draws an orthographic box (`EngineContext.orthographicView`). */
  orthographic?: boolean
  /** Manifest url base: what locates the scene's own files. */
  base: string
  frameBudget?: EngineContext['frameBudget']
  /** Each model's world roots: the pinned top and the bundles its placed cells hold (#1237). */
  worldRoots: readonly WorldRootsHold[]
}

/** One light store per session, one of the objects voxelised into the fog's volume
 *  (`sceneVolumes`), one of the decals (`sceneDecals`) and one of the fog spheres
 *  (`sceneFogSphere`): the engine reads them and the
 *  host writes them, with the page's own lights (`declare`) and those the
 *  source file carried declared before the engine: the `auto` view knows from its first frame
 *  that it has a source, and no engine prepares on an empty store that would then be pushed. A
 *  cache without this product declares none. What the compiler named without being able to fix
 *  it — a DAG that is not mounted — is said at open too: a fact of the cache. */
async function sessionLights(
  session: ExplorerSession,
  base: string,
  declare?: (store: SceneLightStore) => void,
) {
  const { options, scope, metadata, signal, diagnose } = session
  const sceneLights = createSceneLightStore()
  let importedLightIds: string[] = []
  if (explorerSwitch(options, 'importedLights')) {
    const imported = await loadImportedLights(base, signal)
    importedLightIds = declareImportedLights(sceneLights, imported.lights)
    if (importedLightIds.length || Object.keys(imported.rejected).length)
      diagnose('imported-lights', 'Lights declared by the source file', {
        kind: 'preparation',
        declared: importedLightIds.length,
        rejected: imported.rejected,
        scope,
      })
  }
  // Then the page's own, in the order the first frame wrote them after the file's: the preparation
  // reads every light the first image is lit by.
  declare?.(sceneLights)
  const dagWarnings = dagWarningsDiagnostic(metadata)
  if (dagWarnings)
    diagnose(dagWarnings.phase, dagWarnings.message, {
      kind: 'preparation',
      ...dagWarnings.context,
    })
  return {
    sceneLights,
    importedLightIds,
    sceneVolumes: createSceneFogVolumeStore(),
    sceneDecals: createSceneDecalStore(),
    sceneFogSphere: createSceneFogSphereStore(),
    sceneCubeCapture: createSceneCubeCaptureStore(),
    scenePlanarReflection: createScenePlanarReflectionStore(),
    sceneDensityVolumes: createSceneDensityVolumeStore(),
  }
}

/** What the session's options hand the engine as they are. */
function optionContext(session: ExplorerSession) {
  const { options, diagnosticChannel } = session
  exposureCurveTable(options.exposureCurve) // refused at the opening when it is not a curve
  exposureCurveScaleTable(options.localExposureHighlightContrastCurve)
  exposureCurveScaleTable(options.localExposureShadowContrastCurve)
  checkFixedTimeStep(options.fixedTimeStep) // refused at the opening when it is no step
  return {
    maxResidentPages: options.maxResidentPages,
    pixelError: options.pixelError,
    ownLoop: explorerSwitch(options, 'interactive'),
    pixelRatio: () => pixelRatioOf(options),
    worldClock: options.worldClock,
    realClock: options.realClock,
    why: options.why,
    time: options.time,
    maxTextureTransferBytesPerFrame: options.maxTextureTransferBytesPerFrame,
    maxTextureUploadMsPerFrame: options.maxTextureUploadMsPerFrame,
    temporalAntialiasing: options.temporalAntialiasing,
    renderScale: options.renderScale,
    maxFrameRate: options.maxFrameRate,
    effects: options.effects,
    // The modules' words on the world's images, each read live by the frame (`moduleGatesOf`).
    ...moduleGatesOf(options),
    geometryPoolBytes: options.geometryPoolBytes,
    // The settings declared by rule (`SETTING_FAMILIES`), each refused at the opening when of
    // another kind or out of range, as the world refuses them.
    ...resolvedFamilies(options),
    exposureCurve: options.exposureCurve,
    localExposureHighlightContrastCurve: options.localExposureHighlightContrastCurve,
    localExposureShadowContrastCurve: options.localExposureShadowContrastCurve,
    exposureMeterMask: resolveExposureMeterMask(options.exposureMeterMask), // refused when not a picture
    ambientCubemap: resolveAmbientCubemap(options).ambientCubemap, // refused when not a cube
    admitGpuMemory: options.admitGpuMemory,
    texturePoolBytes: options.texturePoolBytes,
    textureCompression: options.textureCompression,
    stageProfile: options.stageProfile,
    feedbackTargetAB: options.feedbackTargetAB === true,
    drawConverged: options.drawConverged === true,
    // The diagnostic variant is checked here, once: outside `trace`, it is refused.
    diagnosticGpuVariant: resolveDiagnosticGpuVariant(
      options.diagnosticGpuVariant,
      diagnosticChannel.detail,
    ),
    slotFloor: options.slotFloor,
    guides: options.guides,
    particles: options.particles,
    grassBlades: options.grassBlades,
    // Bounced light stays off unless asked: its step holds 1.1 to 1.3 ms on Emerald, above 1 ms.
    bounce: options.bounce,
    freezeTemporalSequences: options.freezeTemporalSequences === true,
    worldImageClock: options.fixedTimeStep !== undefined || !!options.reference,
    reference: !!options.reference,
  }
}

/** What the context holds of the scene's lightmap: its reader, and what the session opened with. */
type LightmapContext = Pick<
  EngineContext,
  'bakedLightVolumeFile' | 'bakedLightVolumeData' | 'readBakedLightVolumeCell'
>

/** The page's `listener` of the contents the session on `canvas` refuses, as the engine calls it from inside its
 *  own steps: what it throws is reported to the page (`reportUncaught`), and the step ends as if it
 *  had returned. None where the page gives none. */
const refusalsHeard = (
  listener: EngineContext['onContentRefused'],
  canvas: ExplorerSession['canvas'],
) =>
  listener &&
  ((what: string, reason: string) => {
    try {
      listener(what, reason)
    } catch (error) {
      const view = canvas.ownerDocument?.defaultView ?? undefined
      reportUncaught("A refused content's listener threw; the session went on", error, view)
    }
  })

/** The fields and imprints the session opens on, `light`, its first cache's, and the caches whose
 *  meshes light its scene from then on, `heard` told of one refused: the console, where the page
 *  hears none. */
const lightOfMeshes = (
  // No model of a world has the rank -1: one it joins first is read, not taken for the opening's.
  { base, meshOffset = -1, pageSources }: Inputs,
  world: WorldRootsHold | undefined,
  light: MeshLight,
  heard: EngineContext['onContentRefused'],
) => {
  const meshFiles = createMeshFiles([{ base, offset: meshOffset }, light], {
    read: (file, stop) => readMeshLight(file, stop, pageSources.pageCache.readRange),
    refused: heard ?? ((what, reason) => console.warn(`[trillion3d] ${what}: ${reason}`)),
  })
  const first = meshFiles.take(world?.base)
  return { distanceFields: first?.fields, meshImprints: first?.imprints, meshFiles }
}

/** The context the engine is built on: the scene, the readers of the cache, the session's lights. */
function engineContext(
  session: ExplorerSession,
  inputs: Inputs,
  lights: Awaited<ReturnType<typeof sessionLights>>,
  light: MeshLight,
  lightmap: LightmapContext,
): EngineContext {
  const { canvas, metadata, signal, diagnosticChannel, diagnose } = session
  const { indices, streamer, pageCache } = inputs.pageSources
  const drawn = drawingSize(canvas)
  const onContentRefused = refusalsHeard(session.options.onContentRefused, canvas)
  // The world roots the scene's own manifest opened ride the context; their pages, as every
  // geometry page, are slices of bundles the session's one reader serves
  // (`../geometry/hlod/worldRuns.ts`). The cut draws one world DAG: the first a model of the scene
  // holds, drawn (`WorldRootsHold.dag`).
  const worldRoots = drawnWorldRoots(inputs.worldRoots)
  // The caches the scene's textures come from, their levels held among the pages the streamer
  // reads, in their page cache.
  const textureCaches = createTextureCaches(pageCache, signal, streamer.numRetries)
  textureCaches.add(inputs.textureCaches)
  // Every write of its settings is a writer's (`api/ruleApi.ts`): tracked, so a frame reads a rest once.
  return trackSettings({
    ...optionContext(session),
    source: inputs.source,
    metadata,
    indices,
    // The session's reads: the engine's own signal when it has one, the session's life at least.
    readPage: (url) => streamer.read(url, streamer.signal),
    admitPages: (pages) => streamer.admit(pages),
    forgetPages: (urls) => streamer.forget(urls),
    onContentRefused,
    placedTargets: session.options.placedTargets,
    arriving: session.options.arriving,
    declared: session.options.declared,
    readGeometryPage: (url, own, priority) =>
      streamer.readBytes(url, own ?? streamer.signal, priority),
    geometryPageFailed: streamer.failed,
    worldRoots,
    // The session's own list: what joins in place is added to it, what is let go taken out.
    draws: [...inputs.draws],
    signal,
    onDiagnostic: diagnosticChannel.enabled ? diagnosticChannel.emit : undefined,
    preparationStep: (step) => diagnose('engine-preparation-step', step, { kind: 'preparation' }),
    diagnosticDetail: diagnosticChannel.detail,
    viewport: [drawn.width, drawn.height],
    gpuDevice: inputs.gpuDevice,
    gpuCanvas: canvas,
    textureCaches,
    ...lights,
    ...lightOfMeshes(inputs, worldRoots, light, onContentRefused),
    rayTracingFile: rayTracingReader(metadata, inputs.base, signal, unmetered),
    hairStrandsFile: hairStrandsReader(metadata, inputs.base, signal, unmetered),
    sparseVolumesFile: sparseVolumesReader({ metadata, base: inputs.base }, signal, unmetered),
    lightProfileFile: lightProfileReader(inputs.base, signal),
    ...lightmap,
    frameBudget: inputs.frameBudget,
    orthographicView: inputs.orthographic,
  })
}

/** Prepares `engine`; a failure is diagnosed and thrown, the engine released — awaited when the
 *  session or the engine cancelled it (nothing of it outlives the session), not otherwise. */
async function prepareEngine(session: ExplorerSession, engine: Engine) {
  const { scope, signal, diagnose } = session
  const preparation = { kind: 'preparation' as const, scope }
  diagnose('engine-preparation-start', 'Engine preparation started', { ...preparation })
  try {
    await engine.prepare()
  } catch (error) {
    // A release that fails is diagnosed; what went wrong before it still goes on.
    const release = async () => {
      try {
        await engine.dispose()
      } catch (disposeError) {
        diagnose('engine-dispose-error', 'Engine release failed', {
          kind: 'error',
          error: String(disposeError),
          scope,
        })
      }
    }
    // Cancelled — the session closed, or the engine did: nothing failed. An abort neither asked
    // for is a failure like any other.
    if (isCancelled(engine.signal ?? signal)) {
      await release()
      throw error
    }
    diagnose('engine-preparation-error', 'Engine preparation failed', {
      kind: 'error',
      error: String(error),
      scope,
    })
    void release() // the failure is thrown without waiting for the release
    throw error
  }
  diagnose('engine-preparation-complete', 'Engine preparation completed', { ...preparation })
}

/** Builds and prepares the session's one engine on the context `engineContext` makes. */
export async function prepareExplorerEngine(session: ExplorerSession, inputs: Inputs) {
  const { indices, streamer, preload } = inputs.pageSources
  const { readRange } = inputs.pageSources.pageCache
  // The lights the source declared, the sidecars the cache carries — the meshes' distance fields
  // and imprints, none for a cache whose meshes built none — and the scene's baked indirect light,
  // none for a cache whose job baked none nor while the baked light module is off: read together,
  // none waiting on another. One that fails stops the others' reads.
  const failed = new AbortController()
  const reading = signalWith(failed.signal, session.signal)
  const file = bakedLightVolumeReader(session.metadata, inputs.base, reading, unmetered, readRange)
  const [lights, light, read] = await Promise.all([
    sessionLights(session, inputs.base, inputs.lights),
    readMeshLight(
      { metadata: session.metadata, base: inputs.base, offset: inputs.meshOffset ?? 0 },
      reading,
      readRange,
    ),
    lightmapAtOpen(session.options, file),
  ]).catch((error) => {
    failed.abort(error)
    throw error
  })
  const context = engineContext(session, inputs, lights, light, {
    bakedLightVolumeFile: file,
    bakedLightVolumeData: read?.data,
    readBakedLightVolumeCell: read?.readCell,
  })
  const engine = inputs.factory(context)
  await prepareEngine(session, engine)
  if (preload !== 'all') indices.clear()
  // The engine's host tables, which follow the view, and the world roots the models hold come out
  // of the cached pages' CPU share: reserved once prepared, then as each frame says them.
  const roots = inputs.worldRoots
  const hostBytes = () =>
    roots.reduce((bytes, held) => bytes + held.reserved(), engine.hostTableBytes())
  streamer.reserve(hostBytes())
  return { viewport: context.viewport!, context, engine, hostBytes }
}
