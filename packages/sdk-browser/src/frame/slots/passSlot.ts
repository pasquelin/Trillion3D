// THE PASS SLOT's shape, its types and the metric keys: the places of an image a drawing module's passes are encoded at
// (`PassPoint`), what its code does once its family arrived (`PassSlotCode`), and its row, always
// loaded and light, which says what the frame reads of it while its code is absent (`PassSlot`). The
// rows are `./table.ts`'s; the renderer reads them through `./run.ts` alone.
import type { WebgpuPagesCore, WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import type { PagedShadowResources } from '../../lighting/shadows/pagedShadow/resources.ts'
import type { PublishedMetrics } from '../io/metrics.ts'
import type { EveryImageTerm, UnsettledReason } from '../../diagnostic/why/names.ts'
import type { FamilyName, families } from '../../session/host/families.ts'

/** The places of an image a module's passes are encoded at, each one `encodePoint` call named by
 *  where it stands in the frame, never by a module; a point is declared with the first row encoded
 *  there. `occlusion`: after the reflections, before the lighting (`../render/preLight.ts`);
 *  `litImage`: the lighting set up, before the lit image is drawn — a row may stand in for it
 *  (`PassSlotCode.replacesLighting`) —; `overLitImage`: over the lit surfaces, before the sky lit by
 *  rays — the decals' emissions added first, by the table's order (`../render/surfaceLighting.ts`);
 *  `writtenSurfaces`: once the opaque resolve wrote the surfaces, before any pass reads them;
 *  `preLight`: at the head of the pre-light step, after the direct lights and the transparents'
 *  front pass (`prepareLighting`); `underTransparents`: over the lit image, the sky, the fog and a
 *  see-through view's background on it, before the transparents (`drawOverLit`);
 *  `overTransparents`: over the lit image once the transparents are on it; `beforeSky`: over the
 *  lit image once the hair is lit, the translucent light volume built first by the table's order,
 *  before the sky, the fog and the transparents (`encodeSurfaceLighting`); `overImage`: over the composed image, among the
 *  debug views (`encodeOverImage`); `lightingHead`: at the head of the lighting, before the
 *  shadow maps' layers are marked and the direct lights drawn (`prepareLighting`);
 *  `beforeMarking`: the light lists made, before the shadow maps' pages are marked
 *  (`../render/encodeLights.ts`); `shadowPagesCleared`: the shadow maps' raster drawn into the
 *  pages the image cleared, before their list is let go and their static layer merged — a row
 *  casts its own casters into them (`PassFrame.shadowPages`); `beforeFog`: the indirect light
 *  composed, before the fog's volume is built (`../render/preLight.ts`); `litPass`: the lit image's resources resolved,
 *  before the lit pass is bound to them, its view written and drawn (`lightSurfaces`);
 *  `markedLayers`: among the transparents' layers the sun's page marking reads, their groups bound
 *  over the lights resolved ahead of it, before their front pass
 *  (`../render/composeLayers.ts`, `encodeMarkedLayers`); `inTransparents`: within the transparents,
 *  after the layers drawn under the water and before those drawn over it (`../render/encodeBlend.ts`);
 *  `afterToneTable`: the tone table baked, before the transparents are selected
 *  (`../render/surfaceLighting.ts`, `encodeToneAndHair`); `afterSkyTraced`: the sky lit by rays added
 *  to the lit image, before the translucent light volume is built (`encodeSurfaceLighting`);
 *  `beforeLayers`: what the image held back for the water laid, before the distortion and the
 *  translucent layers (`drawLayers`); `afterLayers`: the translucent layers composed, before the
 *  cloud tracing's debug view (`encodeBlend`); `overImageLate`: over the composed image once the
 *  `overImage` rows and the shadow maps' views lie on it, last of what lies over it
 *  (`encodeOverImage`); `lightsPushed`: the light buffer pushed and the image cut at its fills,
 *  before the transparents' groups are bound (`../render/surfaceLighting.ts`, `prepareLighting`);
 *  `depthPyramidBuilt`: the depth's pyramid complete and the suns' contact shadows drawn over it,
 *  before the sky light's occlusion (`../render/preLight.ts`); `skyLightWritten`: the sky light's
 *  read uniform written again with this image's occlusion, before the indirect light
 *  (`encodePreLight`). */
export type PassPoint =
  | 'occlusion'
  | 'litImage'
  | 'overLitImage'
  | 'preLight'
  | 'underTransparents'
  | 'overTransparents'
  | 'writtenSurfaces'
  | 'beforeSky'
  | 'overImage'
  | 'lightingHead'
  | 'beforeMarking'
  | 'shadowPagesCleared'
  | 'beforeFog'
  | 'litPass'
  | 'markedLayers'
  | 'inTransparents'
  | 'afterToneTable'
  | 'afterSkyTraced'
  | 'beforeLayers'
  | 'afterLayers'
  | 'overImageLate'
  | 'lightsPushed'
  | 'depthPyramidBuilt'
  | 'skyLightWritten'

/** What a point hands the passes encoded at it, and what they hand back to the point's caller
 *  (`encodePoint`'s return): one record, refilled at each call. */
export interface PassFrame {
  device: GPUDevice
  encoder: GPUCommandEncoder
  cam: EngineCamera
  /** The surface the thin water's passes shaded at the point — its reflectance and flag
   *  (`WaterTargets.views.specular`), which what the image held back for it is composed against
   *  (`encodeAfterWater`) —; none where they drew none, their code absent, or at any other point. */
  water: GPUTextureView | undefined
  /** The shadow maps' set whose pages the image cleared and drew (`PagedShadowResources.pagesToClear`),
   *  at `shadowPagesCleared` alone; none at any other point. */
  shadowPages: PagedShadowResources | undefined
}

/** The frame metrics slots publish, by their public key, in the contract's key order. */
export const SLOT_METRIC_KEYS = ['ambientOcclusion'] as const
export type SlotMetricKey = (typeof SLOT_METRIC_KEYS)[number]

/** Whether a view may hold a world box, six bounds flat. */
export type ViewHolds = (box: ArrayLike<number>) => boolean

/** A drawing module's code, as its family exports it (`passSlot`): what the renderer calls once it
 *  arrived, every frame, exactly where it called the module before it moved. */
export interface PassSlotCode {
  /** Encodes its passes at `point`, one of its row's (`PassSlot.points`): none for a row that
   *  stands at no point, whose code the renderer reads by a call it lends as it loads. */
  encode?(rt: WebgpuPagesRuntime, point: PassPoint, frame: PassFrame): void
  /** Fills the lit program's resources its row names (`PassSlot.fills`), `lit` whether the view is
   *  lit. */
  resources?(rt: WebgpuPagesRuntime, into: DirectLightResources, lit: boolean): void
  /** What the frame's metrics publish of it (`PassSlot.metric`). */
  metrics?(rt: WebgpuPagesRuntime): PublishedMetrics[SlotMetricKey]
  /** Whether its history still converges (`PassSlot.settles`). */
  settling?(rt: WebgpuPagesRuntime): boolean
  /** Asks the programs its next image binds, as a frame's entry asks the renderer's own
   *  (`askSlotPrograms`, at each entry where its row is wanted once its code arrived — the
   *  preparation's included; none where the row is not wanted, what it holds given back by its
   *  release —, and
   *  once more at the preparation's end for a code that arrived after its last ask): a code that
   *  arrived by the preparation's end has them made for the first image, one after it holds the
   *  frame that binds them on them, as any program a frame binds. */
  ask?(rt: WebgpuPagesRuntime, device: GPUDevice): void
  /** Whether its programs for pixels that hold several closures ended compiling, landed or refused:
   *  each started where it was not, swapped in, no frame held. What the first surface of several
   *  closures waits for, before the view's pixels hold them (`../prepare/surfacePrograms.ts`). */
  closuresLanded?(rt: WebgpuPagesRuntime, device: GPUDevice): boolean
  /** Whether the image it prepared at its `litImage` point stands in for the lit image
   *  (`slotsReplaceLighting`): the lighting is set up all the same, and not drawn. */
  replacesLighting?(rt: WebgpuPagesRuntime): boolean
  /** Whether its `writtenSurfaces` passes build the depth's pyramid again over the depth at this
   *  image, its trace layers with it (`slotsSealPyramid`): asked before the visibility passes, which
   *  then leave the trace layers to it (`hizTraceOwed`) — built after its point all the same where
   *  it did not build them. */
  sealsPyramid?(rt: WebgpuPagesRuntime): boolean
  /** Whether a quiet view is drawn again for it (`PassSlot.term`, `slotDrawsAgain`). */
  drawsAgain?(rt: WebgpuPagesRuntime): boolean
  /** Whether what it drew into this image moved by itself since the last image, past the camera's
   *  motion (`slotsMoveBySelf`): read once its points passed, by the velocity stage's judgement of
   *  the image (`imageMovers`). A row that answers none moves nothing by itself. */
  movesBySelf?(rt: WebgpuPagesRuntime): boolean
  /** Lets go of what it keeps on `device` for the classes a census let go (`pruneSlots`). */
  prune?(device: GPUDevice): void
  /** Its module stopped (`releasePassSlot`): all it holds of the session `rt`, every view's, given
   *  back, a GPU resource an image still being encoded may name retired with that image. Whether
   *  it held any. */
  release?(rt: WebgpuPagesRuntime): boolean
  /** A view parked or let go (`releaseSlotViews`): what it holds for the view of `gpu` given back, a
   *  GPU resource an image still being encoded may name retired with that image. */
  releaseView?(gpu: { viewKey?: object }): void
  /** The switches of the lit program's view uniform (`MODEL_SWITCH`) its passes ask this image:
   *  none while the code is absent — the lit program's stand-in path, its key unchanged
   *  (`slotSwitches`). */
  switches?(rt: WebgpuPagesRuntime): number
  /** The image it encoded at its points submitted: what it copied for the CPU mapped
   *  (`slotsSubmitted`). */
  submitted?(rt: WebgpuPagesCore): void
}

/** The lit program's resources a row may fill: those the lighting binds a stand-in in place of
 *  where none is given. */
type SlotResource = {
  [K in keyof DirectLightResources]-?: undefined extends DirectLightResources[K] ? K : never
}[keyof DirectLightResources]

/** The families whose module exports a `passSlot`. */
export type PassSlotFamily = {
  [K in FamilyName]: Awaited<ReturnType<(typeof families)[K]['load']>> extends {
    passSlot: PassSlotCode
  }
    ? K
    : never
}[FamilyName]

/** A drawing module's row, always loaded and light (settings rules and scene facts, no code of its
 *  own): its family, the points its passes stand at, and what the frame reads of it while its code
 *  is absent. */
export interface PassSlot {
  readonly family: PassSlotFamily
  readonly points: readonly PassPoint[]
  /** Whether the image would draw with its code: read at each frame entry while the code is absent,
   *  allocation-free. A SUPERSET of what the code draws or writes: fetching too much changes no
   *  image, too little would. */
  wanted(rt: WebgpuPagesRuntime): boolean
  /** The lit program's resources its code fills: none while the code is absent, the stand-in bound. */
  readonly fills?: readonly SlotResource[]
  /** The unsettled reason its history's convergence sets. */
  readonly settles?: UnsettledReason
  /** The metric it publishes, as its code reads it once it arrived. */
  readonly metric?: SlotMetricKey
  /** Whether no image waits for the row, the first one included (#1677): its code's round is swapped
   *  in at the preparation too (`askPassSlots`), and its programs are asked once every program the
   *  first image binds landed (`startSlotsAhead`); the images are drawn without the row until its
   *  code and programs landed, as while its code is absent. */
  readonly ahead?: boolean
  /** Whether its code is fetched as the preparation starts (`fetchSlotsEarly`): beside the
   *  preparation's steps, not a round trip after them (#1677), which wait for it where the image
   *  wants the row alone. */
  early?(rt: WebgpuPagesRuntime): boolean
  /** Whether what it draws may stand in a view, by its boxes the view `holds`, every one where none
   *  is given: a row that shows nothing there holds no first image (`slotsArriving`), nor
   *  does one without this answer: it joins a later image. */
  shows?(rt: WebgpuPagesRuntime, holds?: ViewHolds): boolean
  /** The term of a quiet view drawn again its code answers (`PassSlotCode.drawsAgain`): none
   *  while its code is absent, which holds no run. */
  readonly term?: EveryImageTerm
  /** What its metric reads while its code is absent: the code's own reading of a view that draws
   *  none, read from the settings and the frame's facts, allocation-free. */
  idleMetric?(rt: WebgpuPagesRuntime): PublishedMetrics[SlotMetricKey]
}
