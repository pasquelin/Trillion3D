import type { WhyRecord } from '../../diagnostic/why/record.ts'
import type { TimeRecord } from '../../diagnostic/time/record.ts'
import type { SettingOptions } from '../settingOptions.ts'
import type { AdmitGpuMemory } from '../memory/activeMemory.ts'
import type { TemporalAntialiasingLevel } from '../../../../sdk-core/src/contracts/compilerAbi.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type {
  EngineCapabilities,
  ViewFrameMetrics,
} from '../../../../sdk-core/src/contracts/metrics.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { DiagnosticMode } from '../../../../sdk-core/src/diagnostic/views.ts'
import type { MeshEdges } from '../../../../sdk-core/src/diagnostic/meshEdges.ts'
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { MeshCards } from '../../../../sdk-core/src/lighting/meshCardsFile.ts'
import type { HairStrandsReader } from '../../modules/hair/file/engine.ts'
import type { LightProfileReader } from '../../modules/lightProfiles/file/engine.ts'
import type { RectLightImages } from '../../lighting/rectLightAtlas/images.ts'
import type { RayTracing } from '../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { RayTracingReader } from '../../lighting/rays/sceneTrace/rayTracingLoad.ts'
import type { VolumetricLightmapData } from '../../../../sdk-core/src/lighting/volumetricLightmapFile.ts'
import type {
  ReadLightmap,
  VolumetricLightmapReader,
} from '../../modules/bakedLight/file/engine.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import type { SceneFogVolumeStore } from '../../../../sdk-core/src/scene/volume/store.ts'
import type { SceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import type { SceneLocalFogStore } from '../../../../sdk-core/src/scene/localFog/store.ts'
import type { SceneReflectionCaptureStore } from '../../../../sdk-core/src/scene/reflectionCapture/store.ts'
import type { ScenePlanarReflectionStore } from '../../../../sdk-core/src/scene/planarReflection/store.ts'
import type { SceneHeterogeneousVolumeStore } from '../../../../sdk-core/src/scene/heterogeneousVolume/store.ts'
import type { SparseVolumesReader } from '../../modules/volumes/file/engine.ts'
import type { StageProfile } from '../../../../sdk-core/src/runtime/stageProfile.ts'
import type { EngineDrawCounters, EngineMetrics } from '../../diagnostic/world/metricKeys.ts'
import type { MemoryBudgets, MemoryBudgetsReport } from '../memory/pools.ts'
import type { CpuStepSummary, CpuStepWindow } from '../../diagnostic/time/stage/profiler.ts'
import type { HostCpuStep } from '../host/cpuProfile.ts'
import type { EngineDiagnostic, DiagnosticDetail } from '../../diagnostic/events/types.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { StreamPage } from '../../geometry/streaming/types.ts'
import type { EngineSceneUpdates } from '../../placement/engineSceneUpdates.ts'
import type { EffectsGate } from '../../modules/effects/world/engine.ts'
import type { SlotGate } from '../world/worldModules.ts'
import type { PassSlotFamily } from '../../frame/slots/passSlot.ts'
import type { GuideSet } from '../../modules/guides/engine.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { EngineProbes } from './probes.ts'
import type { ResolvedSky } from '../../../../sdk-core/src/modules/sky/descriptor.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { EngineHit, PlacedTargets, RayFilter, RayReach } from '../../api/query/types.ts'
import type { PresentRect } from '../../gpu/core/presentAt.ts'
import type { RenderScale } from '../../frame/scale/renderScaleOption.ts'
import type { WebgpuViewOptions } from '../../frame/backend/state/persistentView.ts'
import type { TextureCaches } from '../../materials/texture/textureCaches.ts'
import type { HdrViewsJob } from '../../frame/io/hdrCapture.ts'
import type { JoinedObject } from '../../../../sdk-core/src/runtime/joined.ts'
type ViewSize = { width: number; height: number }
/** A view drawn beside the main one (`Engine.addView`). */
export interface EngineView {
  /** Draws the view from `camera`, after the frame's main image; `index` names it in its
   *  metrics. */
  render(camera: ViewCamera, index: number): ViewFrameMetrics
  /** Its drawing buffer's size, canvas pixels; or its rectangle of the main canvas, inside `frame`
   *  where its camera keeps its own shape — of its own canvas, the rest cleared, without `frame`. */
  resize(width: number, height: number, rect?: PresentRect, frame?: PresentRect): void
  setRenderScale(scale: RenderScale | undefined): void
  setTemporalAntialiasing(level: TemporalAntialiasingLevel): void
  /** Leaves, its GPU resources released once the device answered what it asked. */
  release(): Promise<void>
}
/** The engine: the WebGPU page raster (`../../frame/backend/pages.ts`), the session's one renderer.
 *  Every member is its own and required; a test's stand-in casts a partial one. */
export interface Engine extends EngineSceneUpdates, EngineProbes, JoinedObject {
  id: string
  capabilities: EngineCapabilities
  setDiagnostic(mode: DiagnosticMode): void
  /** Lays the edges of every triangle the image shows over the view, or none (`null`), from the
   *  next frame (`../../visibility/passes/meshEdges.ts`). */
  setMeshEdges(edges: MeshEdges | null): void
  /** Holds the main view's cut at the camera it has now, or follows the camera again
   *  (`world.diagnostic.freeze`, `../../frame/render/cutFreeze.ts`). */
  freezeCut(frozen: boolean): void
  /** The indices the main view's next image draws from (`world.diagnostic.sequences`,
   *  `../../frame/render/imageSequences.ts`). */
  imageSequences(): import('../../frame/render/imageSequences.ts').ImageSequences
  /** Restarts them as the view's first image finds them, on a fixed time step alone
   *  (`world.diagnostic.restartSequences`, `restartImageSequences`). */
  restartSequences(): void
  /** The contract light store has changed: the next frame will reread it. */
  refreshSceneLights(): void
  /** The simple lights of the store have changed (`SceneLightStore.setSimpleLights`): the next frame is drawn again with them, and nothing of the
   *  scene's lights is invalidated. */
  refreshSimpleLights(): void
  /** A picture the rect lights hold was registered, replaced, forgotten or written in place
   *  (`world.setRectLightTexture`): the next frame draws it into the atlas, and nothing of the
   *  lights is read again. */
  refreshLightPictures(): void
  /** The store of the objects voxelised into the fog's volume, or the one of the local fog volumes, has changed: the
   *  next frame will read it. */
  refreshFogVolumes(): void
  /** The page asked the reflection captures again: the main view alone draws once, whose image's
   *  look starts them (`encodeReflectionCapture.ts` `recaptureReflections`). */
  recaptureReflections(): void
  /** The sky module's resolved parts for the engine to draw — the sky light's capture, the clouds
   *  with their shadow maps; `undefined` when the module is off, which releases what an earlier word
   *  made. Takes effect at the next frame. */
  applySky(sky: ResolvedSky | undefined): void
  /** The particles module stopped: what the session holds of the world's particles on the GPU —
   *  their pools' states, the arenas, the pipelines, the sort and the counts — given back at once,
   *  made again by the first frame with a pool once it starts. Whether it held any: an image drawn
   *  since showed none where it held none. */
  releaseParticles(): boolean
  /** The effects module stopped, or a part of it: what the session holds of the kinds `off` in each
   *  of its views — their passes' resources, programs and histories, the pass targets once no kind
   *  before tone mapping is left, the view's chain once no kind is on — given back at once, made
   *  again by the first image that draws a pass of one once it starts. Whether it held any. */
  releaseEffects(
    off: readonly import('../../../../sdk-core/src/world/effect/chain.ts').EffectKind[],
  ): boolean
  /** The guides module stopped: the session's guide pass — its programs, buffers and depths of
   *  the foreground — given back at once, made again by the first image that shows a guide once it
   *  starts. Whether there was one. */
  releaseGuides(): boolean
  /** The module behind the pass slot row of `family` stopped: all the row's code holds of the
   *  session — every view's — given back (`PassSlotCode.release`), retired with the image that may
   *  name it, and every view drawn again once — held or not where the word turned (`mark`, by
   *  default: none held where its code never arrived), a still image's predicates reading the row's
   *  word; only where it held some for a session told as it opens while the module is off (`mark`
   *  false), which read the word as it was prepared. Whether it held any. */
  releasePassSlot(family: PassSlotFamily, mark?: boolean): boolean
  /** A module behind a pass slot row started: every view drawn again once, so a view at rest shows
   *  the row's image again — the gate's word moves nothing the frame's hold reads. */
  passSlotStarted(): void
  /** The deformation module turned, or the session opened under its word: the session follows it
   *  (`followDeformationGate`) — off, its models held at rest and all the stage's code holds given
   *  back; on, its models deformed again, at once or once the code arrived. Whether its image may
   *  change: the module's life asks one then. */
  followDeformation(): boolean
  /** The light profiles module turned, or the session opened under its word: the session follows
   *  it (`followLightProfiles`) — off, every lamp's slice let go, the atlas retired and destroyed,
   *  the profiles read from the cache let go; on, its views drawn again, the next image asking the
   *  files and making the atlas anew. Whether its image may change: the module's life asks one
   *  then. */
  followLightProfiles(): boolean
  /** The light functions module turned, or the session opened under its word: the session follows
   *  it (`followLightFunctions`) — off, every lamp's entry set to none and the atlas retired and
   *  destroyed; on, its views drawn again, the next image drawing the atlas anew. Whether its image
   *  may change: the module's life asks one then. */
  followLightFunctions(): boolean
  /** The rect light pictures module turned, or the session opened under its word: the session
   *  follows it (`followRectLightPictures`) — off, every pictured rectangle's lanes set to none and
   *  the atlas retired and destroyed; on, its views drawn again, the next image making the atlas
   *  anew. Whether its image may change: the module's life asks one then. */
  followRectLightPictures(): boolean
  /** The virtual textures module turned, or the session opened under its word: the session follows
   *  it (`followVirtualTextures`) — off, its seat lets go of what it asked and heard, its programs
   *  swapped for those that write no feedback, no tile served nor pool grown, every texture drawn
   *  from what its pages hold; on, its views drawn again, the next image streaming as a session's
   *  first. Whether its image may change: the module's life asks one then. */
  followVirtualTextures(): boolean
  /** The baked light module turned, or the session opened under its word: the session follows it
   *  (`followBakedLight`) — off, the lightmap read let go and its resources retired and destroyed,
   *  every reader of it answering black; on, its views drawn again, the next image that reads the
   *  lightmap asking its file anew. Whether its image may change: the module's life asks one then. */
  followBakedLight(): boolean
  /** Extra lighting facts: shadow support and a reason when absent. */
  lighting: { shadows: boolean; reason?: string }
  /** Sets memory pools during the session; returns what the engine holds afterwards. */
  setMemoryBudgets(budgets: MemoryBudgets): Promise<MemoryBudgetsReport>
  signal: AbortSignal // Aborted by its dispose or its session's: `prepare` then fails as cancelled.
  prepare(): Promise<void>
  render(camera: ViewCamera): void
  /** The display's refresh, ms, as the main view's scale control measured it; null until it found one. */
  refreshMs(): number | null
  /** A view drawn beside the main one, from a camera of its own, into a canvas of its own or at a
   *  rectangle of the main one's (`../../frame/backend/state/persistentView.ts`). */
  addView(options: WebgpuViewOptions): Promise<EngineView>
  /** Presents the main view at `rect` of its canvas, canvas pixels, the canvas cleared around it —
   *  or over the whole canvas without one —, from its next image (`world.viewport`). */
  placeMain(rect: PresentRect | undefined): void
  readonly overBudget: boolean
  /** Canvas the engine presented its image into when the host handed it none (`gpuCanvas`): a
   *  host composing elsewhere copies it. `undefined` when the engine draws on the host canvas, and
   *  withdrawn — canvas blanked — by a lost or disposed device before the next call raises
   *  `WEBGPU_LOST`: no host composes a frame older than the device. */
  readonly presentedSurface: HTMLCanvasElement | undefined
  /** The camera the last image was drawn from — an orthographic view's origin and range as its
   *  planes put them (`../../camera/world.ts`) —, rewritten in place by the next image; `null`
   *  before the first. */
  drawnCamera(): EngineCamera | null
  metrics(): EngineMetrics & EngineDrawCounters
  /** Per-step profile of the sliding window: CPU and GPU durations kept separate; `enabled:
   *  false` when the host did not ask. */
  stageProfile(): StageProfile
  /** Forgets the profile window: warmup and the first frames no longer weigh on its quantiles. */
  resetStageProfile(): void
  /** CPU bounds of the images since that reset, read once then forgotten; `null` with no row. */
  cpuSteps(): CpuStepSummary | null
  /** A CPU step window of the caller's own, over the images filed from now on: reading it never
   *  moves `cpuSteps`'s window, nor another reader's. */
  openCpuSteps(): CpuStepWindow
  /** A bound the host recorded itself — outside the frame it would have lengthened —, slotted in
   *  the engine's own bound table. */
  cpuStep(step: HostCpuStep, ms: number): void
  /** The host's share of the frame ended: the bounds it just sampled belong to this frame. */
  cpuFrameEnd(): void
  /** The frame's CPU time, the number the stats corner shows (`FrameMetrics.cpuFrameMs`). */
  frameCpuMs(ms: number): void
  /** What the transparent occlusion test rejected, and the depth it rejected against: the proof
   *  that no removed cluster would have written a pixel. */
  transparentOcclusionAudit(): Promise<
    import('../../blend/transparent/occlusionAudit.ts').TransparentOcclusionAudit | null
  >
  /** The pages the last cut asked for and the session holds no bytes of. */
  pendingUrls(): string[]
  /** Page pins as a difference of request ranks: what entered and left since the last image. */
  retainedRanks(): import('../../geometry/streaming/types.ts').HostRetentionDelta
  /** The catalogue integer sheet for a request: what off-thread integration plans. */
  pageSpecs(url: string): Int32Array | undefined
  acceptPage(
    url: string,
    array: Uint32Array,
    plan?: import('../../geometry/integration/host.ts').ArrivalPlan,
  ): void
  dropPage(url: string): void
  /** Bytes of the cut's host tables now — the GPU cut publication's host mirrors, sized by the
   *  view and the pool: the CPU total holds them beside the pages the streamer caches
   *  (`../memory/memoryBudget.ts`). */
  hostTableBytes(): number
  syncResident(): void
  flush(options?: { image?: boolean }): Promise<void> // image: false skips the readback
  /** Wait for submitted work without image readback: the frame's feedback, consumed in order by
   *  the interactive loop, which draws every frame whatever it answers (`frameScheduler.ts`). */
  pendingFrame(): Promise<boolean>
  /** The interactive loop's frame began: true where the engine holds it, drawing nothing — to
   *  measure the display, or while a capture of its own draws aside (a sky light's captured scene,
   *  a reflection capture) —, a frame of the loop drawn once it gave the view back
   *  (`../../frame/loop/interactiveFrame.ts`, `holdsWebgpuFrame`). */
  holdsFrame(): boolean
  /** A frame lived without its image (`MeasuredWorldOptions.drawing`): an image still waiting for
   *  its slot goes on the canvas now, the frame held behind it sent, as no tick of the pace puts it
   *  there meanwhile (`../../frame/loop/slot.ts`, `letWaitingGo`); then the programs the next image
   *  binds are asked, as a frame's entry asks them — those of what joined the scene since, and
   *  those no frame waits for —, compiled off the thread, nothing awaiting them, so the image drawn
   *  once the session draws again finds them made or on their way; nothing drawn
   *  (`../../frame/loop/framePipelines.ts`, `askFramePipelines`). */
  foreseeImage(): void
  /** While a capture is under way — a sky light's captured scene, a reflection capture, a page's
   *  own —, what settles once it is over, an engine capture's once its owner applied what it drew,
   *  the frame asked meanwhile then drawn (the cause `captureDue`); none while none is under way
   *  (`../../frame/io/captureSlot.ts`, `captureDrawing`). A frame waits it out (`frameWaits`), as
   *  the families it draws with, and holds its views beside the main one with its main image. */
  captureDrawing(): Promise<void> | undefined
  /** The interactive loop's display frame began: true where the engine leaves it out under its
   *  frame cap (`../../frame/cadence.ts`) — nothing drawn, no frame counted; an explicit render never
   *  is. */
  skipsFrame(): boolean
  /** Whether the frame the interactive loop draws at the display frame `skipsFrame` let through goes
   *  in a task of its own, after that frame's callback: the tick put a paced image on the canvas,
   *  which the browser shows only once the callback is over (`../../frame/loop/interactiveFrame.ts`
   *  `drawsApartWebgpuFrame`). */
  drawsApart(): boolean
  /** Whether the session still runs its initial load: its first image not shown yet
   *  (`../../frame/loop/firstImage.ts`). Meanwhile a partition holds no cell back from loading. */
  initialLoad(): boolean
  /** A partition's load blocks on slow streaming (`blocked`), or blocks no more
   *  (`../../geometry/partition/slowStreaming.ts`): meanwhile no image is presented
   *  (`../../frame/loop/firstImage.ts`). Told only as it moves. */
  streamingBlocks(blocked: boolean): void
  /** The nearest drawn triangle a world ray meets — or line it passes within `lineReach` of —, of
   *  the objects `filter` lets it meet, within `reach` (`../../lighting/rays/rayQueue.ts`): traced on
   *  the GPU at the next tick with every ray cast meanwhile, answered a frame or so later, never
   *  waited for. A session that cannot trace — opening, lost, disposed — answers `null`. */
  castRay(ray: Ray, filter?: RayFilter, bounds?: RayReach): Promise<EngineHit | null>
  /** Current GPU image, bottom-left origin, read back without stalling a frame: the one the last
   *  flush read when it is still current, else the image last submitted, a frame dropped since
   *  included. Never an image no frame composed: targets made again at the canvas's size read the
   *  image the canvas still shows until one is submitted; at another size, or before any image, one
   *  is drawn first, `CAPTURE_NOT_READY` if it composes none, as while targets are asked the held
   *  way. */
  capture(): Promise<Uint8Array>
  /** Stands the main view for a reference capture until its release (`../../frame/reference/referenceStand.ts`): render scale
   *  1, no temporal antialiasing, the hold asking no term owed to a clock, its draws forced, the exposure settled then
   *  kept, each sample's offset a jitter lent to the render matrices. */
  standReference(): import('../../frame/reference/referenceStand.ts').ReferenceStand
  /** The composed image of `camera` at a size of its own, drawn aside: nothing is presented. */
  captureColorView(camera: ViewCamera, size: ViewSize): Promise<Uint8Array>
  /** The lit linear HDR image of each camera of the job, drawn aside with its overrides and taken
   *  away by its copy: nothing is presented (`../../frame/io/hdrCapture.ts`). */
  captureHdrViews(job: HdrViewsJob): Promise<void>
  captureSurfaceView(
    camera: ViewCamera,
    options: { width: number; height: number; signal?: AbortSignal },
  ): Promise<import('../../materials/surface/surfaceBuffer.ts').SurfaceCapture>
  dispose(): void | Promise<void> // A release that finishes later resolves when it has.
}
/** What an engine is built on. Beside the fields below, how the view streams a partitioned scene's
 *  cells and the warm-up an HLOD switch waits on, each setting by its field
 *  (`../../../../sdk-core/src/contracts/worldStreamingOptions.ts`), resolved at the opening,
 *  written by `setWorldStreaming`, read through their resolvers at each frame by the partition
 *  (`../../frame/schedule/sessionFrame.ts`) and the HLOD warm-up (`../../frame/prepare/hlodWarm.ts`);
 *  the cut's settings likewise (`../../../../sdk-core/src/contracts/cutOptions.ts`), written by
 *  `setCut`, read at each frame by the cut (`../../frame/render/gpuCut.ts`); the animation's
 *  likewise (`../../../../sdk-core/src/contracts/animationOptions.ts`), written by `setAnimation`,
 *  read at each frame by the animation banks' tracks (`../../modules/deformation/bankTracks.ts`);
 *  the shading's likewise (`../../../../sdk-core/src/contracts/shadingOptions.ts`), written by
 *  `setShading`, read at each frame by the material pass (`../../materials/classes/materialPasses.ts`);
 *  the exposure's, the automatic one's and the local one's
 *  (`../../../../sdk-core/src/contracts/exposureOptions.ts`), written by `setExposure`, and
 *  its compensation curve (`exposureCurve`), written by `setExposureCurve`, and the local exposure's
 *  contrast curves (`localExposureHighlightContrastCurve`, `localExposureShadowContrastCurve`), written by
 *  `setLocalExposureHighlightContrastCurve` and `setLocalExposureShadowContrastCurve`, read at
 *  each frame by the meter (`../../post/exposure/frame.ts`) and the local exposure
 *  (`../../post/finish/frame.ts`); the temporal pass's
 *  (`../../../../sdk-core/src/contracts/temporalOptions.ts`), written by `setTemporal`, read at
 *  each image by the pass (`../../post/taa/frame.ts`); the sun's shadows'
 *  (`../../../../sdk-core/src/contracts/shadowOptions.ts`), written by `setShadows`, read at each
 *  frame's shadow planning (`../../lighting/shadows/vsm/frame/vsmFarShadow.ts`); the motion blur's
 *  drawing (`../../../../sdk-core/src/contracts/motionBlurOptions.ts`), written by
 *  `setMotionBlur`, read at each image by the blur (`../../frame/render/encodeEffects.ts`);
 *  the depth of field's drawing (`../../../../sdk-core/src/contracts/depthOfFieldRules.ts`), written by
 *  `setDepthOfField`, read at each image by the depth of field (`../../frame/render/encodeEffects.ts`);
 *  the bloom's drawing (`../../../../sdk-core/src/contracts/bloomRules.ts`), written by `setBloom`,
 *  read at each image by the bloom (`../../frame/render/encodeEffects.ts`);
 *  the Gaussian blur's (`../../../../sdk-core/src/contracts/gaussianBlurRules.ts`), written by
 *  `setGaussianBlur`, read at each image by the bloom and by the local exposure
 *  (`../../post/finish/frame.ts`);
 *  the film effects' (`../../../../sdk-core/src/contracts/filmOptions.ts`), written by `setFilm`,
 *  read at each image by the finishing (`../../post/finish/frame.ts`);
 *  the colour grading's (`../../../../sdk-core/src/contracts/colorGradingOptions.ts`), written by
 *  `setColorGrading`, read at each image by the tone table's baking (`../../post/finish/toneFrame.ts`);
 *  the volumetric fog's (`../../../../sdk-core/src/contracts/volumetricFogOptions.ts`), written by
 *  `setVolumetricFog`, read at each image by the fog volume (`../../frame/render/encodeFogVolume.ts`);
 *  the translucency lighting volume's (`../../../../sdk-core/src/contracts/translucencyVolumeOptions.ts`), written by
 *  `setTranslucencyVolume`, read at each image by the volume's injection (`../../modules/translucencyVolume/frame.ts`);
 *  the screen-space subsurface scattering's (`../../../../sdk-core/src/contracts/subsurfaceScatteringOptions.ts`), written by
 *  `setSubsurfaceScattering`, read at each image by its passes (`../../modules/subsurface/frame.ts`);
 *  the screen probes' (`../../../../sdk-core/src/bounce/screenProbeOptions.ts`), written by
 *  `setIndirectLight`, read at each image by the probes (`../../lighting/bounce/screen/frame.ts`);
 *  the reflections' trace's (`../../../../sdk-core/src/contracts/reflectionOptions.ts`), written by
 *  `setReflections`, read at each image by the trace (`../../lighting/reflections/frame.ts`);
 *  the screen-space ambient occlusion's (`../../../../sdk-core/src/contracts/ambientOcclusionOptions.ts`), written by
 *  `setAmbientOcclusion`, read at each image by its passes (`../../modules/ambientOcclusion/frame.ts`);
 *  the ambient cubemap's (`../../../../sdk-core/src/contracts/ambientCubemapOptions.ts`), written by
 *  `setAmbientCubemap`, its cube given at the opening (`ambientCubemap`) and changed by `setAmbientCubemapCube`, read at each image by the indirect light
 *  (`../../lighting/deferred/ambientCubemapFrame.ts`);
 *  the sky's quality (`../../../../sdk-core/src/modules/sky/quality.ts`), written by `setSkyQuality`,
 *  read at each image by the atmosphere (`../../frame/render/encodeAtmosphere.ts`);
 *  the depth pyramid's (`../../../../sdk-core/src/contracts/hizOptions.ts`), written by `setHiz`,
 *  read at each image by the reflections' depth pyramid (`../../lighting/reflections/frame.ts`) and
 *  the transparent clusters' test (`../../blend/transparent/occlusionHost.ts`);
 *  the light functions' (`../../../../sdk-core/src/contracts/lightFunctionOptions.ts`), written by
 *  `setLightFunction`, read at each image by the atlas (`../../modules/lightFunctions/frame.ts`);
 *  the light profiles' atlas's (`../../../../sdk-core/src/contracts/lightProfileOptions.ts`), written by
 *  `setLightProfile`, read at each image by the atlas (`../../modules/lightProfiles/frame.ts`);
 *  the software raster, on by default, the projected edge in pixels from which a cluster is
 *  the hardware rasterizer's, and the ordering of its cutout clusters by depth bucket
 *  (`../../../../sdk-core/src/contracts/rasterOptions.ts`), written by
 *  `setSoftwareRaster`, `setHardwareRasterEdgePixels`, `setDepthBucketing`, `setDepthBucketsMinZ`
 *  and `setDepthBucketsMaxZ` and read each image by the cluster split
 *  (`../../visibility/passes/uniforms.ts`); the geometry streaming's settings
 *  (`../../../../sdk-core/src/contracts/streamingOptions.ts`), written by `setStreaming` and read
 *  by each update of the streaming (`../../geometry/residency/queue.ts`). */
/** The vignette and sharpening a camera's post-process sets (`CameraPostProcessSettings`), each
 *  where it sets one, and the weight they are blended by over the world's. */
export interface CameraDisplay {
  vignette?: number
  sharpness?: number
  weight: number
}

export interface EngineContext extends SettingOptions {
  source: Object3D
  metadata: ClusterManifest
  indices: Map<string, Uint32Array>
  /** What the session draws, source by source: its geometry, surface and primitive ranks, and the
   *  instance rows that place it in place of a node's pose (`geometry/selection/drawSource.ts`) —
   *  those it opened with, then each joined in place (`Engine.addPlacements`), less each let go
   *  (`Engine.releasePlacements`): the list the scene's materials are read from
   *  (`../../api/materialApi.ts`). */
  draws: DrawSource[]
  /** The caches the drawn textures come from — the session's own, each model a world adds —: the
   *  chain of each texture and the reader of its levels (`../../materials/texture/textureCaches.ts`). */
  textureCaches: TextureCaches
  signal?: AbortSignal
  /** The most 128 KiB streaming pages the geometry pool's streaming slots hold, the root region's
   *  grains apart (`../memory/pools.ts`, `page-cap`): benches and tests bound the pool by it. */
  maxResidentPages?: number
  pixelError?: number
  /** Presentation clear color supplied by the host, encoded as 0xRRGGBB. */
  clearColor?: number
  /** Bounded diagnostics emitted by the engine and owned by the host report. */
  onDiagnostic?: (diagnostic: EngineDiagnostic) => void
  /** Named at each step preparation awaits: what an opening that never ends is waiting in. */
  preparationStep?: (step: string) => void
  /** Summary suppresses per-frame trace records; trace is the default with an observer. */
  diagnosticDetail?: DiagnosticDetail
  viewport?: [number, number]
  /** Whether the session's own loop draws each display frame: a frame is sure to come once the
   *  canvas's size rests (`../../frame/prepare/displayMoving.ts`). A page that leads may draw none. */
  ownLoop?: boolean
  /** Image pixels per CSS pixel, read each frame: the host's `pixelRatio`, which a resize may
   *  change. A line's `linewidth` counts CSS pixels, so a line keeps its look when the pixel ratio changes. */
  pixelRatio?: () => number
  /** The world's time, in seconds, in its slot `[0]`, read in place at each image
   *  (`MeasuredWorldOptions.worldClock`): what the automatic exposure adapts on, the difference
   *  between two images, and what the `time` of a material graph reads
   *  (`materials/graph/clocks.ts`). Absent, the image clock. */
  worldClock?: Float64Array
  /** The real seconds the world's frames lived, in its slot `[0]` (`MeasuredWorldOptions.realClock`):
   *  the image's own clock where it is the world's (`worldImageClock`), running on while the world
   *  is paused. */
  realClock?: Float64Array
  /** The world's record of why each image was drawn or held (`MeasuredWorldOptions.why`), written
   *  by the hold only while a reader is open (`../../diagnostic/why/image.ts`). */
  why?: WhyRecord
  /** The world's record of the frame's time (`MeasuredWorldOptions.time`), written only while a
   *  reader is open or the CPU bounds are profiled (`../../diagnostic/time/record.ts`); a session
   *  opened without one makes its own. */
  time?: TimeRecord
  gpuDevice?: GPUDevice
  gpuCanvas?: HTMLCanvasElement // a host canvas dedicated to the engine
  /** Texture-tile bytes and tile-copy CPU milliseconds admitted per frame; the rest waits. */
  maxTextureTransferBytesPerFrame?: number
  maxTextureUploadMsPerFrame?: number
  /** Geometry-page pool bytes of the streamed pages — slots of a 128 KiB streaming page each —,
   *  fixed regardless of the scene; 512 MiB by default. The root pages are held beside them, in
   *  the pool's root region, never in them; what does not fit draws coarser, image targets follow
   *  resolution. The per-page tables start at it and grow in place for a larger one
   *  (`setMemoryBudgets`). */
  geometryPoolBytes?: number
  admitGpuMemory?: AdmitGpuMemory // active allocations through the world's one global budget
  /** Virtual-texture pool bytes, shared by the colour and data atlases; 512 MiB by default. A view
   *  beyond it waits; `textureCompression`: the block family, `'auto'` what the device samples. */
  texturePoolBytes?: number
  textureCompression?: import('../../materials/texture/blockFormats.ts').TextureCompression
  /** Temporal antialiasing's level (`TEMPORAL_AA_LEVELS`), the default one by default, `true` the
   *  same: `false` or `'off'` renders the image sampled at the pixel centre, no jitter, no
   *  history. `renderScale`: the display resolution's default fraction when absent, held while it
   *  shows 30 images a second (`scaleGuard.ts`); `'auto'` from the controller's floor to that
   *  default; 1 draws at the display's own size (`renderScaleOption.ts`). */
  temporalAntialiasing?: boolean | TemporalAntialiasingLevel
  renderScale?: import('../../frame/scale/renderScaleOption.ts').RenderScale
  /** The interactive loop's frame cap, frames a second (`../../frame/cadence.ts`); none when
   *  absent. */
  maxFrameRate?: number
  /** The world's effect chain, drawn after temporal antialiasing; absent or empty, nothing is. */
  effects?: import('../../../../sdk-core/src/world/effect/chain.ts').EffectChain
  /** The effects module's word on the chain (`EffectsGate`): the kinds it lets draw, read live;
   *  absent, every kind draws. */
  effectsGate?: EffectsGate
  /** The path tracing module's word on the views (`SlotGate`): whether they are drawn by the
   *  path tracer, read live; absent, the context's own `pathTracing` setting decides. */
  pathTracingGate?: SlotGate
  /** The volumes module's word on the heterogeneous volumes (`SlotGate`): whether they draw,
   *  read live; absent, they do. */
  volumesGate?: SlotGate
  /** The decals module's word on the scene's decals (`SlotGate`): whether they draw, read live;
   *  absent, they do. */
  decalsGate?: SlotGate
  /** The subsurface module's word on the images (`SlotGate`): whether they scatter the light
   *  under the subsurface-profile surfaces, read live; absent, they do. */
  subsurfaceGate?: SlotGate
  /** The deformation module's word on the session (`SlotGate`): whether its models are drawn
   *  deformed, read as it is prepared and as a source joins it, and followed when told
   *  (`followDeformation`); absent, they are. */
  deformationGate?: SlotGate
  /** The sampled lights module's word on the images (`SlotGate`): whether they are lit by
   *  the sampled lighting, read live; absent, the session's own `sampledLights` setting says. */
  sampledLightsGate?: SlotGate
  /** The water module's word on the images (`SlotGate`): whether they shade their single-layer
   *  water, read live: off, none whatever the settings say; on or absent, the session's own
   *  `singleLayerWater` setting says. */
  waterGate?: SlotGate
  /** The ambient occlusion module's word on the images (`SlotGate`): whether they may draw the
   *  screen-space occlusion, read live: off, none whatever the settings say, its ray-traced method's
   *  included; on or absent, the session's own `ambientOcclusion…` settings say. */
  ambientOcclusionGate?: SlotGate
  /** The hair module's word on the images (`SlotGate`): whether they may draw the hair strands,
   *  read live: off, none whatever the settings say; on or absent, the session's own
   *  `hairStrands` setting says. */
  hairGate?: SlotGate
  /** The fog module's word on the images (`SlotGate`): whether they may draw the volumetric fog's
   *  volume and the local fog volumes, read live: off, none whatever the settings and the scene's
   *  fog say, the height fog's analytic law drawn all the same; on or absent, they say. */
  fogGate?: SlotGate
  /** The translucency volume module's word on the images (`SlotGate`): whether they may make the
   *  translucency lighting volume, read live: off, none whatever the settings say, the surfaces lit
   *  from it reading black; on or absent, the session's own `translucencyVolume` setting says. */
  translucencyVolumeGate?: SlotGate
  /** The reflection captures module's word on the images (`SlotGate`): whether they may make the
   *  scene's reflection captures, read live: off, none whatever the settings say, the lighting
   *  reading none; on or absent, the session's own `reflectionCaptures` setting says. */
  reflectionCapturesGate?: SlotGate
  /** The planar reflections module's word on the images (`SlotGate`): whether they may draw the
   *  scene's planar reflections, read live: off, no mirrored view drawn nor laid, the image a scene
   *  holding none draws; on or absent, they are drawn. */
  planarReflectionsGate?: SlotGate
  /** The light profiles module's word on the images (`SlotGate`): whether their lamps wear the
   *  profiles they name, read live: off, every lamp shines as one with none, no profile file asked
   *  nor atlas made; on or absent, they wear them. */
  lightProfilesGate?: SlotGate
  /** The light functions module's word on the images (`SlotGate`): whether their lamps wear the
   *  light functions they name, read live: off, every lamp shines as one that wears none, no atlas
   *  drawn; on or absent, the view's own word and the settings say. */
  lightFunctionsGate?: SlotGate
  /** The rect light pictures module's word on the images (`SlotGate`): whether their rectangle
   *  lights wear the pictures they name, read live: off, every rectangle shines as one that names
   *  none, no atlas made nor drawn; on or absent, they wear the pictures the host registered. */
  rectLightPicturesGate?: SlotGate
  /** The automatic exposure module's word on the images (`SlotGate`): whether their exposure may be
   *  measured, read live: off, an automatic exposure is held as the manual method holds it, nothing
   *  measured; on or absent, the scene's exposure and the session's own `exposureMethod` say. */
  autoExposureGate?: SlotGate
  /** The displacement module's word on the images (`SlotGate`): whether their displaced surfaces
   *  are tessellated, read live: off, they are drawn flat, nothing of the tessellation held nor
   *  fetched; on or absent, the session's own `tessellation` setting and its scene say. */
  displacementGate?: SlotGate
  /** The virtual textures module's word on the images (`SlotGate`): whether they stream the tiles
   *  their textures are read at, read live: off, no feedback, tile, warm-up ask nor pool growth,
   *  every texture drawn from what its pages hold; on or absent, they stream. */
  virtualTexturesGate?: SlotGate
  /** The baked light module's word on the images (`SlotGate`): whether they read the light baked
   *  into the cache, read live: off, the lightmap neither read nor made, every reader of it
   *  answering black; on or absent, the session's own `volumetricLightmap` setting says. */
  bakedLightGate?: SlotGate
  /** The instruments module's word on the images (`SlotGate`): whether they may draw the debug
   *  views over the composed image, read live: off, none whatever the diagnostic mode and the debug
   *  settings say, their code never fetched; on or absent, they decide. */
  instrumentsGate?: SlotGate
  /** The sorted translucency module's word on the images (`SlotGate`): whether they may sort the
   *  layers a pixel collects, read live: off, the layers blended in drawing order whatever the
   *  settings say, the blend programs built without the stage that collects; on or absent, the
   *  session's own `oitSortedPixels` setting says. */
  sortedTranslucencyGate?: SlotGate
  /** The world's guides, drawn over the image, and its particle pools, stepped once per image. */
  guides?: GuideSet
  particles?: readonly import('../../../../sdk-core/src/modules/particles/engine.ts').ParticlePool[]
  sceneLights?: SceneLightStore // the host's contract lights, shared by the session's engines
  /** The meshes' distance fields the cache carries (`distanceFields.bin`), none for a cache without. */
  distanceFields?: readonly MeshDistanceField[]
  /** The cards the meshes keep (`meshCards.bin`), none for a cache whose meshes kept none. */
  meshCards?: readonly MeshCards[]
  /** The reader of the strands of the cache's curves (`hairStrands.bin`), none for a cache whose scene
   *  carries none; called only while the strands are on (`hairStrands`). */
  hairStrandsFile?: HairStrandsReader
  /** The reader of the cache's sparse volumes (`sparseVolumes.bin`), none for a cache whose scene cites
   *  none; called only while a heterogeneous volume its module draws is declared, its read let go
   *  when the module stops (`forget`). */
  sparseVolumesFile?: SparseVolumesReader
  /** The reader of the cache's light profiles (`light-profile-*.bin`), called for each profile a light names that is not yet held
   *  (`../../modules/lightProfiles/frame.ts`); none where the session has no cache to read them from. */
  lightProfileFile?: LightProfileReader
  /** The pictures the host registered for the rectangle lights (`world.setRectLightTexture`), read by the atlas
   *  (`../../modules/rectLightPictures/frame.ts`); made at the first registration. */
  rectLightImages?: RectLightImages
  /** The display's numbers a camera's post-process sets over the world's, with its weight: held
   *  by the context of the view drawn from that camera alone (`../../frame/render/cameraPost.ts`). */
  cameraDisplay?: CameraDisplay
  /** Whether the camera the session's first view is framed through draws an orthographic box
   *  (`ViewCamera.orthographic`): the form of the programs a view's projection keys, asked at
   *  prepare before a frame names its camera (`askFusedVelocity`). */
  orthographicView?: boolean
  /** The reader of the primitives' acceleration structures (`rayTracing.bin`), none for a cache whose primitives built none, called
   *  by the first image whose rays want them (`../../lighting/rays/sceneTrace/runtimeRays.ts`, `askRayTracing`). */
  rayTracingFile?: RayTracingReader
  /** That read, once asked: settled when `rayTracing` holds the file or the read was told as failed. */
  rayTracingRead?: Promise<void>
  /** The acceleration structures, once read: until then the rays are the distance field's. */
  rayTracing?: RayTracing
  /** The scene's volumetric lightmap (`volumetric-lightmap.bin`), none for a cache whose job baked none, nor while the
   *  baked light module is off (`../../modules/bakedLight/frame.ts`, which lets it go at the module's stop). */
  volumetricLightmapData?: VolumetricLightmapData
  /** The reader of that lightmap (`volumetricLightmapReader`), none for a cache whose job baked none: read as the session
   *  opens while the baked light module runs, by the first image that reads it once the module starts again, its read let
   *  go when the module stops (`forget`). */
  volumetricLightmapFile?: VolumetricLightmapReader
  /** That read, once an image asked it after the module's start: settled when `volumetricLightmapData` holds the lightmap
   *  or the read was told as failed; let go at the module's stop. */
  volumetricLightmapRead?: Promise<void>
  /** Reads the bricks of one of its streaming cells (`readVolumetricLightmap`); none for a lightmap with all its bricks in its layers. */
  readVolumetricLightmapCell?: ReadLightmap['readCell']
  sceneVolumes?: SceneFogVolumeStore // the objects voxelised into the fog's volume, shared likewise
  sceneDecals?: SceneDecalStore // the decals projected onto the opaque surfaces, shared likewise
  sceneLocalFog?: SceneLocalFogStore // the local fog volumes, shared likewise
  sceneReflectionCapture?: SceneReflectionCaptureStore // the reflection captures, shared likewise
  scenePlanarReflection?: ScenePlanarReflectionStore // the planar reflections, shared likewise
  sceneHeterogeneousVolumes?: SceneHeterogeneousVolumeStore // the heterogeneous volumes, shared likewise
  importedLightIds?: string[] // imported light ids in cache order, set by `importedLights()`
  /** Bounced light, on by default (`false` turns it off). */
  bounce?: boolean
  /** The noise's image index and the temporal antialiasing's sample held where they are (`noiseFrame`, `beginTaaFrame`); off by default, set by tests. */
  freezeTemporalSequences?: boolean
  /** Whether the image's own clock is the world's real one (`realClock`, `imageTimeMs`), decided once when the session opens: for a world on a
   *  fixed time step (`MeasuredWorldOptions.fixedTimeStep`, set by tests), which lives the step each frame whatever the wall clock, and in
   *  reference mode (`MeasuredWorldOptions.reference`), where it stands while a capture draws; else the wall clock. */
  worldImageClock?: boolean
  stageProfile?: boolean // Off by default; the bench and harness time the frame steps.
  feedbackTargetAB?: boolean
  /** A still view's temporal pass drawn every frame once its history is whole, never held on the
   *  converged image (`taaConverging`): off by default; the bench's cost series set it. */
  drawConverged?: boolean
  /** DIAGNOSTIC variant kept by the host, checked (`../../diagnostic/experiments/gpuVariant.ts`); absent in production. */
  diagnosticGpuVariant?: import('../../diagnostic/experiments/gpuVariant.ts').DiagnosticGpuVariant
  readPage?: (url: string) => Promise<Uint32Array> // Validated reader of a page not yet in memory.
  /** Catalogues the pages of a primitive added to the manifest after the open, before they are
   *  read (`PageQueue.admit`). */
  admitPages?: (pages: readonly StreamPage[]) => void
  /** The pages of a primitive no source draws any more leave the catalogue, their cached bytes
   *  with them (`PageQueue.forget`). */
  forgetPages?: (urls: readonly string[]) => void
  /** What the session running cannot take of the content it was handed, found after the hand-over
   *  (`MeasuredWorldOptions.onContentRefused`): the engine keeps the cut it runs. */
  onContentRefused?: (what: string, reason: string) => void
  /** The nodes a page names as the roots name them (`MeasuredWorldOptions.placedTargets`): what a
   *  ray's filter, an outline's objects, a view's lists and owner are read as
   *  (`../../frame/render/targetRoots.ts`). */
  placedTargets?: PlacedTargets
  /** Reader of the cache's geometry pages; absent from a cache that carries none, whose slots are
   *  written from the index pages the arrivals left in memory (`../../frame/backend/readPage.ts`). */
  readGeometryPage?: (url: string, signal?: AbortSignal, priority?: number) => Promise<Uint8Array>
  /** Whether the read of a geometry page is refused for good: the page was given up, or another
   *  page of its object was (`../../geometry/streaming/pageStreamer.ts`, `failed`); absent: never. */
  geometryPageFailed?: (url: string) => boolean
  /** The world roots this scene's manifest opened, whose DAG the cut packs; their pages are read
   *  as any geometry page (`../../geometry/hlod/worldRuns.ts`); absent without them. */
  worldRoots?: import('../../geometry/hlod/worldRoots.ts').WorldRootsHold
  /** The session's one integration budget per frame (`integration/frameBudget.ts`); absent, nothing bounds it. */
  frameBudget?: import('../../geometry/integration/frameBudget.ts').FrameClock
}
