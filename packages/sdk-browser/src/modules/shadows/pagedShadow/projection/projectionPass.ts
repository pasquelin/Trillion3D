/**
 * Host side of the projection (`projectionWgsl.ts`): the frame's context, written once into the
 * view uniform (`projectionViewWrite.ts`), and each pass's groups and dispatch into its target
 * mask; the pipelines are `projectionPipelines.ts`'s, what a set holds `projectionStore.ts`'s.
 *
 * CONVENTIONS. This engine's view space looks down −Z (right-handed); the projection's looks down
 * +Z: its view matrices are ours with view Z negated (shiftedToView = flipZ · view ·
 * T(originShift), viewToClip = projection · flipZ); shiftedToClip is unchanged. Depth is
 * reverse-Z in both. Shifted = world + originShift (default −camera position), the
 * same split double the projection data carries.
 */
import { stageSwapped } from '../../../../lighting/deferred/fullscreen.ts'
import type { LandingGate } from '../../../../lighting/deferred/compileLedger.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { namedEntries } from '../../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { standInBuffer } from '../../../../gpu/core/standIns.ts'
import { hizDepthBindEntries } from '../../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { HizDepth } from '../../../../visibility/hiz/gpu/types.ts'
import {
  sunCount,
  PAGED_SHADOW_PROJECTION_CLASSIC_BYTES,
  PAGED_SHADOW_PROJECTION_TOON_BYTES,
  PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS,
  PAGED_SHADOW_PROJECTION_VIEW_WORD,
  type PagedShadowTraceCounts,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import type { HairShadowSource } from '../../../hair/view/engine.ts'
import { PAGED_SHADOW_PROJECTION_BINDING, pagedShadowProjectionGroups } from './projectionWgsl.ts'
import {
  pagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { ClassicViewInputs } from '../../../../lighting/shadows/classic/classicView.ts'
import { PAGED_SHADOW_PROJECTION_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import {
  localsPipeline,
  sunsHairPass,
  pipelinesFor,
  firstPersonSuns,
  opaqueSunsPipeline,
  type sunsPipeline,
  tablesGroup,
  type LocalsPass,
  type Pipelines,
} from './projectionPipelines.ts'
import type { onePassMaskFormat } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { pagedShadowProjectionReserve, type PagedShadowProjectionState } from './projectionStore.ts'
import type { HeldGroup } from '../../../../gpu/bind/bindIdentity.ts'
import { writePagedShadowProjectionView } from './projectionViewWrite.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  registeredToonProfiles,
  toonShadowExtinctions,
} from '../../../../lighting/toon/registry.ts'
import { PER_LIGHT_RECORD_BINDING_BYTES } from '../../../../lighting/shadows/pagedShadow/projection/perLightRecord.ts'
import type { PagedShadowVisualizeRequest } from './visualizePass.ts'

/** The camera the pixels are reconstructed with. */
interface PagedShadowProjectionCamera {
  /** World → view of this engine (column-major, −Z forward), e.g. `CameraFrame.view`. */
  view: ArrayLike<number>
  /** View → clip of this engine (reverse-Z, WebGPU depth range). */
  projection: ArrayLike<number>
  /** The camera's kind as the engine set it (`EngineCamera.perspective`), never read back from a
   *  matrix: an orthographic box of any size takes the orthographic path. */
  perspective: boolean
  /** The origin shift (double); default −camera position. Must be the one the
   *  projection data's `originShift` is relative to (the map view's). */
  originShift?: ArrayLike<number>
}

/** The frame's projection context: what every projection pass of a frame reads alike, written
 *  once a frame into the view uniform
 *  (`writePagedShadowProjectionFrame`). */
export interface PagedShadowProjectionFrame {
  device: GPUDevice
  /** The session's frame gate: what a pass's pipelines swapped in tell as they land (`stageSwapped`). */
  gate: LandingGate
  /** The depth pyramid of the image (`GpuHiz.depth`, its nearest layer built): the screen ray
   *  marches it (`visibility/hiz/gpu/screenMarch.ts`). */
  hizDepth: HizDepth
  /** The size the view is drawn at (the top-left of the targets under dynamic resolution). */
  width: number
  height: number
  camera: PagedShadowProjectionCamera
  /** The state frame index: drives the blue noise in time. */
  frameIndex: number
  /** Whether the frame averages the rays' fresh jitter over time: the temporal antialiasing runs and the temporal sequences are not frozen. Where it does not, a trace takes at least `PAGED_SHADOW_UNFILTERED_RAYS` (`pagedShadowEffectiveRays`). */
  integrates: boolean
  /** The view's rays and steps of a trace (`PagedShadowProjectionView.traceRays`); absent, the defaults'. */
  trace?: PagedShadowTraceCounts
  /** The classic shadows' words (`shadowVirtualEnable` off, `../../../../lighting/shadows/classic/classicView.ts`); absent, none. */
  classic?: ClassicViewInputs
  /** The lights the passes project, the suns first (≤ `PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS`). */
  lights: readonly PagedShadowProjectionLight[]
  /** The paged shadow map view the diagnostic mode asks for (`visualizePass.ts`); absent, none: the frame draws no view. */
  visualize?: PagedShadowVisualizeRequest
}

/** The opaque surfaces a pass projects: their depth (depth32float, reverse-Z), normals
 *  (`normalRough`, xyz = world normal) and the opaque resolve's surface flags, each pixel projected
 *  from its reconstructed point, moved along its normal by the normal bias; and what the local lights'
 *  pass walks: the engine's deferred view, its lights and the light grid's lists. */
export type PagedShadowProjectionSource = {
  depth: GPUTextureView
  normalRough: GPUTextureView
  flags: GPUTextureView
  /** The thin transmission's target, whose alpha is a subsurface receiver's opacity
   *  (`SurfaceBuffer.subsurfaceView`; a placeholder where no surface is thin). */
  subsurface: GPUTextureView
  /** The lobes target, whose coat factor marks a clear-coated receiver (`SurfaceBuffer.lobesView`; a
   *  placeholder where no surface carries a lobe). */
  lobes: GPUTextureView
  deferredView?: GPUBuffer
  directLights?: GPUBuffer
  tileLights?: GPUBuffer
  /** The light grid's view cells (columns × depth slices): none, no grid pruned (`lightGridWgsl.ts`). */
  gridCells?: number
}

/** Where the passes store (`pagedShadowMask.ts`'s `PagedShadowMask`): the suns' mask, a layer a sun
 *  (`PAGED_SHADOW_SUN_MASK_FORMAT`), and the local lights' mask, a texel a pixel of `localFormat`
 *  (`maskFormat.ts`), both storage bindings, the size of the targets. */
export interface PagedShadowProjectionTarget {
  suns: GPUTextureView
  /** The local lights' one-pass mask; none on the per-light path (`onePass` false). */
  locals?: GPUTextureView
  localFormat: ReturnType<typeof onePassMaskFormat>
  /** The shadowed lights' grid the marking pruned (`pagedShadowLightGridFor`), which the local lights' pass and
   *  the lighting read. */
  lightGrid?: GPUBuffer
  /** The body shadows of the local lights: a layer a light of the frame (`PAGED_SHADOW_PROJECTION_BINDING.capsule`); absent, none is read and the pass
   *  is the one without them. */
  capsule?: GPUTextureView
  /** The shadow the hair strands cast on the surfaces: a layer a light of the frame (`PAGED_SHADOW_PROJECTION_BINDING.hairShadow`, `modules/hair/surfaceShadowPass.ts`); absent, none is read and the passes
   *  are the ones without it (the `hair` cut). */
  hairShadow?: GPUTextureView
  /** The words of the view's tiles the penumbra lists its own by (`sunTilesFor`, `../denoise/denoisePass.ts`), which the suns'
   *  pass writes; absent, the suns spread none and a stand-in is bound. */
  sunTiles?: GPUBuffer
  /** False: the local lights' one-pass projection is left out (`shadowOnePassProjection`), each shadowed
   *  light being projected alone by the per-light path (`perLightPass.ts`); absent, it is made. */
  onePass?: boolean
}

/** What every light of the pass holds. */
interface PagedShadowProjectionLightCommon {
  /** The light's paged shadow map id: first clipmap level (directional), the map (spot) or face 0 (point, rect). */
  mapId: number
  /** A sun's: the id of the first level of its first-person clipmap, traced beside its own for the
   *  receivers that are not first-person ones (`shadowFirstPersonClipmap`); absent, it has none. */
  firstPersonMapId?: number
  /** Direction the light travels (directional), the cone axis (spot), the emitting face normal
   *  (rect). Unit vector, world. Turned into the direction towards the light. */
  direction: ArrayLike<number>
  /** The source's size: its radius in metres for a local light, the sine of its angular radius
   *  for a directional one; absent, a point source. */
  sourceRadius?: number
  /** The light's own factors on the depth bias and its slope of a classic shadow (`SceneLight.shadowBias`, `shadowSlopeBias`); absent, the defaults (0.5, 0.5). */
  shadowBias?: number
  shadowSlopeBias?: number
  /** The sharpening of its classic shadow's filter (`SceneLight.shadowSharpen`); absent, none. */
  shadowSharpen?: number
}

/** Where a local light stands and how far it reaches. */
interface PagedShadowProjectionReach {
  /** World position (double). */
  position: ArrayLike<number>
  /** The light's range (m), the lighting's (`localLightReaches`): it lights nothing past it. */
  radius: number
}

/** One light of the pass (its shader parameters and its paged shadow map id): a sun, which
 *  reaches every point; a point or a rectangle; a spot, which holds its cone. */
export type PagedShadowProjectionLight = PagedShadowProjectionLightCommon &
  (
    | { type: 'directional' }
    | ({ type: 'point' | 'rect' } & PagedShadowProjectionReach)
    | ({
        type: 'spot'
        /** The outer cone's half-angle (radians) the lighting lights the spot by (`spotConesOf`). */
        coneAngle: number
      } & PagedShadowProjectionReach)
  )

/** The optional resources a pass's group binds beyond the surfaces of its source. */
type PassGroupExtras = {
  capsule?: GPUTextureView
  hairShadow?: GPUTextureView
  sunTiles?: GPUBuffer
  /** The penumbra's tile list and its flags, of the suns' disks' pass (`sunDisksProjection.ts`). */
  diskList?: GPUBuffer
  diskFlags?: GPUBuffer
  lightGrid?: GPUBuffer
  filterableMerged?: GPUBuffer
  perLight?: GPUBuffer
  strands?: HairShadowSource
}

/** The extras a pass's group is asked with: one record, emptied for each ask (`groupExtras`) and
 *  after it (`passGroupFor`), where each ask made one. */
const extras: PassGroupExtras = frameRecord({
  capsule: undefined,
  hairShadow: undefined,
  sunTiles: undefined,
  diskList: undefined,
  diskFlags: undefined,
  lightGrid: undefined,
  filterableMerged: undefined,
  perLight: undefined,
  strands: undefined,
})

/** The record of the extras of the next ask of a pass's group, emptied: its caller writes those it binds. */
export function groupExtras() {
  extras.capsule = extras.hairShadow = undefined
  extras.lightGrid = extras.filterableMerged = extras.perLight = undefined
  extras.strands = extras.sunTiles = extras.diskList = extras.diskFlags = undefined
  return extras
}

/** The resources a pass's group names, noted in the group's identity: the group is made again when one of them moved. */
function noteGroupInputs(
  held: HeldGroup,
  groupLayout: GPUBindGroupLayout,
  hizDepth: HizDepth,
  source: PagedShadowProjectionSource,
  mask: GPUTextureView,
  {
    lightGrid,
    filterableMerged,
    perLight,
    strands,
    capsule,
    hairShadow,
    sunTiles,
    diskList,
    diskFlags,
  }: PassGroupExtras,
) {
  const { next } = held.identity
  next[0] = groupLayout
  next[1] = source.depth
  next[2] = hizDepth
  next[3] = source.normalRough
  next[4] = source.flags
  next[5] = mask
  next[6] = source.subsurface
  next[7] = source.deferredView
  next[8] = source.directLights
  next[9] = source.tileLights
  next[10] = lightGrid
  next[11] = source.lobes
  next[12] = filterableMerged
  next[13] = perLight
  next[14] = strands?.hairDepth
  next[15] = strands?.counts
  next[16] = strands?.tiles
  next[17] = capsule
  next[18] = hairShadow
  next[19] = sunTiles
  next[20] = diskList
  next[21] = diskFlags
}

/** A pass's group over `source`, the frame's depth pyramid and the pass's own `bindings`: made again
 *  only when the layout or one of the resources it binds moved (`createWebgpuBindIdentity`). The locals'
 *  pass binds `lightGrid`, the suns' of a set with the prefiltered distant shadow `filterableMerged`, the
 *  per-light pass (`perLightPass.ts`) the records `perLight`. A pass over the hair strands (input
 *  `strands`) binds `strands` in the place of the surfaces of `source`, whose lights it walks. */
export function passGroupFor(
  device: GPUDevice,
  state: PagedShadowProjectionState,
  held: HeldGroup,
  groupLayout: GPUBindGroupLayout,
  hizDepth: HizDepth,
  source: PagedShadowProjectionSource,
  mask: GPUTextureView,
  asked: PassGroupExtras = groupExtras(),
) {
  const { lightGrid, filterableMerged, perLight, strands } = asked
  const locals = !!lightGrid
  noteGroupInputs(held, groupLayout, hizDepth, source, mask, asked)
  if (held.identity.moved())
    held.group = device.createBindGroup({
      label: locals
        ? 'pagedShadow.projection.locals'
        : perLight
          ? 'pagedShadow.projection.perLight'
          : 'pagedShadow.projection.suns',
      layout: groupLayout,
      entries: strands
        ? strandsEntries(state, hizDepth, source, mask, strands, lightGrid, filterableMerged)
        : surfaceEntries(state, hizDepth, source, mask, asked),
    })
  // Nothing of the frame named past the ask.
  if (asked === extras) groupExtras()
  return held.group!
}

/** The entries of a pass's group over the surfaces of `source` (`passGroupFor`). */
const surfaceEntries = (
  state: PagedShadowProjectionState,
  hizDepth: HizDepth,
  source: PagedShadowProjectionSource,
  mask: GPUTextureView,
  {
    lightGrid,
    filterableMerged,
    perLight,
    capsule,
    hairShadow,
    sunTiles,
    diskList,
    diskFlags,
  }: PassGroupExtras,
) => [
  ...namedEntries(PAGED_SHADOW_PROJECTION_BINDING, {
    view: { buffer: state.uniform! },
    sceneDepth: source.depth,
    normalRough: source.normalRough,
    flags: source.flags,
    blueNoise: state.blueNoiseView!,
    mask,
    subsurface: source.subsurface,
    lobes: source.lobes,
    ...(lightGrid && {
      deferredView: { buffer: source.deferredView! },
      directLights: { buffer: source.directLights! },
      tileLights: { buffer: source.tileLights! },
      lightGrid: { buffer: lightGrid },
    }),
    ...(filterableMerged && { filterableMerged: { buffer: filterableMerged } }),
    ...(capsule && { capsule }),
    ...(hairShadow && { hairShadow }),
    ...(sunTiles && { sunTiles: { buffer: sunTiles } }),
    ...(diskList && { diskList: { buffer: diskList } }),
    ...(diskFlags && { diskFlags: { buffer: diskFlags } }),
    ...(perLight && {
      perLight: { buffer: perLight, size: PER_LIGHT_RECORD_BINDING_BYTES },
    }),
  }),
  ...hizDepthBindEntries(PAGED_SHADOW_PROJECTION_BINDING.hizDepth, hizDepth),
]

/** The entries of a pass's group over the hair strands `strands` (`passGroupFor`). */
const strandsEntries = (
  state: PagedShadowProjectionState,
  hizDepth: HizDepth,
  source: PagedShadowProjectionSource,
  mask: GPUTextureView,
  strands: HairShadowSource,
  lightGrid: GPUBuffer | undefined,
  filterableMerged: GPUBuffer | undefined,
) => [
  ...namedEntries(PAGED_SHADOW_PROJECTION_BINDING, {
    view: { buffer: state.uniform! },
    sceneDepth: strands.hairDepth,
    blueNoise: state.blueNoiseView!,
    mask,
    strandsCounts: { buffer: strands.counts },
    strandsTiles: { buffer: strands.tiles },
    ...(lightGrid && {
      deferredView: { buffer: source.deferredView! },
      directLights: { buffer: source.directLights! },
      lightGrid: { buffer: lightGrid },
    }),
    ...(filterableMerged && { filterableMerged: { buffer: filterableMerged } }),
  }),
  ...hizDepthBindEntries(PAGED_SHADOW_PROJECTION_BINDING.hizDepth, hizDepth),
]

/**
 * Writes the frame's projection context `frame` into the view uniform of `res` — the camera, the
 * phase, the size and the lights' records —, once a frame, before its passes
 * (`encodeOpaqueShadowProjection`), which all read it; the blended surfaces' trace reads it too
 * (`pagedShadowConsumerResources`).
 */
export function writePagedShadowProjectionFrame(
  res: PagedShadowResources,
  frame: PagedShadowProjectionFrame,
) {
  const { device, lights } = frame
  if (lights.length > PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS)
    throw new Error(
      `PAGED_SHADOW projection: at most ${PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS} lights per pass`,
    )
  const state = pagedShadowProjectionReserve(device, res)
  const bytes = writePagedShadowProjectionView(state.words, frame, lights)
  device.queue.writeBuffer(state.uniform!, 0, state.staging, 0, bytes)
  // The classic shadows' words lie after the last light the view could hold: a second upload, none while the shadows are virtual.
  if (frame.classic) {
    const at = 4 * PAGED_SHADOW_PROJECTION_VIEW_WORD.classic
    device.queue.writeBuffer(
      state.uniform!,
      at,
      state.staging,
      at,
      PAGED_SHADOW_PROJECTION_CLASSIC_BYTES,
    )
  }
  // The toon profiles' extinctions lie after them: uploaded when the collection changed, while a material is toon.
  const extinctions = toonShadowExtinctions()
  const { revision } = registeredToonProfiles()
  if (extinctions && state.toonRevision !== revision) {
    const at = 4 * PAGED_SHADOW_PROJECTION_VIEW_WORD.toonExtinction
    state.words.f.set(extinctions, PAGED_SHADOW_PROJECTION_VIEW_WORD.toonExtinction)
    device.queue.writeBuffer(
      state.uniform!,
      at,
      state.staging,
      at,
      PAGED_SHADOW_PROJECTION_TOON_BYTES,
    )
    state.toonRevision = revision
  }
}

const PROJECTION_PASS: GPUComputePassDescriptor = { label: PAGED_SHADOW_PROJECTION_PASS }

/** Whether the frame's local lights take the one-pass projection, whatever the pixels: the frame holds a
 *  local light (the suns head the lights), its light grid was pruned and its one-pass mask is made
 *  (`target.onePass` not false: else each light is projected alone, `perLightPass.ts`). */
export const projectsLocals = (
  lights: readonly PagedShadowProjectionLight[],
  source: PagedShadowProjectionSource,
  target: PagedShadowProjectionTarget,
) =>
  lights.length > 0 &&
  lights[lights.length - 1].type !== 'directional' &&
  !!source.deferredView &&
  !!source.directLights &&
  !!source.tileLights &&
  !!source.gridCells &&
  !!target.lightGrid &&
  !!target.locals &&
  target.onePass !== false

/** The suns' projection of `frame` over `source` into `mask` on `pass`, through the group `held` keeps over `groupLayout`, once
 *  its pipeline `stage` is compiled: the opaque surfaces' (`target.suns`, the strands' shadow `hairShadow` where its cut binds it)
 *  and the nearest translucent layer's (`frontSunProjection.ts`); the words of its tiles into `sunTiles`. */
export function encodeSunsProjection(
  pass: GPUComputePassEncoder,
  stage: ReturnType<typeof sunsPipeline>,
  groupLayout: GPUBindGroupLayout,
  state: PagedShadowProjectionState,
  res: PagedShadowResources,
  frame: PagedShadowProjectionFrame,
  source: PagedShadowProjectionSource,
  held: HeldGroup,
  mask: GPUTextureView,
  sunTiles: GPUBuffer | undefined,
  hairShadow?: GPUTextureView,
) {
  const compiled = stage.get()
  if (!compiled) return
  pass.setPipeline(compiled)
  pass.setBindGroup(
    1,
    passGroupFor(
      frame.device,
      state,
      held,
      groupLayout,
      frame.hizDepth,
      source,
      mask,
      sunExtras(frame.device, res, sunTiles, hairShadow),
    ),
  )
  pass.dispatchWorkgroups(
    pagedShadowProjectionGroups(frame.width),
    pagedShadowProjectionGroups(frame.height),
    1,
  )
}

/** The tiles' words a frame of no penumbra writes, which nothing reads: one tile's. */
const noSunTiles = oncePerDevice((device) =>
  standInBuffer(device, 'pagedShadow.projection.suns.noTiles', 8, GPUBufferUsage.STORAGE),
)

/** The extras of the suns' group: the prefiltered distant shadow, the strands' shadow and the tiles' words. */
function sunExtras(
  device: GPUDevice,
  res: PagedShadowResources,
  sunTiles: GPUBuffer | undefined,
  hairShadow: GPUTextureView | undefined,
) {
  const asked = groupExtras()
  asked.sunTiles = sunTiles ?? noSunTiles(device)
  asked.filterableMerged = res.filterable?.merged
  asked.hairShadow = hairShadow
  return asked
}

/** The extras of the local lights' group: the grid, the capsules' layers and the strands' shadow. */
function localExtras(target: PagedShadowProjectionTarget) {
  const asked = groupExtras()
  asked.lightGrid = target.lightGrid
  asked.capsule = target.capsule
  asked.hairShadow = target.hairShadow
  return asked
}

/**
 * Projects the frame's lights (`writePagedShadowProjectionFrame`, written before), the opaque surfaces over the whole view, in two passes: the suns
 * into `target.suns` (a layer a sun, the share of its shadow at each pixel) and the local lights, in one pass, into `target.locals` (the shares of
 * the lights of the pixel's cell, four bits a light, `maskFormat.ts`). A pass is made where the frame holds a light of its kind; the local lights'
 * over the shadowed lights' grid of `res`, which the marking pruned (`lightGridWgsl.ts`) and the lighting reads too (`pagedMapShadowedLightGrid`).
 * Reads `res.current` (page table, projection data, uniforms) and the pool; call after the frame's paged shadow map render and before
 * `res.swapFrames()`. False, and nothing encoded, while a pipeline it needs compiles.
 */
export function encodeOpaqueShadowProjection(
  steps: ComputeRun,
  res: PagedShadowResources,
  frame: PagedShadowProjectionFrame,
  source: PagedShadowProjectionSource,
  target: PagedShadowProjectionTarget,
) {
  const { device } = frame
  const state = pagedShadowProjectionReserve(device, res)
  const p = pipelinesFor(device, res.layout)
  const pagedShadowGroup = pagedShadowPerFrameSet(
    state.tables,
    res,
    tablesGroup,
    p,
    p.pagedShadowLayout,
  )
  const { suns, sunsLayout, locals } = opaqueProjectionStages(p, frame, source, target)
  // Both asked, whatever the other answers (`stageSwapped`).
  const swapped = stageSwapped(device, suns, frame.gate)
  if (!(stageSwapped(device, locals?.pipeline, frame.gate) && swapped)) return false
  const pass = steps.pass(PROJECTION_PASS)
  pass.setBindGroup(0, pagedShadowGroup)
  if (suns)
    encodeSunsProjection(
      pass,
      suns,
      sunsLayout,
      state,
      res,
      frame,
      source,
      state.suns,
      target.suns,
      target.sunTiles,
      target.hairShadow,
    )
  if (locals) encodeLocalsProjection(pass, locals, state, frame, source, target)
  return true
}

/** The stages the opaque projection of the frame's `lights` runs: the suns' where the frame holds one, with the strands' shadow in its group
 *  where `target` binds it (`sunsLayout`), and the local lights' where they are projected in one pass (`projectsLocals`). */
function opaqueProjectionStages(
  p: Pipelines,
  { lights, trace = PAGED_SHADOW_DEFAULT_SHADOWS }: PagedShadowProjectionFrame,
  source: PagedShadowProjectionSource,
  target: PagedShadowProjectionTarget,
) {
  const suns = sunCount(lights) > 0
  const projected = projectsLocals(lights, source, target)
  // Both pipelines or neither: the caller keeps the projection as drawn once it ran.
  const hair = !!target.hairShadow
  const sunsHair = suns && hair ? sunsHairPass(p) : undefined
  return {
    suns: suns
      ? sunsHair
        ? sunsHair.pipeline
        : opaqueSunsPipeline(p, trace.shadowRayCountDirectional, firstPersonSuns(lights))
      : undefined,
    sunsLayout: sunsHair?.groupLayout ?? p.sunsLayout,
    locals: projected
      ? localsPipeline(p, target.localFormat, 'gbuffer', !!target.capsule, hair)
      : undefined,
  }
}

/** The local lights' projection of `frame` over `source` into `target.locals` on `pass`, once the pipeline of `locals` is
 *  compiled: over the shadowed lights' grid, the capsules' layers and the strands' shadow `target` binds (`localExtras`). */
function encodeLocalsProjection(
  pass: GPUComputePassEncoder,
  locals: LocalsPass,
  state: PagedShadowProjectionState,
  frame: PagedShadowProjectionFrame,
  source: PagedShadowProjectionSource,
  target: PagedShadowProjectionTarget,
) {
  const compiled = locals.pipeline.get()
  if (!compiled) return
  pass.setBindGroup(
    1,
    passGroupFor(
      frame.device,
      state,
      state.locals,
      locals.groupLayout,
      frame.hizDepth,
      source,
      target.locals!,
      localExtras(target),
    ),
  )
  pass.setPipeline(compiled)
  pass.dispatchWorkgroups(
    pagedShadowProjectionGroups(frame.width),
    pagedShadowProjectionGroups(frame.height),
    1,
  )
}
