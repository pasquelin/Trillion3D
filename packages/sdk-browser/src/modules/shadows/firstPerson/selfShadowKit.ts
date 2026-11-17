import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { letGoAll } from '../../../../../math/src/sequence/lists.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import {
  computeBufferEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { startedComputeStage } from '../../../gpu/core/computeStages.ts'
import { programSwapped } from '../../../lighting/deferred/compileLedger.ts'
import { perViewRuns } from '../../../gpu/core/encoderUniforms.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { perViewLayers, type LayerRoom } from '../../../gpu/core/layerRoom.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { arrayView } from '../../../gpu/core/textureViews.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { groupFor } from '../../../gpu/bind/cachedGroup.ts'
import { reflectionGroup, reflectionLightView } from '../../../lighting/rays/view/group.ts'
import { reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import { selfShadowLowWindow, type SelfShadowRect } from './selfShadowWindow.ts'
import { FLAGS_VIEW, viewOf } from '../../../materials/surface/surfaceOutputs.ts'
import {
  SELF_SHADOW_BINDINGS as B,
  SELF_SHADOW_ENTRIES,
  SELF_SHADOW_GROUP,
  SELF_SHADOW_MAX_LIGHTS,
  selfShadowProgram,
} from './selfShadowWgsl.ts'

/** The place of the normals in the surfaces' views; the flags' is `FLAGS_VIEW`. */
const NORMALS_VIEW = viewOf('normalRough')

/** The kernels' entries, in the order the kit keeps their stages. */
const ENTRIES = [
  SELF_SHADOW_ENTRIES.downsample,
  SELF_SHADOW_ENTRIES.trace,
  SELF_SHADOW_ENTRIES.blur,
  SELF_SHADOW_ENTRIES.upsample,
] as const
const DOWNSAMPLE = 0,
  TRACE = 1,
  BLUR = 2,
  UPSAMPLE = 3

/** The shader's mode of the downsample for each setting (0 the closest, 1 the farthest, 2 the checkerboard):
 *  (the shader's 0 keeps the lowest device depth, the farthest under the reversed depth). */
const DOWNSAMPLE_MODE = [1, 0, 2] as const

/** The words of the uniform: the sizes, the counts, the trace's numbers and a record a light. */
const PARAM_WORDS = 24 + 4 * SELF_SHADOW_MAX_LIGHTS
/** The word of the uniform the lights' records begin at: after the sizes, the counts, the trace's numbers, the window, its ends and the layer base. */
const LIGHTS_AT = 24
/** The least a depth threshold may be: the weights divide by it. */
const TINY_TOLERANCE = 1e-8

/** The stages of the four kernels for a march that gives up on occupancy or never (`ENTRIES`, then
 *  the march: two a kernel), made at their first ask, and the group 0 layout they share. */
const kitOf = oncePerDevice((device: GPUDevice) => {
  const entries = [
    computeUniformEntry(B.params),
    computeTextureEntry(B.normals, 'unfilterable-float'),
    computeTextureEntry(B.flags, 'uint'),
    computeStorageTextureEntry(B.downInputs, 'r32uint', 'read-write'),
    computeStorageTextureEntry(B.downDepth, 'r32float', 'read-write'),
    computeStorageTextureEntry(B.raw, 'r32float', 'read-write', '2d-array'),
    computeStorageTextureEntry(B.blurred, 'r32float', 'read-write', '2d-array'),
    computeStorageTextureEntry(B.lightMask, 'r32float', 'read-write', '2d-array'),
    computeBufferEntry(B.lights, 'read-only-storage'),
  ]
  const layout = device.createBindGroupLayout({
    label: 'Trillion3D first person self shadow',
    entries,
  })
  const stages: (ReturnType<typeof startedComputeStage> | undefined)[] = []
  const words = new ArrayBuffer(PARAM_WORDS * 4)
  return {
    layout,
    words,
    uints: new Uint32Array(words),
    floats: new Float32Array(words),
    /** The compiled pipeline of kernel `kernel` (an index of `ENTRIES`) for the march `polyfill`
     *  says, none while it compiles; a stage started at its first ask tells `rt`'s diagnostics a
     *  compile that failed, and is swapped in while it compiles (`programSwapped`): asked for the
     *  session's first image, which waits for it, started after it, no frame held — the image drawn
     *  without the self shadow until it lands —, a page's read waiting for it and its landing
     *  telling the frame gate. */
    pipeline(kernel: number, polyfill: boolean, rt: WebgpuPagesRuntime) {
      const at = kernel * 2 + (polyfill ? 1 : 0)
      let stage = stages[at]
      if (!stage) {
        const entry = ENTRIES[kernel]!
        const { diag } = rt
        stage = stages[at] = startedComputeStage(
          device,
          [layout, reflectionLayout(device)],
          selfShadowProgram(entry, polyfill ? 'polyfill' : 'none'),
          entry,
          `Trillion3D first person self shadow ${entry}`,
          (error) => diag.engineDiagnostic('first-person-self-shadow', String(error), {}),
        )
      }
      return programSwapped(device, stage, rt.run.gate) ? stage.get() : undefined
    },
  }
})

/** The half-resolution grid a view holds: the textures and their views, and what the encoder's first run downsampled into it (the later runs of that encoder, other lights and other windows, read it as it is). */
type Grid = LayerRoom & {
  list: GPUTexture[]
  views: GPUTextureView[]
  /** What the last downsample read, written in place: its encoder (the last one only, the image
   *  beside it telling one image's from the next), the normals and flags views, the depth, the
   *  half-resolution size, the image and the mode. The encoder, views and depth are let go at the
   *  image's end (`keepSelfShadowKit`): an encoder finished and a target replaced are held by none. */
  readonly down: {
    encoder?: GPUCommandEncoder
    normals?: GPUTextureView
    flags?: GPUTextureView
    depth?: unknown
    width: number
    height: number
    frame: number
    mode: number
  }
}

/** One texture of a view's grid. */
const gridTexture = (
  device: GPUDevice,
  label: string,
  format: GPUTextureFormat,
  width: number,
  height: number,
  count: number,
) =>
  device.createTexture({
    label: `Trillion3D first person self shadow ${label}`,
    size: [width, height, count],
    format,
    usage: GPUTextureUsage.STORAGE_BINDING,
  })

/** The grid of each view: views of different sizes never remake one another's, and a view's release frees only its own. */
const grids = perViewLayers<Grid>({
  make(layers, _also, device, width, height) {
    const list = [
      gridTexture(device, 'inputs', 'r32uint', width, height, 1),
      gridTexture(device, 'depth', 'r32float', width, height, 1),
      gridTexture(device, 'shadow', 'r32float', width, height, layers),
      gridTexture(device, 'filtered', 'r32float', width, height, layers),
    ]
    const views = [
      list[0]!.createView(),
      list[1]!.createView(),
      arrayView(list[2]!),
      arrayView(list[3]!),
    ]
    return { list, views, down: { width: 0, height: 0, frame: -1, mode: -1 } }
  },
  ended({ down }) {
    down.encoder = down.normals = down.flags = down.depth = undefined
  },
  retire(old, replaced) {
    for (const texture of old.list) retire(old.device, texture, replaced)
  },
})

/** @internal The view's half-resolution grid (made at `low` with a layer a light, for the most lights asked in the keeping window, as the local masks are). */
export const gridFor = (
  gpu: { viewKey?: object },
  device: GPUDevice,
  low: readonly [number, number],
  lights: number,
  frame: number,
) => grids.layers(viewKey(gpu), device, low[0], low[1], lights, frame)

/** Image `frame` is over: the grid lets go what its downsample read, and its keeping window folds the image where no run asked. */
export const keepSelfShadowKit = (gpu: { viewKey?: object }, frame: number) =>
  grids.keep(viewKey(gpu), frame)

/** The uniforms and the bind groups of the runs of an encode, a pair a view (the runs of an image are encoded before any is submitted). */
const runsOf = perViewRuns('Trillion3D first person self shadow params', PARAM_WORDS * 4)

/** A view's grid (retired, as a size change retires it), bind groups and uniforms let go: nothing is held for a feature unused. */
export function releaseSelfShadowKit(gpu: { viewKey?: object }) {
  grids.release(viewKey(gpu))
  runsOf.release(viewKey(gpu))
}

/** Writes `buffer`: the drawn size and the grid's, the lights, the mode, the occupancy, the trace's
 *  numbers, the windows (`low`, `full`: first column and row, one past the last) and the layer base. */
function writeParams(
  kit: ReturnType<typeof kitOf>,
  device: GPUDevice,
  buffer: GPUBuffer,
  settings: ShadowValues,
  size: readonly [number, number],
  lights: Float32Array,
  count: number,
  low: ArrayLike<number>,
  full: ArrayLike<number>,
  layerBase: number,
) {
  const { uints, floats } = kit
  uints[0] = size[0]
  uints[1] = size[1]
  uints[2] = ceilDiv(size[0], 2)
  uints[3] = ceilDiv(size[1], 2)
  uints[4] = count
  uints[5] = settings.shadowFirstPersonSelfShadowRawFullResolution ? 1 : 0
  uints[6] = DOWNSAMPLE_MODE[settings.shadowFirstPersonSelfShadowDownsampleCheckerboardMode]!
  uints[7] = settings.shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy
  floats[8] = settings.shadowFirstPersonSelfShadowMaxTraceDistance
  floats[9] = settings.shadowFirstPersonSelfShadowMaxHzbTraceIterations
  floats[10] = settings.shadowFirstPersonSelfShadowRelativeDepthThickness
  floats[11] =
    1 / Math.max(TINY_TOLERANCE, settings.shadowFirstPersonSelfShadowBilateralFilterDepthThreshold)
  // The windows' first corners, the layer base, then their ends.
  uints[12] = low[0]!
  uints[13] = low[1]!
  uints[14] = full[0]!
  uints[15] = full[1]!
  uints[16] = layerBase
  uints[20] = low[2]!
  uints[21] = low[3]!
  uints[22] = full[2]!
  uints[23] = full[3]!
  for (let k = 0; k < 4 * count; k++) floats[LIGHTS_AT + k] = lights[k]!
  device.queue.writeBuffer(buffer, 0, kit.words)
}

/** The records of the lights of one run (`runSelfShadow`), filled by the callers and copied to the run's uniform before it returns: runs never overlap. */
export const selfShadowRecords = new Float32Array(4 * SELF_SHADOW_MAX_LIGHTS)

/** A run's windows, written in place: the full-resolution one and the low-resolution one. */
const fullWindow: [number, number, number, number] = [0, 0, 0, 0]
const lowWindow: [number, number, number, number] = [0, 0, 0, 0]

/** What a run's group binds, written before each ask of it (`groupFor`) — the resources it names,
 *  in the order of `bound` — and read by its entries only when a group is made. */
const bound = {
  params: undefined as unknown as GPUBuffer,
  normals: undefined as unknown as GPUTextureView,
  flags: undefined as unknown as GPUTextureView,
  grid: [] as readonly GPUTextureView[],
  output: undefined as unknown as GPUTextureView,
  lights: undefined as unknown as GPUBuffer,
}
const boundNames: unknown[] = []
const NO_VIEWS: readonly GPUTextureView[] = []
const boundEntries = (): GPUBindGroupEntry[] => [
  { binding: B.params, resource: { buffer: bound.params } },
  { binding: B.normals, resource: bound.normals },
  { binding: B.flags, resource: bound.flags },
  { binding: B.downInputs, resource: bound.grid[0]! },
  { binding: B.downDepth, resource: bound.grid[1]! },
  { binding: B.raw, resource: bound.grid[2]! },
  { binding: B.blurred, resource: bound.grid[3]! },
  { binding: B.lightMask, resource: bound.output },
  { binding: B.lights, resource: { buffer: bound.lights } },
]
/** The group names of the runs, by rank of their uniform, made once each. */
const runNames: string[] = []

const PASS: GPUComputePassDescriptor = { label: 'pagedShadow.firstPersonSelfShadow' }

/** `pipeline` dispatched over `width` by `height` texels and `z` lights. */
function dispatch(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  width: number,
  height: number,
  z: number,
) {
  pass.setPipeline(pipeline)
  pass.dispatchWorkgroups(ceilDiv(width, SELF_SHADOW_GROUP), ceilDiv(height, SELF_SHADOW_GROUP), z)
}

/**
 * THE KERNELS OF THE FIRST-PERSON SELF SHADOW (`selfShadowWgsl.ts`) run over `count` lights (`SELF_SHADOW_MAX_LIGHTS` at most; a caller with more runs them in turns), a layer each, their records
 * `lights` (four floats a light: a sun's direction toward it and 0, or a local light's rank and 1): the depth and the normal of the first-person pixels at
 * half the resolution (a pass, made once by an encoder for all its runs), a trace toward each light, its 3 x 3 filter and its upsample into the light's layer
 * (`layerBase` and up) of `output` (a storage array of `r32float`), each a pass over all the lights, over `rect` (the drawn image where none) and, at the half resolution, the
 * margin its readers need; at the full resolution (`shadowFirstPersonSelfShadowRawFullResolution`) the trace alone, into `output`.
 * A sun's layer takes the shadow by the minimum, a local light's is written, at the first-person pixels. Nothing while a stage compiles; whether it ran.
 * `views` are the surfaces' views (the normals and the flags read at their names' places, `viewOf`).
 */
export function runSelfShadow(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  settings: ShadowValues,
  lights: Float32Array,
  lightCount: number,
  output: GPUTextureView,
  layerBase: number,
  rect: SelfShadowRect | undefined,
  views: readonly GPUTextureView[],
) {
  const { device } = rt.gpu
  const hiz = rt.vis.gpuHiz?.depth()
  const lightView = reflectionLightView(rt)
  const lightBuffer = rt.lights.buffer
  if (!device || !hiz || !lightView || !lightBuffer || !rt.gpu.reflection || !lightCount)
    return false
  const count = Math.min(lightCount, SELF_SHADOW_MAX_LIGHTS)
  const kit = kitOf(device),
    size = rt.gpu.targetSize,
    raw = settings.shadowFirstPersonSelfShadowRawFullResolution,
    mode = settings.shadowFirstPersonSelfShadowDownsampleCheckerboardMode
  const polyfill = settings.shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy > 0
  // Each kernel asked whether or not the others compiled, as one list asked them all.
  const downsample = kit.pipeline(DOWNSAMPLE, polyfill, rt)
  const trace = kit.pipeline(TRACE, polyfill, rt)
  const blur = kit.pipeline(BLUR, polyfill, rt)
  const upsample = kit.pipeline(UPSAMPLE, polyfill, rt)
  if (!trace || (!raw && !(downsample && blur && upsample))) return false
  const allocated = rt.gpu.allocatedSize
  const lowWidth = ceilDiv(size[0], 2),
    lowHeight = ceilDiv(size[1], 2)
  const held = grids.layers(
    viewKey(rt.gpu),
    device,
    ceilDiv(allocated[0], 2),
    ceilDiv(allocated[1], 2),
    count,
    rt.run.frame,
  )
  const grid = held.views
  fullWindow[0] = rect ? rect[0] : 0
  fullWindow[1] = rect ? rect[1] : 0
  fullWindow[2] = rect ? rect[2] : size[0]
  fullWindow[3] = rect ? rect[3] : size[1]
  const low = selfShadowLowWindow(fullWindow, lowWidth, lowHeight, lowWindow)
  const { uniforms, groups: cache } = runsOf.of(viewKey(rt.gpu), device)
  const params = uniforms.next(device, encoder)
  writeParams(
    kit,
    device,
    params.buffer,
    settings,
    size,
    lights,
    count,
    low,
    fullWindow,
    layerBase,
  )
  bound.params = params.buffer
  bound.normals = views[NORMALS_VIEW]!
  bound.flags = views[FLAGS_VIEW]!
  bound.grid = grid
  bound.output = output
  bound.lights = lightBuffer
  // Written in place, cut to its count, and let go after the ask with its store kept: emptied by
  // `length = 0`, it gave its store back and the next write made one, at each image.
  let n = 0
  boundNames[n++] = params.buffer
  boundNames[n++] = views[NORMALS_VIEW]
  boundNames[n++] = views[FLAGS_VIEW]
  for (let k = 0; k < grid.length; k++) boundNames[n++] = grid[k]
  boundNames[n++] = output
  boundNames[n++] = lightBuffer
  if (boundNames.length !== n) boundNames.length = n
  const group = groupFor(
    device,
    cache,
    (runNames[params.index] ??= `run${params.index}`),
    kit.layout,
    boundNames,
    boundEntries,
  )
  // Read: the module's records hold no view's resources past the ask, a closed session's none.
  letGoAll(boundNames)
  bound.params = bound.normals = bound.flags = bound.output = bound.lights = undefined as never
  bound.grid = NO_VIEWS
  const reflection = reflectionGroup(rt.gpu.reflection, hiz, lightView, skyLightReadOf(rt))
  const pass = encoder.beginComputePass(PASS)
  pass.setBindGroup(0, group)
  pass.setBindGroup(1, reflection)
  const fullWidth = fullWindow[2] - fullWindow[0],
    fullHeight = fullWindow[3] - fullWindow[1]
  if (raw) dispatch(pass, trace, fullWidth, fullHeight, count)
  else {
    // What the downsample reads and writes, and the encoder it was encoded in: a later run of that encoder reads it as it is.
    const down = held.down
    if (
      down.encoder !== encoder ||
      down.normals !== views[NORMALS_VIEW] ||
      down.flags !== views[FLAGS_VIEW] ||
      down.depth !== hiz ||
      down.width !== lowWidth ||
      down.height !== lowHeight ||
      down.frame !== rt.run.frame ||
      down.mode !== mode
    ) {
      dispatch(pass, downsample!, lowWidth, lowHeight, 1)
      down.encoder = encoder
      down.normals = views[NORMALS_VIEW]
      down.flags = views[FLAGS_VIEW]
      down.depth = hiz
      down.width = lowWidth
      down.height = lowHeight
      down.frame = rt.run.frame
      down.mode = mode
    }
    const lowWide = low[2] - low[0],
      lowHigh = low[3] - low[1]
    dispatch(pass, trace, lowWide, lowHigh, count)
    dispatch(pass, blur!, lowWide, lowHigh, count)
    dispatch(pass, upsample!, fullWidth, fullHeight, count)
  }
  pass.end()
  return true
}
