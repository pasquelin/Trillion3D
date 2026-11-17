import {
  computeBufferEntry,
  computeStorageEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../../gpu/core/computeBindings.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import type { startedComputeStage } from '../../../../gpu/core/computeStages.ts'
import { idleTooLong } from '../../../../gpu/core/idleKeep.ts'
import { perViewRunsOf } from '../../../../gpu/core/encoderUniforms.ts'
import { isSubmittedEncoder, retire } from '../../../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { DFSH_MAX_LIGHTS } from '../../../../lighting/distanceField/shadow/layout.ts'
import {
  createMeshShadowState,
  releaseMeshShadow,
} from '../../../../lighting/surfaceAtlas/lighting/meshShadow.ts'
import { meshShadowLayoutEntries } from '../../../../lighting/surfaceAtlas/lighting/meshShadowWgsl.ts'
import { createCascadeSuns, type CascadeSun } from './fieldCascadeSuns.ts'
import { FIELD_SHADOW_BINDINGS as B } from './fieldShadowWgsl.ts'
import type { FieldWaterSource, ForwardFieldSun } from './fieldShadowWater.ts'
import { viewKey } from '../../../../frame/backend/state/viewKey.ts'

export const FIELD_SHADOW_LABEL = 'Trillion3D sun distance-field cascade'
const PARAM_WORDS = 28
const FACTORS_FORMAT: GPUTextureFormat = 'rg32float'
/** The ray bias of the lists' blocks: the cascade's rays have none of the imprints' (the surface is offset along the ray instead). */
export const NO_RAY_BIAS = { surfaceAtlasDirectLightingMeshSdfShadowRayBias: 0 }

/** What a run of the cascade over one image holds for the water's kernels, which run later in the same image on the water's depth. One record a view,
 *  written in place by each run (`FieldView.prepared`). */
export interface PreparedField {
  /** The image the lists were made for. */
  frame: number
  /** What the lists were made of besides the suns (the fields' generation and revision, the drawn size, the resolution): the lists stand while it and the suns are the same (`sameRun`). */
  readonly stamp: number[]
  /** The encoder of the image that made the lists: the lists of a dropped image were never written, so a held image keeps only those a submitted encoder made (`preparedSubmitted`). */
  encoder: GPUCommandEncoder | undefined
  /** The run's suns, the first `count` of `DFSH_MAX_LIGHTS` records. */
  readonly suns: readonly CascadeSun[]
  count: number
  factor: number
  readonly low: [number, number]
  readonly window: [number, number]
  readonly forward: [number, number, number]
  /** The reflection group (the view) and the lists' group of the run. */
  view: GPUBindGroup
  lists: GPUBindGroup
}

/** A run naming no image yet. */
export const createPreparedField = (): PreparedField => ({
  frame: -1,
  stamp: [0, 0, 0, 0, 0],
  encoder: undefined,
  suns: createCascadeSuns(),
  count: 0,
  factor: 1,
  low: [0, 0],
  window: [0, 0],
  forward: [0, 0, 0],
  view: undefined as never,
  lists: undefined as never,
})

/** Whether the image that made `prepared`'s lists was submitted. */
export const preparedSubmitted = (prepared: PreparedField) =>
  !!prepared.encoder && isSubmittedEncoder(prepared.encoder)

/** What a group of the cascade's passes binds, held by the view (`FieldView.bindings`): the uniform, the traced image, the mask an
 *  upsample lays into, and the water's depth and tiles where it is the water's; the resources its group is known by (`ids`), written in
 *  place (`bindField`), and its entries, listed only when its group is made. */
export interface FieldBinding {
  params: GPUBuffer | undefined
  factors: GPUTextureView | undefined
  mask: GPUTextureView | undefined
  water: FieldWaterSource | undefined
  readonly ids: unknown[]
  readonly entries: () => GPUBindGroupEntry[]
}

function createFieldBinding(): FieldBinding {
  const binding: FieldBinding = {
    params: undefined,
    factors: undefined,
    mask: undefined,
    water: undefined,
    ids: [undefined, undefined, undefined, undefined, undefined, undefined],
    entries: () => {
      const { params, factors, mask, water } = binding
      const listed: GPUBindGroupEntry[] = [
        { binding: B.params, resource: { buffer: params! } },
        { binding: B.factors, resource: factors! },
      ]
      if (mask) listed.push({ binding: B.mask, resource: mask })
      if (water)
        listed.push(
          { binding: B.depth, resource: water.depth },
          { binding: B.tiles, resource: { buffer: water.tiles } },
          { binding: B.count, resource: { buffer: water.count } },
        )
      return listed
    },
  }
  return binding
}

/** `binding` over this run's resources: its identity and what its entries read. */
export function bindField(
  binding: FieldBinding,
  params: GPUBuffer,
  factors: GPUTextureView,
  mask: GPUTextureView | undefined,
  water: FieldWaterSource | undefined,
) {
  binding.params = params
  binding.factors = factors
  binding.mask = mask
  binding.water = water
  const { ids } = binding
  ids[0] = params
  ids[1] = factors
  ids[2] = mask
  ids[3] = water?.depth
  ids[4] = water?.tiles
  ids[5] = water?.count
  return binding
}

/**
 * What one view holds of the cascade: the lists, the traced image and the uniforms its own depth and window size, the bind groups that name them, the run its opaque pass
 * prepared this image for the water's kernels and the water's sun mask (a layer a sun of the frame, like the projection's). Views of other sizes share only the device's stages (`kitOf`).
 */
export interface FieldView {
  readonly device: GPUDevice
  /** The lists of the meshes by tile across the suns. */
  readonly state: ReturnType<typeof createMeshShadowState>
  traced?: { texture: GPUTexture; view: GPUTextureView; width: number; height: number }
  /** The uniform of each run of an encode (the view's own) and the bind groups the runs of an image name, kept while the resources they name are those of the image before (a run each, the sun's of a frame being few). */
  readonly runs: ReturnType<typeof runsOf.of>
  /** The image the cascade last ran in: a view that stops running it lets it go after `IDLE_KEEP_IMAGES`. */
  lastRun: number
  prepared?: PreparedField
  /** The forward sun's field shadow the water reads (`forwardFieldSun`), written again at each image. */
  forward?: ForwardFieldSun
  /** The groups of the trace and the upsample, the opaque's and the water's, written in place by each run. */
  readonly bindings: Record<'trace' | 'upsample' | 'traceWater' | 'upsampleWater', FieldBinding>
  waterMask?: { device: GPUDevice; texture: GPUTexture; view: GPUTextureView }
}

const fieldViews = new WeakMap<object, FieldView>()

/** The uniforms and the bind groups of the runs of the cascade, a pair a view and its device. */
const runsOf = perViewRunsOf(`${FIELD_SHADOW_LABEL} params`, PARAM_WORDS * 4, () => ({
  trace: createCachedGroup(DFSH_MAX_LIGHTS),
  upsample: createCachedGroup(DFSH_MAX_LIGHTS),
  traceWater: createCachedGroup(),
  upsampleWater: createCachedGroup(),
  lists: createCachedGroup(),
}))

/** What `gpu`'s view holds for the cascade, made at the first call and again where the device changed (what it held is retired on its device). */
export function fieldViewOf(gpu: { viewKey?: object }, device: GPUDevice) {
  let held = fieldViews.get(viewKey(gpu))
  if (held && held.device !== device) {
    releaseFieldShadow(gpu, true)
    held = undefined
  }
  if (!held)
    fieldViews.set(
      viewKey(gpu),
      (held = {
        device,
        state: createMeshShadowState(),
        runs: runsOf.of(viewKey(gpu), device),
        // The caller stamps it in the image it asks the cascade (`fieldShadow.ts`), before anything can refuse the lists.
        lastRun: -1,
        bindings: {
          trace: createFieldBinding(),
          upsample: createFieldBinding(),
          traceWater: createFieldBinding(),
          upsampleWater: createFieldBinding(),
        },
      }),
    )
  return held
}

/** What `gpu`'s view holds for the cascade on `device`, none where it holds none or holds it on another device (the water reads the run the opaque pass prepared, never makes the view's). */
export function peekFieldView(gpu: { viewKey?: object }, device: GPUDevice) {
  const held = fieldViews.get(viewKey(gpu))
  return held?.device === device ? held : undefined
}

/** Lets go (retires: this image's commands may still name it, unless the device was replaced) of the water's sun mask of `gpu`'s view, where the water does not use the field shadow, the view goes or the water module stops. Whether the view held one. */
export function releaseFieldWaterMask(gpu: { viewKey?: object }, replaced = false) {
  const held = fieldViews.get(viewKey(gpu))
  if (!held?.waterMask) return false
  retire(held.waterMask.device, held.waterMask.texture, replaced)
  held.waterMask = undefined
  return true
}

/** What the passes hold on a device: the layouts and the stages (asked once, off the frame) every view runs the cascade with. */
export const kitOf = oncePerDevice((device: GPUDevice) => {
  const params = computeUniformEntry(B.params)
  const factors = computeTextureEntry(B.factors, 'unfilterable-float')
  const traced = computeStorageTextureEntry(B.factors, FACTORS_FORMAT, 'write-only')
  const layout = (label: string, entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label: `${FIELD_SHADOW_LABEL} ${label}`, entries })
  const words = new Uint32Array(PARAM_WORDS)
  return {
    traceGroup: layout('trace', [params, traced]),
    upsampleGroup: layout('upsample', [
      params,
      factors,
      computeStorageTextureEntry(B.mask, 'r32float', 'read-write', '2d-array'),
    ]),
    traceWaterGroup: layout('trace water', [
      params,
      traced,
      computeTextureEntry(B.depth, 'depth'),
      computeStorageEntry(B.tiles, false),
      computeBufferEntry(B.count, 'uniform'),
    ]),
    upsampleWaterGroup: layout('upsample water', [
      params,
      factors,
      computeStorageTextureEntry(B.mask, 'r32float', 'write-only', '2d-array'),
      computeTextureEntry(B.depth, 'depth'),
      computeStorageEntry(B.tiles, false),
      computeBufferEntry(B.count, 'uniform'),
    ]),
    lists: layout('lists', meshShadowLayoutEntries()),
    // Written and read at once by a run, never kept across two.
    words,
    floats: new Float32Array(words.buffer),
    trace: undefined as ReturnType<typeof startedComputeStage> | undefined,
    upsample: undefined as ReturnType<typeof startedComputeStage> | undefined,
    traceWater: undefined as ReturnType<typeof startedComputeStage> | undefined,
    upsampleWater: undefined as ReturnType<typeof startedComputeStage> | undefined,
  }
})
export type FieldKit = ReturnType<typeof kitOf>

/**
 * `gpu`'s view lets go of the cascade (it has none, it goes or it stopped running it): its water mask, the run it prepared, its lists, traced image and uniforms are retired
 * (this image's commands may still name them; `replaced`: the device was replaced, they go at once).
 */
export function releaseFieldShadow(gpu: { viewKey?: object }, replaced = false) {
  releaseFieldWaterMask(gpu, replaced)
  const held = fieldViews.get(viewKey(gpu))
  if (!held) return
  fieldViews.delete(viewKey(gpu))
  const { device, traced, state } = held
  // The lists' view and store retire their own buffers and textures (`viewResources`' dispose).
  releaseMeshShadow(state, replaced)
  if (traced) retire(device, traced.texture, replaced)
  runsOf.release(viewKey(gpu), replaced)
}

/** Lets go of the cascade of a view that has not run it for `IDLE_KEEP_IMAGES` images: every image of the view, whatever stopped the cascade. */
export function idleFieldShadow(gpu: { viewKey?: object }, image: number) {
  const held = fieldViews.get(viewKey(gpu))
  if (held && idleTooLong(image, held.lastRun)) releaseFieldShadow(gpu)
}

/** The view of the image of the traced factors of a view, `width` by `height` texels, the held one if it is that size. */
export function tracedImage(view: FieldView, size: readonly [number, number]) {
  const { traced: held, device } = view
  if (held && held.width === size[0] && held.height === size[1]) return held.view
  if (held) retire(device, held.texture)
  const texture = device.createTexture({
    label: `${FIELD_SHADOW_LABEL} factors`,
    size: [size[0], size[1]],
    format: FACTORS_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  return (view.traced = { texture, view: texture.createView(), width: size[0], height: size[1] })
    .view
}
