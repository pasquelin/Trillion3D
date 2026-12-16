import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { ensureSet, type HeldSet } from '../../gpu/core/heldTextures.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import type { ResourceAllocator } from '../../gpu/core/resourceAllocator.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import { writeChanged } from '../../gpu/core/writeChanged.ts'
import { arrayView } from '../../gpu/core/textureViews.ts'
import { noiseViewOn } from '../../gpu/noise/blueNoiseTextures.ts'
import { preparedComputePipeline } from '../../lighting/deferred/fullscreen.ts'
import { frameLights } from '../../lighting/shadows/pagedShadow/frame/pagedShadowCastingLights.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import type { HairViewGpu } from './viewGpu.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import {
  blankStrandLight,
  deepShadowLayerDepths,
  drawsDeepShadow,
  strandLightOf,
} from './deepShadowMath.ts'
import { deepShadowOffset } from './deepShadowPass.ts'
import {
  HAIR_SURFACE_KIND,
  HAIR_SURFACE_LIGHT_WORDS,
  HAIR_SURFACE_PARAM_WORDS,
  HAIR_SURFACE_SHADOW_BINDINGS as B,
  HAIR_SURFACE_SHADOW_ENTRY,
  HAIR_SURFACE_SHADOW_FORMAT,
  hairSurfaceShadowWgsl,
} from './surfaceShadowWgsl.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'

const GROUP = 8
/** Room for one element of the largest buffer a program of the pass reads (a deep shadow's view: 160 bytes). */
const BLANK_WORDS = 64
const PASS = `${HAIR_STRANDS_PASS_PREFIX}shadow on the surfaces`
const PASS_DESCRIPTOR: GPUComputePassDescriptor = { label: PASS }

/** The layers of the strands' shadow on the surfaces, a layer a light, and the records of the lights. */
function allocateSurfaceShadow(
  allocator: ResourceAllocator,
  width: number,
  height: number,
  layers: number,
) {
  return {
    layers: allocator.image(
      'shadow on the surfaces',
      [width, height, layers],
      HAIR_SURFACE_SHADOW_FORMAT,
      {
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      },
    ),
    params: allocator.buffer(
      'shadow on the surfaces parameters',
      HAIR_SURFACE_PARAM_WORDS,
      'uniform',
    ),
    lights: allocator.buffer(
      'shadow on the surfaces lights',
      layers * HAIR_SURFACE_LIGHT_WORDS,
      'storage',
    ),
    // Stand in for the volume's parameters and the deep shadows' buffers of a frame that has none: no light of that kind reads them.
    blankUniform: allocator.buffer(
      'shadow on the surfaces blank parameters',
      BLANK_WORDS,
      'uniform',
    ),
    blankStorage: allocator.buffer('shadow on the surfaces blank buffer', BLANK_WORDS, 'storage'),
  }
}

interface SurfaceShadowExtra {
  readonly view: GPUTextureView
  readonly capacity: number
  readonly words: ReturnType<typeof wordViews>
  readonly lightWords: ReturnType<typeof wordViews>
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  group?: GPUBindGroup
}

/** The strands' shadow on the surfaces of a view, kept with it (`HairViewGpu.surfaceShadow`) and grown only. */
export type HairSurfaceShadow = ReturnType<typeof allocateSurfaceShadow> &
  SurfaceShadowExtra &
  HeldSet

const pipelines = new WeakMap<GPUDevice, ReturnType<typeof preparedComputePipeline>>()

function pipelineOf(device: GPUDevice) {
  let pipeline = pipelines.get(device)
  if (!pipeline) {
    const module = device.createShaderModule({ label: PASS, code: hairSurfaceShadowWgsl })
    pipelines.set(
      device,
      (pipeline = preparedComputeStage(
        device,
        'auto',
        module,
        HAIR_SURFACE_SHADOW_ENTRY,
        undefined,
        PASS,
      )),
    )
  }
  return pipeline
}

/** Whether `held` holds `count` lights at `width` by `height`, compared in place: what a set made for that key holds too. */
const surfaceShadowFits = (held: HairSurfaceShadow, width: number, height: number, count: number) =>
  held.layers.width === width && held.layers.height === height && held.capacity >= count

/** @internal The view's set of layers for `count` lights at `width` by `height`: the one it holds where it fits — compared in place, its
 *  making not asked (`makeSurfaceShadowSet`) —, else made; none where the device has no room, the view then holding none: the set
 *  it held was given back. */
export function ensureSurfaceShadowSet(
  view: HairViewGpu,
  device: GPUDevice,
  width: number,
  height: number,
  count: number,
) {
  const held = view.surfaceShadow
  return held && surfaceShadowFits(held, width, height, count)
    ? held
    : makeSurfaceShadowSet(view, device, width, height, count)
}

/** The set `ensureSurfaceShadowSet` makes. A function of its own: the closures that make it read the arguments, which would put
 *  them in a context every call made, the call that finds its set held too. Its key is the size and the room it is made for: a held
 *  set of the same key fits the lights (`surfaceShadowFits`, its room counted from them), so one the fit refused has another key,
 *  and the making asks no fit again. */
function makeSurfaceShadowSet(
  view: HairViewGpu,
  device: GPUDevice,
  width: number,
  height: number,
  count: number,
) {
  const capacity = Math.max(2, ceilDiv(count, 4) * 4)
  const made = ensureSet<ReturnType<typeof allocateSurfaceShadow>, SurfaceShadowExtra>(
    view.surfaceShadow,
    device,
    {
      key: [width, height, capacity],
      what: 'the shadow of the hair strands on the surfaces',
      label: PASS,
    },
    (allocator) => allocateSurfaceShadow(allocator, width, height, capacity),
    (resources) => ({
      view: arrayView(resources.layers),
      capacity,
      words: wordViews(new ArrayBuffer(HAIR_SURFACE_PARAM_WORDS * 4)),
      lightWords: wordViews(new ArrayBuffer(capacity * HAIR_SURFACE_LIGHT_WORDS * 4)),
      identity: createWebgpuBindIdentity(),
    }),
  )
  return (view.surfaceShadow = made.resources)
}

/** @internal For each slot of the light store, the image's entry of its light, -1 where it has none, and the light's place among those
 *  that draw a deep shadow, -1 where it draws none (`placeLights`): one walk of the image's lights, where a walk per projected
 *  light found its light and a second counted its place. Made again only where the store grows. */
export const placedLights = { entry: new Int32Array(0), deep: new Int32Array(0) }

/** @internal Fills `placedLights` for the image's lights `entries`, the deep shadows' places counted in their order
 *  (`deepShadowLights`). */
export function placeLights(
  store: Pick<WebgpuPagesRuntime['lights']['store'], 'count' | 'slotOf'>,
  entries: readonly { readonly light: SceneLight }[],
) {
  const placed = placedLights
  if (placed.entry.length < store.count) {
    placed.entry = new Int32Array(store.count)
    placed.deep = new Int32Array(store.count)
  }
  placed.entry.fill(-1)
  let deep = 0
  for (let at = 0; at < entries.length; at++) {
    const light = entries[at]!.light
    const place = drawsDeepShadow(light) ? deep++ : -1
    const slot = store.slotOf(light.id)
    if (slot < 0 || slot >= placed.entry.length) continue
    placed.entry[slot] = at
    placed.deep[slot] = place
  }
}

/** A light as the strands read it, written in place for each light of an image (`writeLightRecords`). */
const strandLight = blankStrandLight()

/** The record of each light: how the strands shade the surfaces for it, and where it stands. */
function writeLightRecords(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  view: HairViewGpu,
  set: HairSurfaceShadow,
  cam: EngineCamera,
  lightIds: readonly string[],
  count: number,
) {
  const settings = view.inputs.voxel
  const deepSettings = view.inputs.deepShadow?.settings
  const shadows = view.deepShadows
  const voxels = view.voxel.encoded
  const entries = frameLights(rt, 'plan', cam)
  const { store } = rt.lights
  placeLights(store, entries)
  const placed = placedLights
  const { u, f } = set.lightWords
  u.fill(0)
  for (let k = 0; k < count; k++) {
    const slot = store.slotOf(lightIds[k]!)
    const entry = slot < 0 || slot >= placed.entry.length ? -1 : placed.entry[slot]!
    const source = entry < 0 ? undefined : entries[entry]!.light
    const strand =
      source && source.castsShadow ? strandLightOf(source, cam.eye, strandLight) : undefined
    if (!strand) continue
    const at = k * HAIR_SURFACE_LIGHT_WORDS
    const index = placed.deep[slot]!
    const deepOffset = index < 0 ? undefined : deepShadowOffset(shadows, index)
    f[at] = strand.vector[0]
    f[at + 1] = strand.vector[1]
    f[at + 2] = strand.vector[2]
    f[at + 3] = strand.directional ? 0 : 1
    deepShadowLayerDepths(strand.layerDistribution, f, at + 4)
    f[at + 15] = 1
    f[at + 16] = strand.range
    if (deepOffset !== undefined && shadows && deepSettings) {
      u[at + 8] = HAIR_SURFACE_KIND.deep
      u[at + 9] = deepOffset / 4
      u[at + 10] = view.inputs.surfaceShadow?.kernelType ?? 0
      u[at + 11] = shadows.set.resolution
      f[at + 12] = deepSettings.depthBiasScale
      f[at + 13] = deepSettings.densityScale
      f[at + 14] = deepSettings.kernelAperture
    } else if (voxels && settings) {
      u[at + 8] = HAIR_SURFACE_KIND.voxel
    }
  }
  writeChanged(device, set.lights, u, 0, count * HAIR_SURFACE_LIGHT_WORDS)
}

/** The parameters of the pass. */
function writeParams(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  view: HairViewGpu,
  set: HairSurfaceShadow,
  count: number,
) {
  const settings = view.inputs.voxel
  const params = set.words
  params.u[0] = count
  params.u[1] = lightingPhase(rt)
  params.u[2] = settings?.jitterMode ?? 0
  params.u[3] = view.inputs.surfaceShadow?.randomType ?? 0
  params.f[4] = settings?.densityScaleShadow ?? 0
  params.f[5] = settings?.depthBiasScaleShadow ?? 0
  params.f[6] = settings?.steppingScaleShadow ?? 1
  writeChanged(device, set.params, params.u, 0, HAIR_SURFACE_PARAM_WORDS)
}

/** The bind group of the pass, kept while the resources it names stay. A volume or deep shadows the frame has not made are stood in for by blank buffers: no light of the kind reads them. */
function bindSurfaceShadow(
  device: GPUDevice,
  view: HairViewGpu,
  set: HairSurfaceShadow,
  pipeline: GPUComputePipeline,
  depth: GPUTextureView,
  normals: GPUTextureView,
) {
  const voxels = view.voxel.encoded
  const shadows = view.deepShadows
  const targets = view.record!.targets
  const { next } = set.identity
  next[0] = pipeline
  next[1] = depth
  next[2] = targets.hairOnlyDepthView
  next[3] = targets.coverageView
  next[4] = voxels
  next[5] = shadows?.set
  next[6] = view.viewBlock.buffer
  next[7] = normals
  if (!set.identity.moved() && set.group) return set.group
  const blank = { buffer: set.blankStorage }
  return (set.group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      ...sequentialEntries(
        [
          { buffer: set.params },
          { buffer: set.lights },
          { buffer: view.viewBlock.buffer },
          depth,
          targets.hairOnlyDepthView,
          targets.coverageView,
        ],
        B.params,
      ),
      {
        binding: B.voxelParams,
        resource: voxels ? { buffer: voxels.paramsBuffer } : { buffer: set.blankUniform },
      },
      { binding: B.voxelNodes, resource: voxels ? { buffer: voxels.nodes } : blank },
      { binding: B.voxelPageIndex, resource: voxels ? { buffer: voxels.pageIndex } : blank },
      { binding: B.voxels, resource: voxels ? { buffer: voxels.voxels } : blank },
      { binding: B.viewInfos, resource: shadows ? { buffer: shadows.set.viewInfos } : blank },
      { binding: B.slotMaps, resource: shadows ? { buffer: shadows.set.slotMaps } : blank },
      { binding: B.frontDepth, resource: shadows ? shadows.set.frontView : depth },
      { binding: B.domLayers, resource: shadows ? shadows.set.layersView : targets.coverageView },
      { binding: B.normals, resource: normals },
      { binding: B.out, resource: arrayView(set.layers) },
      { binding: B.blueNoise, resource: noiseViewOn(device) },
    ],
  }))
}

/**
 * The shadow the hair strands cast on the surfaces, for the lights of the classic shadow mode (`lightIds`, the projected lights in the order the projection reads them): a layer a light of
 * the shadow the strands let through at each pixel, by the light's deep shadow or else by the voxels (`hairSurfaceShadowWgsl`), which the projection takes the least of with the
 * shadow maps' (`PagedShadowProjectionTarget.hairShadow`). `normals` are the surfaces' (xyz the world normal). None where the strands have neither a deep shadow nor a volume, or the pass compiles.
 */
export function encodeHairSurfaceShadow(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  cam: EngineCamera,
  lightIds: readonly string[],
  normals: GPUTextureView,
): GPUTextureView | undefined {
  const { gpu } = rt
  const view = gpu.hair
  const depth = gpu.depthView
  if (!view?.visible || !view.record || !depth || !lightIds.length) return undefined
  // What shades the surfaces: the deep shadows or the volume, each with its settings.
  if (
    !(view.deepShadows && view.inputs.deepShadow?.settings) &&
    !(view.voxel.encoded && view.inputs.voxel)
  )
    return undefined
  const pipeline = pipelineOf(device).get()
  if (!pipeline) return undefined
  const width = gpu.allocatedSize[0]
  const height = gpu.allocatedSize[1]
  const count = Math.min(lightIds.length, device.limits.maxTextureArrayLayers)
  const set = ensureSurfaceShadowSet(view, device, width, height, count)
  if (!set) return undefined
  writeLightRecords(rt, device, view, set, cam, lightIds, count)
  writeParams(rt, device, view, set, count)
  const pass = steps.pass(PASS_DESCRIPTOR)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, bindSurfaceShadow(device, view, set, pipeline, depth, normals))
  pass.dispatchWorkgroups(ceilDiv(width, GROUP), ceilDiv(height, GROUP), count)
  return set.view
}
