import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { letGoAll } from '../../../../../math/src/sequence/lists.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  dagReadLayoutEntries,
  dagReadGroupEntries,
  type DagReadTables,
} from '../../../geometry/dag/shader/bindings.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import {
  computeBufferEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { perViewRuns } from '../../../gpu/core/encoderUniforms.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { arrayView } from '../../../gpu/core/textureViews.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { groupFor, type GroupCache } from '../../../gpu/bind/cachedGroup.ts'
import { FLAGS_VIEW, viewOf } from '../../../materials/surface/surfaceOutputs.ts'
import { reflectionGroup, reflectionLightView } from '../../../lighting/rays/view/group.ts'
import { reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import { isPending, isSwapped } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { sceneMaskStageOf } from '../../../lighting/rays/sceneTrace/sceneMaskStage.ts'
import { sceneMaskedLayoutEntries } from '../../../lighting/rays/sceneTrace/sceneMaskWgsl.ts'
import { sceneTraceGroupBinder } from '../../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import type { SelfShadowRect } from '../firstPerson/selfShadowWindow.ts'
import {
  RAY_TRACED_BINDINGS as B,
  RAY_TRACED_ENTRY,
  RAY_TRACED_GROUP,
  RAY_TRACED_SCENE,
  rayTracedProgram,
} from './rayTracedWgsl.ts'

/** Centimetres in a metre: the settings' distances are in centimetres, the scene's in metres. */
const CM = 0.01
/** The least normal bias, in centimetres: a ray's start is moved off its surface by at least this. */
const LEAST_BIAS_CM = 0.01
/** The place of the normal and roughness in the surfaces' views (`SurfaceBuffer.views`). */
const NORMALS_VIEW = viewOf('normalRough')
const LIGHT_AT = 16
const LOD_AT = LIGHT_AT + 4
const PARAM_WORDS = LOD_AT + 4

/** What the kernel is made of on a device: its group 0 layout, the stage of each set of graph masks (started once, off the frame), the scene trace's binder. */
const kitOf = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: 'Trillion3D ray traced shadow',
    entries: [
      computeUniformEntry(B.params),
      computeTextureEntry(B.normals, 'unfilterable-float'),
      computeTextureEntry(B.flags, 'uint'),
      computeStorageTextureEntry(B.mask, 'r32float', 'read-write', '2d-array'),
      computeBufferEntry(B.lights, 'read-only-storage'),
      computeStorageTextureEntry(B.hits, 'r32float', 'write-only', '2d-array'),
      computeTextureEntry(B.subsurface, 'unfilterable-float'),
      ...dagReadLayoutEntries(),
    ],
  })
  const scene = device.createBindGroupLayout({
    label: 'Trillion3D ray traced shadow scene trace',
    entries: sceneMaskedLayoutEntries(RAY_TRACED_SCENE.first),
  })
  // Bound for the hits where the run has none to write (nothing writes it then).
  const idle = device.createTexture({
    label: 'Trillion3D ray traced shadow idle hits',
    size: [1, 1, 1],
    format: 'r32float',
    usage: GPUTextureUsage.STORAGE_BINDING,
  })
  const words = new ArrayBuffer(PARAM_WORDS * 4)
  /** The stage of each set of graph masks the rays cut by (the programs `maskHold.use` returns), started once: two sessions of a device with different sets each find their own, none is started again at every call. Swapped in as the hold asks (`isSwapped`): no frame waits for it after the session's first image. */
  const stageOf = sceneMaskStageOf(
    device,
    () => [layout, reflectionLayout(device), scene],
    rayTracedProgram,
    RAY_TRACED_ENTRY,
    'Trillion3D ray traced shadow',
  )
  return {
    layout,
    idle: arrayView(idle),
    scene,
    sceneGroup: sceneTraceGroupBinder(device),
    words,
    /** The typed views of `words`, every one of whose fields a run writes. */
    ints: new Uint32Array(words),
    floats: new Float32Array(words),
    stageOf,
  }
})

/** What a run's group binds, refilled at each run (`runGroup`) and let go once the group is found: the group's entries are read
 *  from it when it is made again (`runEntries`), and the resources it was made with are compared through `deps`, written in
 *  place. */
const bound = frameRecord({
  params: undefined as unknown as GPUBuffer,
  normals: undefined as unknown as GPUTextureView,
  flags: undefined as unknown as GPUTextureView,
  output: undefined as unknown as GPUTextureView,
  lights: undefined as unknown as GPUBuffer,
  hits: undefined as unknown as GPUTextureView,
  subsurface: undefined as unknown as GPUTextureView,
  tables: undefined as unknown as DagReadTables,
  deps: [] as unknown[],
})
const runEntries = (): GPUBindGroupEntry[] => [
  { binding: B.params, resource: { buffer: bound.params } },
  { binding: B.normals, resource: bound.normals },
  { binding: B.flags, resource: bound.flags },
  { binding: B.mask, resource: bound.output },
  { binding: B.lights, resource: { buffer: bound.lights } },
  { binding: B.hits, resource: bound.hits },
  { binding: B.subsurface, resource: bound.subsurface },
  ...dagReadGroupEntries(bound.tables),
]

/** The kernel's pass, the same at every run. */
const PASS: GPUComputePassDescriptor = { label: 'pagedShadow.rayTracedShadow' }

/** The name of the group of the run of uniform `index`, made once an index. */
const runNames: string[] = []
const runName = (index: number) => (runNames[index] ??= `run${index}`)

/** The uniforms and the bind groups of the runs of an encode, a pair a view: the groups kept while what they bind is the same, the dependencies the view's, so the views of a device neither overwrite each other's uniforms nor evict each other's groups. */
const runsOf = perViewRuns('Trillion3D ray traced shadow params', PARAM_WORDS * 4)

/** The image each view last ran the kernel in (whatever the caller: local lights, denoised or plain suns), to let its textures and pools go after the keeping delay. */
const tracedAt = new WeakMap<object, number>()

/** The image `gpu`'s view last traced in, if it did. */
export const lastTracedAt = (gpu: { viewKey?: object }) => tracedAt.get(viewKey(gpu))

/** A view's bind groups and uniforms of the runs let go (the view's rays go: `releaseRayTracedLocal`). */
export function releaseRayTracedGroups(gpu: { viewKey?: object }) {
  tracedAt.delete(viewKey(gpu))
  runsOf.release(viewKey(gpu))
}

/** A run of the kernel (`runRayTracedShadow`): the light, its rays a pixel, the layers it writes and its window. */
export interface RayTracedJob {
  readonly rank: number
  readonly samples: number
  readonly output: GPUTextureView
  readonly hits?: GPUTextureView | undefined
  readonly layerBase?: number
  readonly rect?: SelfShadowRect | undefined
}

/**
 * THE RAY TRACED SHADOW KERNEL (`rayTracedWgsl.ts`) run for the light of rank `job.rank`, `job.samples` rays a pixel, into layer `job.layerBase` of `job.output` (a storage
 * array of `r32float`), over `job.rect` (the drawn image by default), the rays cast through the scene's triangles of this image
 * (`rays`: the lighting made them for it). With `job.hits` (a storage array of `r32float`, the same layer) the light's visibility is written whole there and the distance of the nearest blocker
 * beside it, for the denoiser (`../../../lighting/denoise/`); without it a sun's is taken into the mask by the minimum. `views` are the surfaces' views (`SurfaceBuffer.views`), the normals and the flags read at their names' places.
 * Nothing while the stage compiles; whether it ran.
 */
export function runRayTracedShadow(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  settings: ShadowValues,
  rays: SceneRays,
  job: RayTracedJob,
  views: readonly GPUTextureView[],
) {
  const { device } = rt.gpu
  const hiz = rt.vis.gpuHiz?.depth()
  const lightView = reflectionLightView(rt)
  const lightBuffer = rt.lights.buffer
  const surfaces = rt.gpu.surfaces
  if (!device || !hiz || !lightView || !lightBuffer || !rt.gpu.reflection || !surfaces) return false
  const kit = kitOf(device)
  // The stage over the graph programs the scene trace holds: until the one over a graph that joined is compiled, the held set keeps casting the rays (`sceneMaskHold.ts`); one
  // compiling is swapped in (`isSwapped`), the image drawn without the rays, no frame held. A compile the device refuses is said by the frame's entry (`takeRefusals`).
  const stage = rays.sceneTrace.maskHold.use(
    'ray traced shadow',
    '',
    kit.stageOf,
    isSwapped,
    isPending,
  )?.kernel
  if (!stage?.ready) return false
  const pipeline = stage.pipelineOf(RAY_TRACED_ENTRY)
  // Stamped only once the pipeline exists: a view that never got one has nothing to let go.
  tracedAt.set(viewKey(rt.gpu), rt.run.frame)
  writeRunWords(kit, rt, settings, job)
  const { uniforms, groups: cache } = runsOf.of(viewKey(rt.gpu), device)
  const params = uniforms.next(device, encoder)
  device.queue.writeBuffer(params.buffer, 0, kit.words)
  const group = runGroup(
    kit,
    device,
    cache,
    params,
    job,
    views,
    lightBuffer,
    surfaces.subsurfaceView,
    rays.views,
  )
  const pass = encoder.beginComputePass(PASS)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.setBindGroup(1, reflectionGroup(rt.gpu.reflection, hiz, lightView, skyLightReadOf(rt)))
  pass.setBindGroup(
    RAY_TRACED_SCENE.group,
    kit.sceneGroup(kit.scene, rays.sceneTrace, RAY_TRACED_SCENE.first),
  )
  // The window as the run's words hold it.
  const { ints } = kit
  pass.dispatchWorkgroups(
    ceilDiv(ints[6]! - ints[4]!, RAY_TRACED_GROUP),
    ceilDiv(ints[7]! - ints[5]!, RAY_TRACED_GROUP),
    1,
  )
  pass.end()
  return true
}

/** The words of a run written into the kit's (`kit.ints`, `kit.floats`), word by word: the image's size and the job's layer, its window
 *  (`job.rect`, the drawn image by default), the biases, the noise and the switches, the light and its samples, the LOD's distances.
 *  The window is read back by the dispatch. */
function writeRunWords(
  kit: ReturnType<typeof kitOf>,
  rt: WebgpuPagesRuntime,
  settings: ShadowValues,
  job: RayTracedJob,
) {
  const { ints: words, floats } = kit
  const [width, height] = rt.gpu.targetSize
  const { rect } = job
  words[0] = width
  words[1] = height
  words[2] = 0
  words[3] = job.layerBase ?? 0
  words[4] = rect ? rect[0] : 0
  words[5] = rect ? rect[1] : 0
  words[6] = rect ? rect[2] : width
  words[7] = rect ? rect[3] : height
  floats[8] = Math.max(settings.rayTracedShadowsNormalBias, LEAST_BIAS_CM) * CM
  floats[9] = settings.rayTracedShadowsAvoidSelfIntersectionTraceDistance * CM
  floats[10] = LEAST_BIAS_CM * CM
  floats[11] = 0
  words[12] = noiseFrame(rt)
  words[13] = settings.rayTracedShadowsTwoSidedGeometry ? 1 : 0
  words[14] = settings.rayTracedShadowsAcceptFirstHit ? 1 : 0
  words[15] = job.hits ? 1 : 0
  floats[LIGHT_AT] = job.rank
  floats[LIGHT_AT + 1] = job.samples
  floats[LIGHT_AT + 2] = 0
  floats[LIGHT_AT + 3] = 0
  floats[LOD_AT] = settings.rayTracedShadowsLODTransitionStart * CM
  floats[LOD_AT + 1] = settings.rayTracedShadowsLODTransitionEnd * CM
  floats[LOD_AT + 2] = settings.rayTracedShadowsDirectionalLightTraceDistance * CM
  floats[LOD_AT + 3] = 0
}

/** The group 0 of a run over uniform `params`: kept while what it binds is the same (`groupFor`), `bound` refilled to compare and to
 *  make it from. */
function runGroup(
  kit: ReturnType<typeof kitOf>,
  device: GPUDevice,
  cache: GroupCache,
  params: { buffer: GPUBuffer; index: number },
  job: RayTracedJob,
  views: readonly GPUTextureView[],
  lights: GPUBuffer,
  subsurface: GPUTextureView,
  tables: DagReadTables,
) {
  bound.params = params.buffer
  bound.normals = views[NORMALS_VIEW]!
  bound.flags = views[FLAGS_VIEW]!
  bound.output = job.output
  bound.lights = lights
  bound.hits = job.hits ?? kit.idle
  bound.subsurface = subsurface
  bound.tables = tables
  const { deps } = bound
  deps[0] = bound.params
  deps[1] = bound.normals
  deps[2] = bound.flags
  deps[3] = bound.output
  deps[4] = lights
  deps[5] = bound.hits
  deps[6] = subsurface
  deps[7] = tables.nodes
  deps[8] = tables.frames
  deps[9] = tables.worlds
  deps[10] = tables.tree
  const group = groupFor(device, cache, runName(params.index), kit.layout, deps, runEntries)
  // No resource of the run named past it: the group holds what it binds.
  bound.params = bound.lights = undefined as never
  bound.normals = bound.flags = bound.output = bound.hits = bound.subsurface = undefined as never
  bound.tables = undefined as never
  letGoAll(deps)
  return group
}
