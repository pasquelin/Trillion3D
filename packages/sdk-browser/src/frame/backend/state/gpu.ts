import type { ScreenReflection } from '../../../lighting/reflections/gpu.ts'
import type { GpuPageCache } from '../../../geometry/pages/pool/pages.ts'
import type { createGpuPresenter } from '../../../gpu/core/presentation.ts'
import { NO_IMAGE } from '../../../gpu/core/canvasRecord.ts'
import type {
  createDeferredLighting,
  KeptComposition,
} from '../../../lighting/deferred/deferred.ts'
import type { ComposedImage } from '../../../lighting/deferred/program.ts'
import {
  createKindSettings,
  type KindSettings,
  type OverlayFrame,
  type WebgpuEffects,
} from '../../../modules/effects/engine.ts'
import type { PostMaterials } from '../../../post/materials/postMaterials.ts'
import type { SurfaceBuffer } from '../../../materials/surface/surfaceBuffer.ts'
import type { Responsive } from '../../../blend/responsive.ts'
import type { LayerMotionTarget } from '../../../blend/layerMotionHeld.ts'
import type { DisplayFilter } from '../../../blend/display/displayFilter.ts'
import type { TranslucencyTargets } from '../../../blend/translucency.ts'
import type { TemporalAntialiasing } from '../../../post/taa/temporalAntialiasing.ts'
import type { Velocity } from '../../../post/taa/velocity.ts'
import type { ViewProbeView } from '../../../modules/bounce/engine.ts'
import type { SubsurfaceReading } from '../../../lighting/subsurfaceProfile/viewProfiles.ts'
import type { ExposureMeter } from '../../../post/exposure/meter.ts'
import type { Finish } from '../../../post/finish/finish.ts'
import { isTaaLevelOn } from '../../../post/taa/levels.ts'
import {
  DEFAULT_TEMPORAL_AA_LEVEL,
  type TemporalAntialiasingLevel,
} from '../../../../../sdk-core/src/contracts/compilerAbi.ts'
import type { WebgpuGuidePass } from '../../../modules/guides/engine.ts'
import type { WebgpuParticles } from '../../../modules/particles/gpu/engine.ts'
import type { TargetGrant } from '../../prepare/targetsSet.ts'
import type { FrameDifference } from '../../../diagnostic/see/frameDifference.ts'
import type { AtmosphereGpu } from '../../../lighting/atmosphere/gpu.ts'
import type { FogVolumeState } from '../../render/encodeFogVolume.ts'
import type { FogSeparateState } from '../../render/encodeFogSeparate.ts'
import type { TranslucentLightVolumeState } from '../../../lighting/translucency/read.ts'
import type { TranslucentBounceState } from '../../../modules/bounce/engine.ts'
import { fogSphereBytes, type FogSphereGpu } from '../../render/fogSphereGpu.ts'
import { viewStateBytes } from './viewState.ts'
import type { LightShaftsGpu } from '../../../lighting/lightShafts/frame.ts'
import type { CloudViewGpu } from '../../../modules/sky/engine.ts'
import type { HairViewGpu } from '../../../modules/hair/view/engine.ts'

/** What an image composed onto the canvas alone keeps to be composed again into the display colour
 *  (`KeptComposition`: its background, its finishing, its composer and the lit image and surfaces
 *  it was bound to, the view's own copy of the view uniform), its own: the image it read is the
 *  record's copy of its views (`image`, which `composed` names where one was composed from), never
 *  the view's scratch, which the view's next image rewrites as it is encoded, dropped or not
 *  (`../../io/displayRead.ts`, `composingOnCanvas`). */
export interface CanvasOnly extends KeptComposition {
  readonly image: ComposedImage
}

/** A record of what an image composed onto the canvas alone keeps, none written yet: every field is
 *  written by the image that fills it (`composingOnCanvas`) before any reader takes it. */
const canvasOnlyRecord = (): CanvasOnly => ({
  clear: { r: 0, g: 0, b: 0, a: 1 },
  composed: undefined,
  image: { color: undefined as unknown as GPUTextureView },
  asIs: false,
  upscales: false,
  sharpens: false,
  composer: undefined as unknown as KeptComposition['composer'],
  hdr: undefined as unknown as GPUTextureView,
  surface: undefined as unknown as SurfaceBuffer,
  own: undefined as unknown as GPUBuffer,
})

/** The images the passes after the lighting hand on, each rewritten by every image of the view: an image
 *  allocates none. They name the view's own textures, so they are the view's, never a module's — a
 *  second world, or view, would write its views into the ones the first keeps. `canvas`: the two
 *  records of what an image composed onto the canvas alone was composed from, written in turn — one
 *  the display's state names (`canvasOnly`), the other the image being encoded's. */
export interface ImageScratch {
  composed: ComposedImage
  resolved: ComposedImage & { half?: GPUTextureView }
  late: ComposedImage & { half?: GPUTextureView }
  overlay: OverlayFrame
  canvas: readonly [CanvasOnly, CanvasOnly]
}

/** GPU resources of the image: page cache, frame targets and presentation. */
export interface WebgpuGpuState {
  /** The session's handle on the device (`gpu/core/deviceOwners.ts`), from `prepare`: everything
   *  the session creates goes through it, so that the labels name the session. */
  device: GPUDevice | undefined
  cache: GpuPageCache | undefined
  colorTexture: GPUTexture | undefined
  depthTexture: GPUTexture | undefined
  colorView: GPUTextureView | undefined
  depthView: GPUTextureView | undefined
  hdrTexture: GPUTexture | undefined
  hdrView: GPUTextureView | undefined
  /** The display colour composition writes, guides draw over and presentation shows: the colour
   *  target itself at native size, a target of the display's size when the frame is drawn below
   *  it (`../../prepare/targets.ts`). */
  displayTexture: GPUTexture | undefined
  displayView: GPUTextureView | undefined
  /** The display texture seen as light (`DISPLAY_LIGHT_FORMAT`): what blends in light draws on it. */
  displayLightView: GPUTextureView | undefined
  /** Set where the last image submitted was composed straight onto the canvas, the display texture
   *  not written: what it was composed from, the view's own, to compose it again into the display
   *  texture for a reader (`CanvasOnly`, `../../io/displayRead.ts`). Undefined where the display
   *  texture holds the image; it goes with the targets it names. Written at the submit alone
   *  (`displaySubmitted`). */
  canvasOnly: CanvasOnly | undefined
  /** The display texture the last image submitted was composed for (`displayTexture` while it
   *  holds one): a fact of the display, written at the submit alone (`displaySubmitted`), which a
   *  frame dropped leaves as it was; targets just made hold none until an image composed for them
   *  is submitted (`../../io/displayRead.ts`). */
  composedDisplay: GPUTexture | undefined
  /** The display the image being encoded is composed for, and what it is composed from where it
   *  goes to the canvas alone: the display's state once that image is submitted (`composedDisplay`,
   *  `canvasOnly`), nothing once it is dropped (`abandonFrameEncoder`). */
  composingDisplay: GPUTexture | undefined
  composingCanvas: CanvasOnly | undefined
  /** The world's number of the image the display's state names, and of the one composed for it
   *  (`NO_IMAGE`: none), written with that state (`displaySubmitted`): what a present tells
   *  (`presenter.submitted`). */
  displayImage: number
  composingImage: number
  /** The display the targets before held, kept while those in place hold no image: the one the
   *  canvas shows, read in their place until a frame that composed into them is submitted
   *  (`../../io/displayRead.ts`, `keepShownDisplay`). The view's own; none at another display size. */
  shownDisplay: GPUTexture | undefined
  /** The images the passes after the lighting hand on (`ImageScratch`). */
  images: ImageScratch
  /** What transparents ask of virtual textures, one tile rank per pixel: a target, never a fragment-
   *  stage write, which would cost early-z reject. */
  feedbackTexture: GPUTexture | undefined
  feedbackView: GPUTextureView | undefined
  /** The distortion's targets: the copy of the opaque scene it rereads and the offsets it
   *  accumulates. A 1×1 texel while the scene carries no transmissive surface — the binding then
   *  exists without costing anything. */
  backdrop: TransmissionBackdrop | undefined
  /** The separate translucency: the targets the translucent layers are drawn into and composed from
   *  (`../../../blend/translucency.ts`), a texel each while the scene has none. */
  translucency: TranslucencyTargets | undefined
  /** The view's reflection: the opaque trace's target and its last lit
   *  image (`../../../lighting/reflections/gpu.ts`). */
  reflection: ScreenReflection | undefined
  surfaces: SurfaceBuffer | undefined
  /** The responsiveness the blends write for the temporal analysis
   *  (`../../prepare/responsiveTarget.ts`). */
  responsive: Responsive | undefined
  /** The layers' motion target, where the plan of the frame's targets counts it
   *  (`../../../blend/layerMotionHeld.ts`, `programsMoved`). */
  layerMotion: LayerMotionTarget | undefined
  /** The display filter, made by the first image whose blends filter and kept while the plan
   *  holds such a blend (`../../../blend/display/displayFilter.ts`). */
  displayFilter: DisplayFilter | undefined
  /** The size every pass up to the temporal resolve draws at, this image: the display's, or below
   *  it, in the top-left of the render targets (`renderScale.ts`, `drawFrameAt`). */
  targetSize: [number, number]
  /** The size the render targets are made at: the largest `targetSize` a scale change draws at
   *  without remaking them. */
  allocatedSize: [number, number]
  /** The render scale the targets in place are made at (`FrameSize.scale`): the largest an image is
   *  drawn at in them (`renderedSize`), whose extent they hold. */
  allocatedScale: number
  /** The size the resolve, the effect chain, composition, guides and presentation run at, and
   *  what decides detail reads: the host's viewport when the targets were made. */
  displaySize: [number, number]
  /** Bytes of the image targets of this size, those the image budget admitted. */
  targetBytes: number
  /** The frame targets asked of the device (`targetGrant.ts`): in flight, or settled when refused
   *  at that size; gone once granted — once swapped in, made aside. */
  targetGrant: TargetGrant | undefined
  zeroUv: GPUBuffer | undefined
  presenter: ReturnType<typeof createGpuPresenter> | undefined
  deferred: Awaited<ReturnType<typeof createDeferredLighting>> | undefined
  /** Temporal-antialiasing pass and its two history targets; absent when the host refuses it or the
   *  device does not host it. */
  temporal: TemporalAntialiasing | undefined
  /** The velocity stage: the motion of the render texels, which the passes that read it share —
   *  the indirect light, the temporal pass, the motion blur; made at the first image that asks
   *  (`../../../post/taa/velocityFrame.ts`). */
  velocity: Velocity | undefined
  /** The view's view probes — the pixels' indirect light, at the size its targets are made at —, made at the first image
   *  that casts them and given back with a level `'off'` (`../../../modules/bounce/viewProbes/view.ts`). */
  viewProbes: ViewProbeView | undefined
  /** The view's reading of the subsurface scattering — its settings and the profiles its materials name —, which the lighting
   *  reads whatever the subsurface module says (`../../../lighting/subsurfaceProfile/viewProfiles.ts`); the passes' own state is
   *  kept by their code under the view's key (`viewState`). */
  subsurface: SubsurfaceReading | undefined
  /** The level the host wants the pass at (`../../../post/taa/levels.ts`), `'off'` none: set at
   *  preparation, then by `setTemporalAntialiasing` (`taaWanted`). */
  temporalLevel: TemporalAntialiasingLevel
  /** The view's automatic exposure, made at the first image lit by declared lamps whose exposure
   *  is `'auto'` (`../../../post/exposure/frame.ts`). */
  exposure: ExposureMeter | undefined
  /** The display finishing's scene chain, local exposure and uniform, made at the first image
   *  lit by declared lamps (`../../../post/finish/frame.ts`). */
  finish: Finish | undefined
  /** Whether the last image was drawn without a finishing its composition did not compile yet:
   *  the view is drawn again once it has. */
  finishPending: boolean
  /** The effect chain's targets and programs, made at the first frame with a pass. */
  effects: WebgpuEffects | undefined
  /** The post-process materials of the chain's blendables (`world.effects.blendables`), made at the
   *  first image with one at a place it offers (`../../render/encodeBlendables.ts`): no code of the
   *  effects' passes, which the view holds apart (`effects`). */
  postMaterials: PostMaterials | undefined
  /** Revision of the chain the last encoded image drew, -1 while its programs compile: another
   *  one breaks the hold. */
  effectsRevision: number
  /** The view's reading of the settings of the effect kinds (`../../../modules/effects/kindSettings.ts`):
   *  another reading breaks the hold; made with the state, the chain's code not loaded yet. */
  kindSettings: KindSettings
  /** The guide pass, built by the first image that shows a guide (`guidePass.ts`). */
  guides: WebgpuGuidePass | undefined
  /** Revision of the page's guides the last encoded image drew (`encodeGuides.ts`). */
  guideRevision: number
  /** The particle step, made by the first image with a pool (`../../../modules/particles/gpu/`). */
  particles: WebgpuParticles | undefined
  /** The frame-difference view's previous image and pass, made while that view is chosen alone
   *  (`../../../diagnostic/see/frameDifference.ts`). */
  frameDifference?: FrameDifference
  /** The scene's atmosphere: its tables, passes and the sky's capture, made once a scene declares
   *  one (`../../render/encodeAtmosphere.ts`). */
  atmosphere?: AtmosphereGpu
  /** The atmosphere's work over the shape the quality settings made since, compiled aside while the
   *  work in place draws the air: it replaces it once its programs landed (`askAtmosphere`). */
  atmosphereAside?: AtmosphereGpu
  /** The scene's fog volume and cubemap, made once a scene turns the volume on or sets a cubemap
   *  (`../../render/encodeFogVolume.ts`). */
  fogVolume?: FogVolumeState
  /** The fog drawn into textures of its own, made once a scene asks for it (`../../render/encodeFogSeparate.ts`). */
  fogSeparate?: FogSeparateState
  /** The translucent light volume, made once a scene's surfaces are lit from it
   *  (`../../../modules/translucentLightVolume/frame.ts`). */
  translucentLightVolume?: TranslucentLightVolumeState
  /** The translucency global illumination volume, made once a scene's see-through surfaces could read it
   *  (`../../../modules/bounce/translucentBounce/frame.ts`; read through `../../../lighting/translucentBounce/frame.ts`). */
  translucentBounce?: TranslucentBounceState
  /** The lists of the fog spheres over each tile of the view, in a buffer made for its tile grid
   *  while a view draws a volume (`../../render/fogSphereGpu.ts`). */
  fogSphere?: FogSphereGpu
  /** The view's light shafts: their images and histories, and the occlusion mask the fog reads,
   *  made at the first image that draws them (`../../../lighting/lightShafts/frame.ts`). */
  lightShafts?: LightShaftsGpu
  /** The view's clouds: the images they are traced and rebuilt into, with the state the rebuilding
   *  keeps, made at the first image that draws them (`../../../modules/sky/clouds/encodeViewClouds.ts`). */
  clouds?: CloudViewGpu
  /** The view's hair strands: their visibility, macro groups and bounds, made at the first image that
   *  draws them (`../../../modules/hair/frame.ts`). */
  hair?: HairViewGpu
  /** The key the view's own states are kept under (`./viewKey.ts`), traded with the view. */
  viewKey?: object
}

/** The copy of the opaque scene the distortion rereads and the offsets it accumulates, with their
 *  views (`../../../blend/transparent/transmission.ts`). */
export interface TransmissionBackdrop {
  color: GPUTexture
  colorView: GPUTextureView
  distortion: GPUTexture
  distortionView: GPUTextureView
  /** True when the copies are at the target size and the copy is worth it. */
  active: boolean
}

/** Whether the host wants a view's temporal pass: any level but off (`temporalLevel`). */
export const taaWanted = (gpu: Pick<WebgpuGpuState, 'temporalLevel'>) =>
  isTaaLevelOn(gpu.temporalLevel)

/** @internal A view's image scratch, its images not yet drawn. */
export const createImageScratch = (): ImageScratch => ({
  composed: { color: undefined as unknown as GPUTextureView },
  resolved: {} as ImageScratch['resolved'],
  late: {} as ImageScratch['late'],
  overlay: {} as OverlayFrame,
  canvas: [canvasOnlyRecord(), canvasOnlyRecord()],
})

export function createWebgpuGpuState(viewport: readonly [number, number]): WebgpuGpuState {
  return {
    device: undefined,
    cache: undefined,
    colorTexture: undefined,
    depthTexture: undefined,
    colorView: undefined,
    depthView: undefined,
    hdrTexture: undefined,
    hdrView: undefined,
    displayTexture: undefined,
    displayView: undefined,
    displayLightView: undefined,
    canvasOnly: undefined,
    composedDisplay: undefined,
    composingDisplay: undefined,
    composingCanvas: undefined,
    displayImage: NO_IMAGE,
    composingImage: NO_IMAGE,
    shownDisplay: undefined,
    images: createImageScratch(),
    feedbackTexture: undefined,
    feedbackView: undefined,
    backdrop: undefined,
    translucency: undefined,
    reflection: undefined,
    surfaces: undefined,
    responsive: undefined,
    layerMotion: undefined,
    displayFilter: undefined,
    targetSize: [viewport[0] ?? 1, viewport[1] ?? 1],
    allocatedSize: [viewport[0] ?? 1, viewport[1] ?? 1],
    allocatedScale: 1,
    displaySize: [viewport[0] ?? 1, viewport[1] ?? 1],
    targetBytes: 0,
    targetGrant: undefined,
    zeroUv: undefined,
    presenter: undefined,
    deferred: undefined,
    temporal: undefined,
    velocity: undefined,
    viewProbes: undefined,
    subsurface: undefined,
    temporalLevel: DEFAULT_TEMPORAL_AA_LEVEL,
    exposure: undefined,
    finish: undefined,
    finishPending: false,
    effects: undefined,
    postMaterials: undefined,
    effectsRevision: 0,
    kindSettings: createKindSettings(),
    guides: undefined,
    guideRevision: 0,
    particles: undefined,
    frameDifference: undefined,
  }
}

/** `gpu`'s grant while it holds the frames: asked the held way, in flight or refused. Targets made
 *  aside hold none — the frames draw into those in place meanwhile. */
export const heldTargetGrant = (gpu: Pick<WebgpuGpuState, 'targetGrant'>) =>
  gpu.targetGrant?.mode === 'held' ? gpu.targetGrant : undefined

/** `gpu`'s grant whose answer a switch or a release of its view waits for: asked the held way, or
 *  made at once (`../../prepare/targetGrant.ts`). Targets made aside answer at a frame's entry. */
export const answeredTargetGrant = (gpu: Pick<WebgpuGpuState, 'targetGrant'>) =>
  gpu.targetGrant?.mode === 'aside' ? undefined : gpu.targetGrant

/** `gpu`'s surfaces `old` replaced by `next`, one target of theirs remade: its frame-target bytes
 *  follow. */
export function swapSurfaces(
  gpu: Pick<WebgpuGpuState, 'surfaces' | 'targetBytes'>,
  old: SurfaceBuffer,
  next: SurfaceBuffer,
) {
  gpu.surfaces = next
  gpu.targetBytes += next.allocationBytes - old.allocationBytes
}

/** The passes a view holds in targets beside the frame's own, the one list the funding and the
 *  view's metrics both count by (`viewPassBytes`). */
type ViewPassHolders = Partial<Pick<WebgpuGpuState, 'deferred'>> &
  Pick<
    WebgpuGpuState,
    | 'effects'
    | 'postMaterials'
    | 'finish'
    | 'velocity'
    | 'viewProbes'
    | 'viewKey'
    | 'fogVolume'
    | 'fogSeparate'
    | 'translucentLightVolume'
    | 'translucentBounce'
    | 'fogSphere'
    | 'lightShafts'
    | 'clouds'
    | 'hair'
  >

/** Bytes of the passes a view holds in targets: its effect chain's, its finishing's, its velocity
 *  stage's, its view probes', the states its stages keep by view (`viewStateBytes`: its ambient
 *  occlusion's, its subsurface scattering's), its fog's, its
 *  translucent light volumes', its fog spheres', its light shafts', its clouds', its hair strands' and,
 *  where `deferred` is given, its tone table's. The table is the session's, not the view's
 *  (`VIEW_GPU_KEYS` holds no `deferred`): the state of the view drawn has it, the share a view
 *  keeps aside while another is drawn has none. */
export const viewPassBytes = (gpu: ViewPassHolders) =>
  (gpu.effects?.bytes ?? 0) +
  (gpu.postMaterials?.bytes ?? 0) +
  (gpu.finish?.bytes ?? 0) +
  (gpu.velocity?.bytes ?? 0) +
  (gpu.viewProbes?.bytes ?? 0) +
  viewStateBytes(gpu) +
  (gpu.fogVolume?.bytes ?? 0) +
  (gpu.fogSeparate?.bytes ?? 0) +
  (gpu.translucentLightVolume?.bytes ?? 0) +
  (gpu.translucentBounce?.bytes ?? 0) +
  fogSphereBytes(gpu) +
  (gpu.lightShafts?.bytes ?? 0) +
  (gpu.clouds?.bytes ?? 0) +
  (gpu.hair?.bytes ?? 0) +
  (gpu.deferred?.toneLut.bytes ?? 0)

/** Bytes of a view's frame targets: those it made and its passes' (`viewPassBytes`). */
export const viewTargetBytes = (gpu: ViewPassHolders & Pick<WebgpuGpuState, 'targetBytes'>) =>
  gpu.targetBytes + viewPassBytes(gpu)
