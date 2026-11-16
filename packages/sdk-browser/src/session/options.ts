import type { ReferenceOptions } from '../frame/reference/referenceMode.ts'
import type { WhyRecord } from '../diagnostic/why/record.ts'
import type { PlacedTargets } from '../api/query/types.ts'
import type { TimeRecord } from '../diagnostic/time/record.ts'
import type { SettingOptions } from './settingOptions.ts'
import type { AdmitGpuMemory } from './memory/activeMemory.ts'
import type {
  AssetScope,
  CameraPose,
  PreparationProgress,
} from '../../../sdk-core/src/contracts/base.ts'
import type { EngineDiagnostic, DiagnosticDetail } from '../diagnostic/events/types.ts'
import type { EngineFactory } from './engine/factory.ts'
import type { DiagnosticGpuVariant } from '../diagnostic/experiments/gpuVariant.ts'
import type { EffectsGate } from '../modules/effects/world/engine.ts'
import type { SlotGate } from './world/worldModules.ts'
import type { GuideSet } from '../modules/guides/engine.ts'

/** A named view of a scene a page can jump to. */
export type PointOfInterest = {
  /** The view's short name, unique in its scene. */
  id: string
  /** The words a page shows for the view. */
  label: string
  /** Where the camera stands and what it looks at. */
  pose: CameraPose
}
/** A session's options. Beside those below, each setting of the engine by its field, its default
 *  left out (`SettingOptions`, `./settingOptions.ts`): the fields, ranges and defaults of each group
 *  are stated by its contract file (`../../../sdk-core/src/contracts/`), and a group is set during
 *  the session by its `explorer.set…` setter. Each is refused at the opening when out of its range. */
export interface MeasuredWorldOptions extends SettingOptions {
  /** Own controls, CSS/DPR sizing and demand-driven rendering. Off by default. */
  interactive?: boolean
  /** Called before every frame the interactive session draws: the host writes its scene then. */
  beforeFrame?: () => void
  /** Asked once a partitioned scene's view outgrew the rows the open session can grow in place —
   *  its engine cannot grow them —: the cells past those rows wait, and the owner says it by name.
   *  Given, the rows are sized for the first view, not for every node. */
  onPartitionOutgrown?: () => void
  /** Asked when the session running cannot take content it was handed after its opening, in a
   *  step that ends after the hand-over (a cut the device refuses): `what` the content, `reason`
   *  the limit. The session goes on with the cut it runs; the owner says it by name. */
  onContentRefused?: (what: string, reason: string) => void
  /** @internal The nodes a page names as the engine's roots name them, a loaded model one
   *  placement at a time (`PlacedTargets`): set by the world. */
  placedTargets?: PlacedTargets
  /** Draws the views beside the main one, after each frame's main image (`world.addView`). */
  drawViews?: (refreshMs: number | null) => void
  /** @internal The world's streaming sources and what hears its cells (`world.partition()`), the
   *  same object across the sessions it opens: read at each frame. */
  partition?: import('../geometry/partition/sourceFeed.ts').PartitionFeed
  /** Called after every frame the session draws, with that frame's metrics. */
  onFrame?: (metrics: import('../../../sdk-core/src/contracts/metrics.ts').FrameMetrics) => void
  /** The world's time, in seconds, in its slot `[0]`, read at each image (`world.clock.time`): the
   *  seconds the world's clips and controllers integrated, a pause of the loop counted as one
   *  running interval, none while the world's clock is paused, each scaled by its dilation; what the
   *  automatic exposure adapts on and the `time` of a material graph reads — what the world did not
   *  live, a frame the loop slept through, they do not either. Set by the world that draws the
   *  session, whose frames write it at each step (`createWorldFrames().clock`): read in place, never
   *  a number a call returns, which is boxed wherever the optimiser does not inline the call.
   *  Absent, the engine runs on its own image clock (a bench or a test with no world). */
  worldClock?: Float64Array
  /** The real seconds the world's frames lived, in its slot `[0]`, read at each image: `worldClock`
   *  before its pause and dilation (`world.clock`), what the image's own clock reads on a fixed time
   *  step or in reference mode (`EngineContext.worldImageClock`), running on while the world is
   *  paused. Set by the world that draws the session, written as `worldClock` is
   *  (`createWorldFrames().real`); absent, the wall clock. */
  realClock?: Float64Array
  /** The world's record of why each image was drawn or held (`world.diagnostic.why`), the same one
   *  across the sessions the world opens; absent, nothing is recorded. */
  why?: WhyRecord
  /** The world's record of the frame's time (`world.diagnostic.time`), the same one across the
   *  sessions the world opens; absent, nothing is recorded, and the GPU timer samples only for
   *  the stage profile, a listened channel, a trace, debug mode or an automatic render scale. */
  time?: TimeRecord
  replicaCount?: 1 | 4 | 9 | 12
  detail?: 'source' | 'maximum'
  onEvent?: (event: import('../../../sdk-core/src/runtime/events.ts').RuntimeEvent) => void
  manifestUrl: string
  scope?: AssetScope
  signal?: AbortSignal
  width?: number
  height?: number
  fov?: number
  pixelRatio?: number
  pageFetchWorkers?: number
  maxPageTransferBytes?: number
  onPreparation?: (event: PreparationProgress) => void
  /** Measurement seam (`../measurement/measurement.ts`), never a host's: the engine's own
   *  factory (`webgpuPagesEngine`) or a test's stand-in, handed in so a bench page builds it
   *  without loading the renderer family. Absent, the session loads that family. */
  engine?: EngineFactory
  maxResidentPages?: number
  /** The decoded-page cache the session reads through, and the CPU total it counts against: the
   *  world's, kept across its sessions, so a session reopened fetches nothing it holds. Set by the
   *  world itself (its CPU total is `world.budget.cpu`); a session without one reads through a
   *  cache of its own. */
  pageCache?: import('../geometry/streaming/pageCache.ts').PageCache
  pixelError?: number
  /** Bounded diagnostics emitted by a backend and owned by the host report. */
  onDiagnostic?: (diagnostic: EngineDiagnostic) => void
  /** Summary suppresses per-frame trace records; trace is the default with an observer. */
  diagnosticDetail?: DiagnosticDetail
  preload?: 'visible' | 'all'
  gpu?: GPU
  /** A WebGPU device the caller holds: the session draws on it instead of requesting its own,
   *  and leaves it alive when disposed — what a world reopening its session keeps. */
  gpuDevice?: GPUDevice
  pointsOfInterest?: PointOfInterest[]
  /** Texture-tile bytes the WebGPU engine admits per frame, besides the cap of 32 tiles a frame;
   *  16 MiB by default. */
  maxTextureTransferBytesPerFrame?: number
  /** CPU milliseconds the WebGPU engine may spend copying texture tiles per frame, besides the cap
   *  of 32 tiles a frame; 1.0 by default. The pass stops after the copy that crosses it; the
   *  tiles left wait for the next frame, shown meanwhile by their coarser resident level; the
   *  worst pass is published as `textureUploadPeakMs`. */
  maxTextureUploadMsPerFrame?: number
  /** Geometry-page pool bytes — streamed geometry memory, regardless of the scene, a fixed
   *  512 MB pool. 512 MiB by default.
   *  The root cover is held beside it, never in it; what a view asks beyond the pool draws
   *  coarser, never refused. Set during the session by `explorer.setMemoryBudgets`. */
  geometryPoolBytes?: number
  /** Internal transaction against the owning world's declared global GPU budget. */
  admitGpuMemory?: AdmitGpuMemory
  /** Virtual-texture pool bytes of the WebGPU engine — texture memory, regardless of the
   *  scene. 512 MiB by default, split equally between the colour atlas and the data atlas,
   *  in 64 MiB layers; under one layer per atlas the pool is raised to one, by name. What
   *  a view asks beyond that waits for a less-looked-at tile to free, and a missing tile
   *  shows its coarse level: the `textureTiles*` metrics publish it. Set during the session
   *  by `explorer.setMemoryBudgets`. */
  texturePoolBytes?: number
  /** Block compression of the WebGPU texture pools. `'auto'`, the default, takes the format
   *  the device samples among those the cache bakes — BC7 on desktop cards, ASTC 4×4 or ETC2
   *  on mobile ones —, one byte per texel in the pool instead of four, the same budget holding
   *  four times the tiles; `'bc7'`, `'astc'` or `'etc2'` insist on one, `'none'` keeps RGBA8, the
   *  lossless "before" of a comparison. Only a texture whose chain the cache baked and kept in
   *  that family reads blocks; a texture with no baked chain, a chain the gate refused or a
   *  cache cooked without the family stays RGBA8 in the lossless lane. */
  textureCompression?: import('../materials/texture/blockFormats.ts').TextureCompression
  /** Temporal antialiasing of the WebGPU engine, on by default: each
   *  frame is rendered with a fraction-of-a-pixel jitter and accumulated over the previous
   *  ones, reprojected. `false` renders the image sampled at the pixel centre, with no
   *  history — that is the "before" of a comparison, and what pixel-for-pixel benches ask; `'off'`
   *  the same. A level (`TEMPORAL_AA_LEVELS`) sets its quality, `true` the default one. */
  temporalAntialiasing?:
    boolean | import('../../../sdk-core/src/contracts/compilerAbi.ts').TemporalAntialiasingLevel
  /** The frame's render scale (`../frame/scale/renderScaleOption.ts`): the fraction of the display
   *  per axis it is drawn at, reconstructed to it by temporal antialiasing, fixed or `'auto'`, chosen by the frame budget. The display's default fraction by default, held while it shows 30 images a second, whole sixteenths of it under it below (`../frame/scale/scaleGuard.ts`). */
  renderScale?: import('../frame/scale/renderScaleOption.ts').RenderScale
  /** The loop's frame cap, frames a second (`../frame/cadence.ts`); none by default. */
  maxFrameRate?: number
  /** Whether the session's frames draw their image; on by default. Off, each frame its loop or
   *  its page leads is lived without one (`MeasuredWorld.live`): its host's prologue, the cells
   *  and the pages it streams, the programs its next image binds; no view drawn, no image's work
   *  submitted. Written in place by `setDrawing`, from the next frame. */
  drawing?: boolean
  /** Reference mode (`../frame/reference/referenceMode.ts`): every approximation it names off and
   *  `capture` the mean of `factor²` whole frames of the view, each shifted to a cell of a grid over
   *  the pixel; what a rendering technique is held to. `true` takes the defaults, an object asks
   *  another `factor` or hold limit. Off by default. */
  reference?: ReferenceOptions
  /** The world's effect chain, drawn after temporal antialiasing (`world.effects`). */
  effects?: import('../../../sdk-core/src/world/effect/chain.ts').EffectChain
  /** The effects module's word on the world's chain (`EffectsGate`), read live by the frame and by
   *  the families it waits for: absent, every kind draws and a chain with a pass asks the effects'
   *  code. */
  effectsGate?: EffectsGate
  /** The path tracing module's word on the world's views (`SlotGate`), read live: absent,
   *  the session's own `pathTracing` setting decides (a measurement's session). */
  pathTracingGate?: SlotGate
  /** The volumes module's word on the world's heterogeneous volumes (`SlotGate`), read live by
   *  the frame and by the code it asks: absent, they draw (a measurement's session). */
  volumesGate?: SlotGate
  /** The decals module's word on the scene's decals (`SlotGate`), read live by the frame and by
   *  the code it asks: absent, they draw (a measurement's session). */
  decalsGate?: SlotGate
  /** The subsurface module's word on the world's images (`SlotGate`), read live by the frame
   *  and by the code it asks: absent, they scatter (a measurement's session). */
  subsurfaceGate?: SlotGate
  /** The deformation module's word on the world's sessions (`SlotGate`), read as each is prepared
   *  and as a source joins it, and followed when the world tells it: absent, its models deform (a
   *  measurement's session). */
  deformationGate?: SlotGate
  /** The sampled lights module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: absent, the session's own `sampledLights` setting says (a
   *  measurement's session). */
  sampledLightsGate?: SlotGate
  /** The water module's word on the world's images (`SlotGate`), read live by the frame and by the
   *  code it asks: off, no water whatever the settings say; on or absent (a measurement's
   *  session), the session's own `singleLayerWater` setting says. */
  waterGate?: SlotGate
  /** The ambient occlusion module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no occlusion whatever the settings say; on or absent (a
   *  measurement's session), the session's own `ambientOcclusion…` settings say. */
  ambientOcclusionGate?: SlotGate
  /** The hair module's word on the world's images (`SlotGate`), read live by the frame and by the
   *  code it asks: off, no strand whatever the settings say; on or absent (a measurement's
   *  session), the session's own `hairStrands` setting says. */
  hairGate?: SlotGate
  /** The fog module's word on the world's images (`SlotGate`), read live by the frame and by the
   *  code it asks: off, no fog volume nor local fog volume whatever the settings say; on or absent
   *  (a measurement's session), the session's own settings and the scene's fog say. */
  fogGate?: SlotGate
  /** The translucency volume module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no translucency lighting volume whatever the settings say;
   *  on or absent (a measurement's session), the session's own `translucencyVolume` setting says. */
  translucencyVolumeGate?: SlotGate
  /** The reflection captures module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no reflection capture made whatever the settings say; on
   *  or absent (a measurement's session), the session's own `reflectionCaptures` setting says. */
  reflectionCapturesGate?: SlotGate
  /** The planar reflections module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no mirrored view drawn nor laid; on or absent (a
   *  measurement's session), the scene's planar reflections are drawn. */
  planarReflectionsGate?: SlotGate
  /** The light profiles module's word on the world's images (`SlotGate`), read live by the frame:
   *  off, every lamp shines as one with no profile; on or absent (a measurement's session), the
   *  lamps wear the profiles they name. */
  lightProfilesGate?: SlotGate
  /** The light functions module's word on the world's images (`SlotGate`), read live by the frame:
   *  off, every lamp shines as one that wears none; on or absent (a measurement's session), the
   *  lamps wear the light functions they name. */
  lightFunctionsGate?: SlotGate
  /** The rect light pictures module's word on the world's images (`SlotGate`), read live by the
   *  frame: off, every rectangle light shines as one that names no picture; on or absent (a
   *  measurement's session), the rectangles wear the pictures the host registered. */
  rectLightPicturesGate?: SlotGate
  /** The automatic exposure module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, an automatic exposure is held as the manual method holds
   *  it, nothing measured; on or absent (a measurement's session), the scene's exposure and the
   *  session's own `exposureMethod` say. */
  autoExposureGate?: SlotGate
  /** The displacement module's word on the world's images (`SlotGate`), read live by the frame and
   *  by the code it asks: off, the displaced surfaces are drawn flat; on or absent (a measurement's
   *  session), the session's own `tessellation` setting and its scene say. */
  displacementGate?: SlotGate
  /** The virtual textures module's word on the world's images (`SlotGate`), read live by the
   *  frame and the seat on the texture pages: off, nothing is streamed, every texture drawn from what
   *  its pages hold; on or absent (a measurement's session), the tiles the images name stream. */
  virtualTexturesGate?: SlotGate
  /** The baked light module's word on the world's images (`SlotGate`), read live by the frame and
   *  by the session's opening: off, the cache's lightmap is neither read nor made; on or absent (a
   *  measurement's session), the session's own `volumetricLightmap` setting says. */
  bakedLightGate?: SlotGate
  /** The instruments module's word on the world's images (`SlotGate`), read live by the debug
   *  views' row and code and the read sides that work for them: off, no debug view is drawn over the
   *  image nor its code fetched; on or absent (a measurement's session), the diagnostic mode and the
   *  debug settings say. */
  instrumentsGate?: SlotGate
  /** The sorted translucency module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no layer sorted whatever the settings say; on or absent (a
   *  measurement's session), the session's own `oitSortedPixels` setting says. */
  sortedTranslucencyGate?: SlotGate
  /** Lines and points drawn over the image, held by the world (`world.guides`). */
  guides?: GuideSet
  /** Particle pools, held by the world (`world.particles`). */
  particles?: readonly import('../../../sdk-core/src/modules/particles/engine.ts').ParticlePool[]
  /** What the world's animation module lets its frames do, read live (`world.modules`): off, no
   *  frame waits for the mixers' rich update (`frameFamilies.ts`). None: they wait, as ever. */
  animation?: import('../modules/animation/engine.ts').AnimationRuns
  /** The world's controls (`world.controls`), read live: while they wait for the pawn family — the
   *  character or a pawn asked before it came —, a session opening loads it with its scene; once
   *  open, no frame waits for it (`familyUse.ts`). */
  pawns?: { readonly waiting: boolean }
  /** Bounced light. On by default; `false` turns it off for the whole session. */
  bounce?: boolean
  /** Test setting: the noise's image index and the temporal antialiasing's sample no longer advance, so every image is drawn on the same phase of the sequences and two views of one pose
   *  compare. Everything else keeps running. Off by default. */
  freezeTemporalSequences?: boolean
  /** Test setting, set by a world on the reference's fixed time step (`WorldOptions.fixedTimeStep`), whose frames
   *  (`realClock`) then live this many milliseconds each: the updates the engine steps by its own image clock read
   *  that clock instead. Unset by default: the wall clock. */
  fixedTimeStep?: number
  /** Time every step of the frame and publish `explorer.stageProfile()`. Off by default. */
  stageProfile?: boolean
  /** Opt-in same-session GPU feedback-target A/B diagnostic; never enabled by production. */
  feedbackTargetAB?: boolean
  /** Keep drawing a still view whose temporal history is whole instead of holding its converged
   *  image: every frame then costs a full draw, what a cost measurement reads. Off by default. */
  drawConverged?: boolean
  /** A GPU DIAGNOSTIC variant (`../diagnostic/experiments/gpuVariant.ts`): it neutralises a factor of the
   *  frame to split its duration, and therefore renders an image different from production.
   *  Absent by default; refused outside `diagnosticDetail: 'trace'`. */
  diagnosticGpuVariant?: DiagnosticGpuVariant
  /** Declare the lights the source file carried, read from the cache. On by default: an
   *  imported scene arrives with its lights. `false` opens the scene with none of them. */
  importedLights?: boolean
  logInterval?: number
}
