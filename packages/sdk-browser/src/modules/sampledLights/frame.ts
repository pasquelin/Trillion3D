import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProbeVectors } from '../../lighting/bounce/screen/vectorSource.ts'
import { previousViewProjectionOf } from '../../frame/backend/state/previousCamera.ts'
import { reflectionGroup, reflectionLightView } from '../../lighting/rays/view/group.ts'
import { skyLightReadOf } from '../../frame/render/skyLightState.ts'
import { planMapSettings } from '../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { readClosureSetting } from '../../../../sdk-core/src/contracts/closureOptions.ts'
import { readRectLightAtlasSetting } from '../../../../sdk-core/src/contracts/rectLightAtlasOptions.ts'
import { surfaceFieldOf } from '../../lighting/surfaceAtlas/frame.ts'
import { blueNoiseNow } from '../../gpu/noise/blueNoiseTextures.ts'
import { CUTS, FULL_CONTRACT, type ContractKey } from '../../lighting/deferred/contractCuts.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import { createLightPower, type LightPowerImage } from './lightPower.ts'
import { createPreviousRanks } from './previousRanks.ts'
import { lightPatternResources } from '../lightPatterns/engine.ts'
import {
  createSampledLights,
  type SampledLightsInputs,
  type SampledSamples,
} from './sampledLights.ts'
import type { HairVoxelSet, HairVoxelSettings } from '../hair/view/engine.ts'
import { followSampledLights, marksPagesFromSamples } from './sampledRead.ts'
import type { SampledLightsSettings } from '../../lighting/lightSampling/parameters.ts'
import {
  earlyFrontFrame,
  holdEarlySamples,
  holdFrontPacked,
  holdLit,
  sampledMarkingSamples,
} from './sampledOutputs.ts'
import { frontStamp } from '../../lighting/reflections/frontLayer.ts'
import type { FrontTiles } from '../../lighting/reflections/frontTiles.ts'
import {
  findRecord,
  partOf,
  releasePart,
  releaseSampledViewsOf,
  viewRecord,
  type SampledLayer,
  type SampledView,
} from './release.ts'
import { idleTooLong } from '../../gpu/core/idleKeep.ts'
import { queueSubmits } from '../../gpu/core/sessionHandle.ts'
import { FRONT_MARK } from '../../lighting/lightSampling/frontMark.ts'
import { readsSpatialDebug, visualizeViewOf } from './debug/modes.ts'
import { complexityRequest } from './debug/complexity/view.ts'
import { debugPixelsTexture, rememberSampled } from './debug/state.ts'

/**
 * The cuts the sampling's programs are made for: the lit image's (`CUTS`), the sampled ones apart (the programs that sample and shade light no light by the way they are lit).
 * `volumeShadow` is not read either: the sampled lighting reads no volume shadow, so the key keeps it false.
 */
const CUT_FIELDS = [
  'narrow',
  ...CUTS.filter((cut) => cut !== 'sampled' && cut !== 'sampledSun' && cut !== 'volumeShadow'),
] as const

/** A layer's key, made with its record (`heldOf`) and written again at each of its asks (`keyOf`). */
const layerKey = (): ContractKey => ({ ...FULL_CONTRACT, sampled: false, sampledSun: false })

/** The frame's key written into the layer's `key`: every cut the lit image's resources name, the missing ones taken as the program with every code path (a cut the contract leaves out, `captureless`, keeps its code: false). */
const keyOf = (direct: DirectLightResources, key: ContractKey): ContractKey => {
  Object.assign(key, FULL_CONTRACT)
  key.sampled = false
  key.sampledSun = false
  for (let at = 0; at < CUT_FIELDS.length; at++) {
    const cut = CUT_FIELDS[at]!
    key[cut] = direct[cut] ?? key[cut] ?? false
  }
  return key
}

const kits = new WeakMap<GPUDevice, ReturnType<typeof createSampledLights>>()

/** The sampled lighting of a device, made at its first image. */
function kitOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let kit = kits.get(device)
  if (!kit) {
    kit = createSampledLights(device, (error) =>
      rt.diag.diagnosticFailure('sampled-lights-program-failed', error),
    )
    kits.set(device, kit)
  }
  return kit
}

/** What the lit image binds that the sampling reads too, into `inputs`: each the lighting's stand-in
 *  where the image binds none. */
function litBindings(
  inputs: SampledLightsInputs,
  direct: DirectLightResources,
  placeholders: NonNullable<WebgpuPagesRuntime['gpu']['deferred']>['placeholders'],
) {
  inputs.tiles = direct.tiles ?? placeholders.tiles
  inputs.sunRanks = direct.sunRanks ?? placeholders.sunRanks
  inputs.toonTables = direct.toonTables ?? placeholders.toonTables
  inputs.lightPattern = direct.lightPattern ?? placeholders.lightPattern
  inputs.lightProfile = direct.lightProfile ?? placeholders.lightProfile
}

/**
 * Encodes the first lot of the sampled lighting for the image about to be lit (`createSampledLights`): the tiles of its surfaces by mode, the
 * lights drawn for each downsampled pixel, the hash of the lights each tile saw. Nothing while the view does not light with it, or while the
 * frame lacks the resources (the device, the surfaces, the depth, the lights, the blue noise) or a pipeline compiles. Returns the samples the
 * later passes trace and shade. `direct` is what the lit image binds (`directLightResources`), resolved before `deferred.bind`, which
 * follows the `litPass` point (`imageSampledCuts`).
 */
function sampledInputs(
  rt: WebgpuPagesRuntime,
  direct: DirectLightResources,
  values: SampledLightsSettings,
  target?: FrontTarget['target'],
): SampledLightsInputs | undefined {
  const { device, surfaces, deferred, depthView } = rt.gpu
  if (!device || !surfaces || !deferred || !depthView || !direct.lights) return undefined
  const noise = blueNoiseNow(device)
  const power = powerOf(rt)
  if (!noise || !power) return undefined
  const width = rt.gpu.targetSize[0],
    height = rt.gpu.targetSize[1]
  const { placeholders } = deferred
  // Each layer's inputs one record of the runtime, written again at each image: the layer's passes read it before the next ask.
  const held = heldOf(rt)
  const inputs = target ? held.front : held.surface
  const key = keyOf(direct, inputs.key)
  inputs.surface = target?.surface ?? surfaces
  inputs.depth = target?.depth ?? depthView
  inputs.frontTiles = target?.tiles
  inputs.view = deferred.uniform
  inputs.lights = direct.lights
  litBindings(inputs, direct, placeholders)
  inputs.texturedRects = readRectLightAtlasSetting(rt, 'sampledLightsTexturedRectLights')
  inputs.noise = noise.view
  inputs.reflection = reflectionOf(rt)
  inputs.pagedShadow = direct.pagedShadow
  inputs.image = rt.run.viewFrames
  inputs.gate = rt.run.gate
  // The kind of the maps the frame draws (`planMapSettings`: a set held for a move keeps its own).
  inputs.classicShadows = !planMapSettings(rt).shadows.shadowVirtualEnable
  inputs.field = surfaceFieldOf(rt, device)
  // The nearest translucent layer has no motion vectors: it is reprojected by the camera's motion alone.
  inputs.vectors = target ? undefined : viewProbeVectors(rt)
  inputs.previousViewProjection = previousViewProjectionOf(rt)
  inputs.stochasticClosures =
    key.closures === true && readClosureSetting(rt, 'stochasticClosureLighting')
  inputs.settings = values
  inputs.input = target ? 'frontTranslucency' : 'surface'
  inputs.width = width
  inputs.height = height
  inputs.frame = noiseFrame(rt)
  inputs.lightCount = sampledLightSlots(rt)
  inputs.liveLights = rt.lights.store.count + rt.lights.store.simple.count
  inputs.power = power
  inputs.hairVoxels = hairVoxelsOf(rt, values)
  inputs.debugPixels = target ? undefined : debugPixelsOf(rt, device, values, width, height)
  // The light complexity view replays the weighing of the pixel under the cursor and costs every pixel, while it shows this input.
  inputs.complexity = complexityRequest(rt, device, values, target ? 'front' : 'surface')
  return inputs
}

/** What a runtime's images hand the sampled lighting, written again at each image: the surfaces'
 *  inputs and the nearest translucent layer's (`sampledInputs`), the layer as it reads it
 *  (`frontTarget`), the light power's (`encodeLightPower`), the strands' voxels (`hairVoxelsOf`).
 *  The runtime's own, so a closed session's resources go with it. */
interface HeldInputs {
  readonly surface: SampledLightsInputs
  readonly front: SampledLightsInputs
  readonly power: LightPowerImage
  readonly layer: FrontTarget
  readonly hair: { set: HairVoxelSet; settings: HairVoxelSettings }
}
const heldInputs = new WeakMap<WebgpuPagesRuntime, HeldInputs>()

function heldOf(rt: WebgpuPagesRuntime): HeldInputs {
  let held = heldInputs.get(rt)
  if (held) return held
  const layer = {
    stores: [undefined, undefined] as unknown as [GPUTextureView, GPUTextureView],
  } as FrontTarget
  const views = () => layer.opaque.views()
  const stores = () => layer.stores
  layer.target = {
    depth: undefined as unknown as GPUTextureView,
    surface: {
      stores,
      views,
      subsurfaceView: undefined as unknown as GPUTextureView,
      lobesView: undefined as unknown as GPUTextureView,
    },
  }
  // Each layer its own key: a layer's passes, and what they keep of it, never read the other's.
  held = {
    surface: { key: layerKey() } as SampledLightsInputs,
    front: { key: layerKey() } as SampledLightsInputs,
    power: {} as LightPowerImage,
    layer,
    hair: {} as HeldInputs['hair'],
  }
  heldInputs.set(rt, held)
  return held
}

/** @internal The records `rt`'s images hand the sampled lighting, made at its first ask. */
export const sampledInputsOf = (rt: WebgpuPagesRuntime) => heldOf(rt)

/** The records `rt`'s images handed the sampled lighting forgotten — both layers' inputs, the front
 *  layer as it reads it, the power's image and the strands' voxels, each naming the last image's
 *  textures and buffers —: the module's stop (`releaseSampledLights`). Whether it held them. */
export const forgetSampledInputs = (rt: WebgpuPagesRuntime) => heldInputs.delete(rt)

/** The traced reflections' group the sampling's rays read, where the image traces them. */
function reflectionOf(rt: WebgpuPagesRuntime) {
  const hizDepth = rt.vis.gpuHiz?.depth()
  const lightView = reflectionLightView(rt)
  return rt.gpu.reflection && hizDepth && lightView
    ? reflectionGroup(rt.gpu.reflection, hizDepth, lightView, skyLightReadOf(rt))
    : undefined
}

/** The texture the spatial filter writes what the denoiser's debug views read into, while one is
 *  shown; the surfaces' input alone. */
const debugPixelsOf = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  values: SampledLightsSettings,
  width: number,
  height: number,
) =>
  readsSpatialDebug(visualizeViewOf(values, rt.run.diagnostic))
    ? debugPixelsTexture(rt, device, width, height)
    : undefined

/** The ranks of the lights the per-light arrays of the sampling are sized for: the scene's, then the room of the simple lights (their capacity, so that a list that changes at every image does not rebuild them). */
const sampledLightSlots = (rt: WebgpuPagesRuntime) =>
  rt.lights.store.count + rt.lights.store.simple.capacity

/** The strands' voxels the surfaces' rays are marched through (`sampledLightsHairVoxelTraces`), none where the view holds no hair or no volume of it. */
export function hairVoxelsOf(rt: WebgpuPagesRuntime, values: SampledLightsSettings) {
  const hair = rt.gpu.hair
  const set = hair?.voxel.encoded
  const settings = hair?.inputs.voxel
  if (!values.sampledLightsHairVoxelTraces || !hair?.visible || !set || !settings) return undefined
  // The runtime's one record, written again at each ask.
  const voxels = heldOf(rt).hair
  voxels.set = set
  voxels.settings = settings
  return voxels
}

/** The sampled lighting of the nearest translucent layer, a device's own (its histories are the layer's). */
const frontKits = new WeakMap<GPUDevice, ReturnType<typeof createSampledLights>>()

/** The nearest translucent layer as the sampled lighting reads it (`frontTarget`): the layer, its surface, the opaque surfaces whose views it shares, its colours and words, and what the passes read. */
interface FrontTarget {
  front: NonNullable<NonNullable<WebgpuPagesRuntime['gpu']['reflection']>['front']>
  surface: NonNullable<FrontTarget['front']['surface']>
  opaque: NonNullable<WebgpuPagesRuntime['gpu']['surfaces']>
  readonly stores: [GPUTextureView, GPUTextureView]
  target: {
    depth: GPUTextureView
    tiles?: FrontTiles
    readonly surface: {
      stores(): readonly [GPUTextureView, GPUTextureView]
      views(): readonly GPUTextureView[]
      subsurfaceView: GPUTextureView
      lobesView: GPUTextureView
    }
  }
}

/** The layer as the sampled lighting reads it, where the front pass wrote it this image as a surface (`FrontLayer.surfaceFrom`): the runtime's one record, written again at each ask. */
function frontTarget(rt: WebgpuPagesRuntime): FrontTarget | undefined {
  const front = rt.gpu.reflection?.front
  const surface = front?.surface
  const opaque = rt.gpu.surfaces
  if (!front || !surface || !opaque || front.surfaced !== frontStamp(rt.run.frame)) return undefined
  const layer = heldOf(rt).layer
  layer.front = front
  layer.surface = surface
  layer.opaque = opaque
  layer.stores[0] = surface.coloursView
  layer.stores[1] = surface.wordsView
  layer.target.depth = front.views.depth
  layer.target.tiles = front.tiles
  layer.target.surface.subsurfaceView = opaque.subsurfaceView
  layer.target.surface.lobesView = front.views.lobes
  return layer
}

/** The layer's own kit, made at its first image. */
function frontKitOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let kit = frontKits.get(device)
  if (!kit)
    frontKits.set(
      device,
      (kit = createSampledLights(
        device,
        (error) => rt.diag.diagnosticFailure('sampled-lights-program-failed', error),
        true,
      )),
    )
  return kit
}

/** The kit of a layer (the surfaces' or the nearest translucent layer's) and the view's state in it, made at the view's first image and freed with its record. */
function kitStateOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layer: 'surface' | 'front',
): SampledLayer {
  const record = viewRecord(rt.gpu, device)
  if (layer === 'front') record.frontUsed = rt.run.frame
  // Held, nothing is made: the maker and its free are made only with the part.
  return (
    record[layer] ??
    partOf(
      record,
      layer,
      () => {
        const kit = layer === 'front' ? frontKitOf(rt, device) : kitOf(rt, device)
        return { kit, state: kit.newState() }
      },
      releaseLayer,
    )
  )
}

/** A layer's state given back to its kit (`partOf`'s free). */
const releaseLayer = ({ kit, state }: SampledLayer) => kit.release(state)

/**
 * The samples phase of the sampled lighting, encoded BEFORE the shadow maps are marked and drawn (`encodeDirectLights`), where the samples mark the pages of the maps of
 * the lights they drew (`marksPagesFromSamples`); nothing otherwise, and the whole of the lighting is then encoded in the lit image (`encodeSampledLights`). The nearest
 * translucent layer's samples too, where the front pass wrote the layer before the marking (`drawsFrontBeforeSampledMarking`).
 */
export function encodeSampledSamples(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  direct: DirectLightResources,
) {
  const values = followSampledLights(rt)
  if (!marksPagesFromSamples(values)) return
  const inputs = sampledInputs(rt, direct, values)
  // Inputs made, the runtime holds a device.
  if (inputs) {
    const { kit, state } = kitStateOf(rt, rt.gpu.device!, 'surface')
    const samples = kit.encode(state, encoder, inputs, 'samples')
    if (samples) holdEarlySamples(rt, 'surface', inputs.frame, samples)
  }
  const layer = values.sampledLightsFrontLayer && frontTarget(rt)
  const front = layer && sampledInputs(rt, direct, values, layer.target)
  if (!front) return
  const { kit, state } = kitStateOf(rt, rt.gpu.device!, 'front')
  const samples = kit.encode(state, encoder, front, 'samples')
  if (samples) holdEarlySamples(rt, 'front', front.frame, samples)
}

/**
 * Encodes the passes of the sampled lighting still to encode for the image about to be lit: all of them, or, the samples phase having been encoded before the shadow maps
 * (`encodeSampledSamples`), the traces' and the hash. Nothing while the view does not light with it, or while the frame lacks the resources (the device, the surfaces, the depth,
 * the lights, the blue noise) or a pipeline compiles, nor while the lights are off (`lampsOn`). Returns the samples the later passes shade. `direct` is what the lit image binds (`directLightResources`).
 */
export function encodeSampledLights(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  direct: DirectLightResources,
): SampledSamples | undefined {
  const values = followSampledLights(rt)
  direct.sampledLight = undefined
  if (rt.gpu.device) tickKits(rt, rt.gpu.device)
  // The lights off (`lampsOn`): none to sample, what it holds let go as with its setting off.
  if (!values.sampledLights || !rt.lights.lampsOn) {
    holdLit(rt, undefined)
    if (rt.gpu.device) releaseKitStates(rt.gpu, rt.gpu.device, rt.run.frame)
    return undefined
  }
  if (rt.gpu.device) {
    const record = findRecord(rt.gpu, rt.gpu.device)
    if (record) record.litAt = rt.run.frame
    releaseIdleFront(rt, rt.gpu.device)
  }
  const inputs = sampledInputs(rt, direct, values)
  const done = sampledMarkingSamples(rt)
  const kitState = inputs && kitStateOf(rt, rt.gpu.device!, 'surface')
  const result =
    inputs && kitState?.kit.encode(kitState.state, encoder, inputs, done ? 'traces' : 'all')
  holdLit(rt, !!result)
  direct.sampledLight = result?.composite
  // What the row fills the next resolve of the lit resources with (`passSlot.resources`).
  const record = rt.gpu.device && findRecord(rt.gpu, rt.gpu.device)
  if (record) record.light = result?.composite
  if (result) rememberSampled(rt, rt.run.frame, result)
  return result
}

/**
 * Encodes the sampled lighting of the nearest translucent layer (`sampledLightsFrontLayer`), after the transparents' front pass wrote the layer as a surface (`FrontLayer.surfaceFrom`):
 * the layer's colour, normal, flags and depth lit as the opaque surfaces are, its own histories. Nothing while the layer is not lit by it, or the pass did not write the layer this image.
 * The layer's light is left where the blend's fragments read it (`frontLightWgsl.ts`), with a mark that says what it holds: no diffuse light where the layer keeps the specular light alone
 * (the translucent light volume's diffuse light is then added), no sun where the directional lights do not join the sampling (the forward loop lights the layer with them).
 */
export function encodeSampledFront(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  direct: DirectLightResources,
) {
  const values = followSampledLights(rt)
  const layer = values.sampledLights && values.sampledLightsFrontLayer && frontTarget(rt)
  if (!layer) return
  const inputs = sampledInputs(rt, direct, values, layer.target)
  if (!inputs) return
  const { kit, state } = kitStateOf(rt, rt.gpu.device!, 'front')
  const result = kit.encode(
    state,
    encoder,
    inputs,
    earlyFrontFrame(rt) === inputs.frame ? 'traces' : 'all',
  )
  const mark =
    FRONT_MARK.lit +
    (values.sampledLightsFrontLayerSpecularOnly ? FRONT_MARK.specularOnly : 0) +
    (values.sampledLightsDirectional ? 0 : FRONT_MARK.sunsApart)
  // The layer's light goes where the blend's fragments read it (`frontLightWgsl.ts`): its band of the front's traced radiance (`growFrontBands`).
  const packed =
    !!result &&
    kit.packFrontLight(
      state,
      encoder,
      result.composite,
      layer.surface.wordsView,
      layer.front.views.traced,
      rt.gpu.targetSize,
      inputs.gate,
      mark,
    )
  // Where it packed none (a kernel compiling, the layer not lit), the blend walks the layer's lights
  // (`frontLightPacked`), never reading the light the last pack left marked lit.
  if (packed) holdFrontPacked(rt, rt.run.frame)
}

/** A view's light power and previous ranks, made at its first ask and freed with its record. */
function powerPartOf(rt: WebgpuPagesRuntime, device: GPUDevice, record: SampledView) {
  return (
    record.power ??
    partOf(
      record,
      'power',
      () => ({
        power: createLightPower(device, (error) =>
          rt.diag.diagnosticFailure('sampled-lights-program-failed', error),
        ),
        ranks: createPreviousRanks(device),
      }),
      disposePower,
    )
  )
}

/** A view's light power and previous ranks given back (`partOf`'s free). */
const disposePower = (held: NonNullable<SampledView['power']>) => {
  held.power.dispose()
  held.ranks.dispose()
}

/** Whether anything reads the ranks the lights had in the image before: a guide by history of the surfaces, of the fog volume or of the translucent light volume. */
const readsRanks = (values: SampledLightsSettings) =>
  values.sampledLightsGuideByHistory ||
  values.sampledLightsVolumeGuideByHistory ||
  values.sampledLightsTranslucentLightVolumeGuideByHistory

/**
 * Measures the change of each light's power since the image before, once an image, before anything that samples the lights reads it (the surfaces' draw, the volume's): the ratios are
 * then this image's. Nothing while the sampled lighting is off, the lights are off (`lampsOn`) or the pass compiles.
 */
export function encodeLightPower(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  eye: ArrayLike<number>,
  pre: { now: number; exposure: number },
) {
  const values = followSampledLights(rt)
  const { device, deferred } = rt.gpu
  const buffer = rt.lights.buffer
  if (!values.sampledLights || !rt.lights.lampsOn || !device || !deferred || !buffer) return
  const record = viewRecord(rt.gpu, device)
  const held = powerPartOf(rt, device, record)
  const input = heldOf(rt).power
  // The histories follow the view's own frames (`run.viewFrames`): one another view drew between two of them leaves them whole.
  const image = rt.run.viewFrames
  input.previous = held.ranks.encode(rt.lights.store, image, readsRanks(values))
  input.image = image
  input.lights = buffer
  input.lightCount = sampledLightSlots(rt)
  input.lightPattern =
    lightPatternResources(rt, 'lightPatternDeferred') ?? deferred.placeholders.lightPattern
  input.eye = eye
  input.preExposure = pre.now
  input.exposure = pre.exposure
  input.measured = values.sampledLightsPowerDelta
  input.lightPatterns = values.sampledLightsPowerDeltaLightPatterns
  input.gate = rt.run.gate
  const ratios = held.power.encode(encoder, input)
  // The record's ratios are written in place: none is this image's where the pass made none.
  if (!ratios) {
    if (record.ratios) record.ratios.image = -1
  } else if (record.ratios) {
    record.ratios.image = rt.run.frame
    record.ratios.buffer = ratios
  } else record.ratios = { image: rt.run.frame, buffer: ratios }
}

/** The ratios of this image's lights' power, none before they are measured. */
export const powerOf = (rt: WebgpuPagesRuntime) => {
  const { device } = rt.gpu
  const held = device ? findRecord(rt.gpu, device)?.ratios : undefined
  return held && held.image === rt.run.frame ? held.buffer : undefined
}

/** The submit count each device had when its kits last counted an image. */
const countedSubmits = new WeakMap<GPUDevice, number>()

/**
 * Counts the image in its device's kits (once, whatever the number of views or runtimes), which let go of the sampling families nobody asks for any more (the sampled lighting turned
 * off included). An image is counted where the device's queue has taken a submit since the last count; a device that counts no submit is counted by the runtime's frame number.
 */
function tickKits(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const stamp = queueSubmits(device) ?? rt.run.frame
  if (countedSubmits.get(device) === stamp) return
  countedSubmits.set(device, stamp)
  kits.get(device)?.tick()
  frontKits.get(device)?.tick()
}

/**
 * Frees the kit state a view kept (resources, groups, family) once the sampled lighting is off for it: the view-sized textures and guides are not held for a lighting that does not run.
 * The light power and the volumes follow after the same idle window, so a short toggle remakes nothing.
 */
function releaseKitStates(gpu: { viewKey?: object }, device: GPUDevice, frame: number) {
  const record = findRecord(gpu, device)
  if (!record) return
  releasePart(record, 'surface')
  releasePart(record, 'front')
  record.light = undefined
  record.litAt ??= frame
  if (!idleTooLong(frame, record.litAt)) return
  releasePart(record, 'power')
  releasePart(record, 'volumes')
}

/** Frees the nearest translucent layer's state of a view that has not lit the layer for a while (the layer off, or no layer written): its view-sized textures are not kept for a lighting that does not run. */
function releaseIdleFront(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const record = findRecord(rt.gpu, device)
  if (
    record?.front &&
    record.frontUsed !== undefined &&
    idleTooLong(rt.run.frame, record.frontUsed)
  )
    releasePart(record, 'front')
}

/** Frees the sampled lighting of a device (the module's stop, a session's close): what its views
 *  kept, then its kits, each resource an image being encoded may name retired. Whether it held any. */
export function disposeSampledLights(device: GPUDevice) {
  const held = releaseSampledViewsOf(device) || kits.has(device) || frontKits.has(device)
  kits.get(device)?.dispose()
  kits.delete(device)
  frontKits.get(device)?.dispose()
  frontKits.delete(device)
  return held
}
