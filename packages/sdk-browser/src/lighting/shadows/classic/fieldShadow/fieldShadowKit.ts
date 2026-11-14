import { DEG2RAD } from '../../../../../../math/src/constants.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { shadowOfLight } from '../../../../../../sdk-core/src/scene/light/lightShadow.ts'
import {
  computeBufferEntry,
  computeStorageEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../../gpu/core/computeBindings.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import type { askedComputeStage } from '../../../../gpu/core/computeStages.ts'
import { idleTooLong } from '../../../../gpu/core/idleKeep.ts'
import { perViewRunsOf } from '../../../../gpu/core/encoderUniforms.ts'
import { isSubmittedEncoder, retire } from '../../../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { putVec4 } from '../../../../gpu/core/fieldLayout.ts'
import { DFSH_MAX_LIGHTS } from '../../../distanceField/shadow/layout.ts'
import {
  createMeshShadowState,
  releaseMeshShadow,
} from '../../../surfaceCache/lighting/meshShadow.ts'
import { meshShadowLayoutEntries } from '../../../surfaceCache/lighting/meshShadowWgsl.ts'
import { createSunCascades, sunCascadesOf } from '../../vsm/frame/vsmDense.ts'
import type { VsmFrame } from '../../vsm/frame/vsmProject.ts'
import { viewCascadesAt, writeFieldReach } from '../classicView.ts'
import { shadowFadeoutOf, type ViewCascadeSettings, type Written } from '../cascadeSplits.ts'
import { CENTIMETRES_PER_METRE as CM } from '../../../../../../sdk-core/src/page/format.ts'
import {
  createFieldCascade,
  fieldCascade,
  type FieldCascade,
  type FieldCascadeInput,
} from './fieldCascade.ts'
import { FIELD_SHADOW_BINDINGS as B } from './fieldShadowWgsl.ts'
import type { FieldWaterSource, ForwardFieldSun } from './fieldShadowWater.ts'
import { viewKey } from '../../../../frame/backend/state/viewKey.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

export const FIELD_SHADOW_LABEL = 'Trillion3D sun distance-field cascade'
/** The bounds of the sun's full angle, in degrees, held to before the tangent the cone widens by. */
const MIN_ANGLE = 0.001
const MAX_ANGLE = 5
const PARAM_WORDS = 28
const FACTORS_FORMAT: GPUTextureFormat = 'rg32float'
/** The ray bias of the lists' blocks: the cascade's rays have none of the cards' (the surface is offset along the ray instead). */
export const NO_RAY_BIAS = { surfaceCacheDirectLightingMeshSdfShadowRayBias: 0 }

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

/** `suns`' first `count` copied into `into`, field by field. */
export function copySuns(into: readonly CascadeSun[], suns: readonly CascadeSun[], count: number) {
  for (let k = 0; k < count; k++) {
    const to = into[k]!,
      from = suns[k]!
    to.layer = from.layer
    to.block = from.block
    to.tanLight = from.tanLight
    to.traceDistance = from.traceDistance
    to.startOffset = from.startOffset
    to.fadeNear = from.fadeNear
    for (let c = 0; c < 3; c++) to.toLight[c] = from.toLight[c]
    Object.assign(to.cascade, from.cascade)
  }
}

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

/** Lets go (retires: this image's commands may still name it, unless the device was replaced) of the water's sun mask of `gpu`'s view, where the water does not use the field shadow or the view goes. */
export function releaseFieldWaterMask(gpu: { viewKey?: object }, replaced = false) {
  const held = fieldViews.get(viewKey(gpu))
  if (!held?.waterMask) return
  retire(held.waterMask.device, held.waterMask.texture, replaced)
  held.waterMask = undefined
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
    trace: undefined as ReturnType<typeof askedComputeStage> | undefined,
    upsample: undefined as ReturnType<typeof askedComputeStage> | undefined,
    traceWater: undefined as ReturnType<typeof askedComputeStage> | undefined,
    upsampleWater: undefined as ReturnType<typeof askedComputeStage> | undefined,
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
  retire(device, { destroy: () => releaseMeshShadow(state) }, replaced)
  if (traced) retire(device, traced.texture, replaced)
  runsOf.release(viewKey(gpu), replaced)
}

/** Lets go of the cascade of a view that has not run it for `IDLE_KEEP_IMAGES` images: every image of the view, whatever stopped the cascade. */
export function idleFieldShadow(gpu: { viewKey?: object }, image: number) {
  const held = fieldViews.get(viewKey(gpu))
  if (held && idleTooLong(image, held.lastRun)) releaseFieldShadow(gpu)
}

function sameNumbers(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

const sameCascade = (a: FieldCascade, b: FieldCascade) =>
  a.near === b.near &&
  a.far === b.far &&
  a.fadePlane === b.fadePlane &&
  a.fadeLength === b.fadeLength &&
  a.nearFadeLength === b.nearFadeLength &&
  a.centre === b.centre &&
  a.radius === b.radius

const sameSun = (held: CascadeSun, sun: CascadeSun) =>
  held.layer === sun.layer &&
  held.tanLight === sun.tanLight &&
  held.traceDistance === sun.traceDistance &&
  held.startOffset === sun.startOffset &&
  held.fadeNear === sun.fadeNear &&
  sameNumbers(held.toLight, sun.toLight) &&
  sameCascade(held.cascade, sun.cascade)

/** Whether the lists `prepared` holds were made of this `stamp` and these suns, the first `count`: compared numerically, only where a held image asks. */
export function sameRun(
  prepared: PreparedField,
  stamp: readonly number[],
  suns: readonly CascadeSun[],
  count = suns.length,
) {
  if (!sameNumbers(prepared.stamp, stamp) || prepared.count !== count) return false
  for (let i = 0; i < count; i++) if (!sameSun(prepared.suns[i]!, suns[i]!)) return false
  return true
}

/** A sun with the cascade: its rank among the frame's suns (its layer of the masks), its cascade and its direction toward it, and its block among the run's. */
export interface CascadeSun {
  layer: number
  cascade: Written<FieldCascade>
  /** The tangent that widens the sun's rays, from its full angle held to the bounds. */
  tanLight: number
  toLight: [number, number, number]
  /** The light's own reach of a ray (`distanceFieldShadowTraceDistance`, metres) and start offset (`distanceFieldShadowRayStartOffsetDepthScale`). */
  traceDistance: number
  startOffset: number
  /** The depth, centimetres, from which the sun's shadow fades out to its cascade's end (`shadowFadeoutOf`). */
  fadeNear: number
  /** Its place among the run's suns: the block of the lists' uniform it reads. */
  block: number
}

const createCascadeSun = (): CascadeSun => ({
  layer: 0,
  cascade: createFieldCascade(),
  tanLight: 0,
  toLight: [0, 0, 0],
  traceDistance: 0,
  startOffset: 0,
  fadeNear: 0,
  block: 0,
})

/** `DFSH_MAX_LIGHTS` suns to write a run's into (`cascadeSuns`). */
export const createCascadeSuns = (): CascadeSun[] =>
  Array.from({ length: DFSH_MAX_LIGHTS }, createCascadeSun)

/** What `cascadeSuns` works with, written in place: the view's cascade settings, a sun's, the cascade's input, the fade and a direction. */
const viewCascades: Written<ViewCascadeSettings> = {
  distanceScale: 0,
  maxCascades: 0,
  transitionScale: 0,
  near: 0,
}
const sunCascades = createSunCascades()
const cascadeInput: Written<FieldCascadeInput> = frameRecord({
  sun: sunCascades,
  view: viewCascades,
  reach: 0,
  farTransitionScale: 0,
  tan: [0, 0],
})
const fadeout: [number, number] = [0, 0]
const direction = new Float64Array(3)

/** The unit direction of `d` into `direction`, or zero where it is shorter than a millionth (`normalizeVector3OrZero`'s bits), worked
 *  here: the shared helper reads any caller's vectors, and each double it reads or writes so is boxed. */
function unitDirection(d: ArrayLike<number>) {
  const x = d[0],
    y = d[1],
    z = d[2]
  const sq = x * x + y * y + z * z
  if (sq < 1e-12) {
    direction[0] = direction[1] = direction[2] = 0
    return
  }
  if (sq === 1) {
    direction[0] = x
    direction[1] = y
    direction[2] = z
    return
  }
  const s = 1 / Math.sqrt(sq)
  direction[0] = x * s
  direction[1] = y * s
  direction[2] = z * s
}

/** The frame's suns that have the cascade (the first `DFSH_MAX_LIGHTS`), written into `into`: each light of the classic shadows with a distance-field reach past its last
 *  cascade, its block its place among them; how many. Asked at each image, it makes nothing. */
export function cascadeSuns(
  frame: VsmFrame,
  shadows: ShadowValues,
  suns: number,
  tan: readonly [number, number],
  into: readonly CascadeSun[],
) {
  const { rt, plan, cam } = frame
  viewCascadesAt(shadows, cam, viewCascades)
  cascadeInput.farTransitionScale = shadows.distanceFieldFarTransitionScale
  cascadeInput.tan = tan
  let count = 0
  for (let k = 0; k < suns && count < DFSH_MAX_LIGHTS; k++) {
    const projected = plan.projected[k]!
    const sun = projected.clipmap?.light
    const light = rt.lights.store.light(projected.id)
    if (!sun || !sun.shadow || !light || light.kind !== 'directional') continue
    const own = shadowOfLight(light)
    writeFieldReach(sunCascadesOf(light, sunCascades), shadows, cascadeInput)
    const entry = into[count]!
    unitDirection(sun.direction)
    if (direction[0] === 0 && direction[1] === 0 && direction[2] === 0) continue
    if (!fieldCascade(cascadeInput, entry.cascade)) continue
    entry.layer = k
    entry.block = count++
    // The sun's angle, a full angle, is held to the reference's bounds before the tangent.
    entry.tanLight = Math.tan(
      Math.min(MAX_ANGLE * DEG2RAD, Math.max(MIN_ANGLE * DEG2RAD, 2 * (light.angularRadius ?? 0))),
    )
    for (let c = 0; c < 3; c++) entry.toLight[c] = -direction[c]
    entry.traceDistance = own.distanceFieldShadowTraceDistance
    entry.startOffset = own.distanceFieldShadowRayStartOffsetDepthScale
    entry.fadeNear = shadowFadeoutOf(sunCascades, viewCascades, cascadeInput, fadeout)[0]
  }
  return count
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

/** Writes sun `entry`'s uniform: the sizes, the window, the cascade's depths in metres, the ray, the view axis with the depth the sun's shadow
 *  fades out from (`fadeNear`, metres), and the fades. */
export function writeParams(
  kit: FieldKit,
  entry: CascadeSun,
  input: {
    factor: number
    low: readonly [number, number]
    window: readonly [number, number]
    forward: ArrayLike<number>
  },
  layer = entry.layer,
) {
  const { cascade, toLight, tanLight, traceDistance, startOffset } = entry
  const { words, floats } = kit
  const minDepth = (cascade.near - cascade.nearFadeLength) / CM
  const nearFade = cascade.nearFadeLength > 0
  putVec4(words, 0, input.low[0], input.low[1], input.factor, entry.block)
  putVec4(words, 4, 0, 0, input.window[0], input.window[1])
  putVec4(floats, 8, minDepth, cascade.far / CM, tanLight, traceDistance * CM)
  putVec4(floats, 12, toLight[0], toLight[1], toLight[2], startOffset)
  putVec4(floats, 16, input.forward[0]!, input.forward[1]!, input.forward[2]!, entry.fadeNear / CM)
  putVec4(
    floats,
    20,
    cascade.fadePlane / CM,
    cascade.fadeLength > 0 ? CM / Math.max(cascade.fadeLength, 0.00001) : 0,
    nearFade ? minDepth : -1,
    nearFade ? CM / Math.max(cascade.nearFadeLength, 0.00001) : 1,
  )
  putVec4(words, 24, layer, 0, 0, 0)
}
