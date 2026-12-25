import { CENTIMETRES_PER_METRE } from '../../../../../../sdk-core/src/page/format.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { waterFrontOf } from '../../../../modules/water/engine.ts'
import { dagReadGroupEntries } from '../../../../geometry/dag/shader/bindings.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { skyLightReadOf } from '../../../../frame/render/skyLightState.ts'
import {
  createWebgpuBindIdentity,
  type WebgpuBindIdentity,
} from '../../../../gpu/bind/bindIdentity.ts'
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'
import { startedComputeKernel } from '../../../../gpu/core/computeStages.ts'
import { oncePerDevice, oncePerDeviceKey } from '../../../../gpu/core/oncePerDevice.ts'
import type { LightAtlasFormat } from '../../../../gpu/core/lightAtlasFormat.ts'
import { skyLightReadBindEntries } from '../../../../modules/sky/read/engine.ts'
import { sceneTraceGroupBinder } from '../../../rays/sceneTrace/sceneTraceGroup.ts'
import {
  heldMakerOf,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
} from '../../../rays/sceneTrace/sceneMaskPrograms.ts'
import { stagesPending, stagesSwapped } from '../../../rays/sceneTrace/sceneMaskHold.ts'
import { rayFogBindEntries, rayFogReadOf } from '../../../rays/view/rayFog.ts'
import { sceneRaysOf } from '../../lighting/surfaceLighting.ts'
import { surfaceHitReads } from '../../frame.ts'
import { surfaceHitImprintsEntries, surfaceHitNames } from '../../hitWgsl.ts'
import { surfaceAtlasLightOf } from '../../light.ts'
import { VISUALIZE_LAST_USED_MODES, visualizeLabelOf, type TileRect } from '../../visualizeModes.ts'
import type { ProbeDebug } from '../probeTables.ts'
import { sceneKernelKey, sceneKernelOf } from '../sceneVisualizeWgsl.ts'
import { visualizeTonemapBindings } from '../visualizeTonemap.ts'
import {
  HARDWARE_ANSWER_BINDINGS as A,
  HARDWARE_ANSWER_ENTRY,
  HARDWARE_ANSWER_FOG,
  hardwareAnswerEntries,
  hardwareAnswerHit,
  hardwareAnswerWgsl,
} from './answerWgsl.ts'
import {
  HARDWARE_DISPATCH_X,
  HARDWARE_FLAG,
  HARDWARE_PARAMS,
  HARDWARE_TILE,
  hardwareDispatchRows,
  hardwareParamsOf,
  hardwareRayWords,
  hardwareTileWords,
} from './layout.ts'
import {
  RAY_LIST_BINDINGS,
  RAY_LIST_ENTRIES,
  rayListLayoutEntries,
  rayListWgsl,
} from './rayListWgsl.ts'
import type { HardwareTarget } from './target.ts'
import {
  HARDWARE_TRACE_BINDINGS as T,
  HARDWARE_TRACE_ENTRY,
  HARDWARE_TRACE_SCENE,
  hardwareTraceEntries,
  hardwareTraceSceneEntries,
  hardwareTraceWgsl,
} from './traceWgsl.ts'
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'

const LABEL = 'Trillion3D debug scene visualization triangles'
/** The shortest trace the view asks for, in centimetres, and the longest. */
const MIN_TRACE = 0.01
const MAX_TRACE = 1048576

const listStages = oncePerDevice((device: GPUDevice) =>
  startedComputeKernel(
    device,
    `${LABEL} lists`,
    rayListLayoutEntries(),
    rayListWgsl,
    RAY_LIST_ENTRIES,
  ),
)

/** The trace's kernel over the graph masks `programs` its rays cut the surfaces by. */
const traceStages = oncePerDeviceOverPrograms((device: GPUDevice, _key: 'trace', programs) => {
  const label = `${LABEL} trace ${sceneMaskKey(programs)}`
  return startedComputeKernel(
    device,
    label,
    hardwareTraceEntries(),
    hardwareTraceWgsl(programs),
    [HARDWARE_TRACE_ENTRY],
    [device.createBindGroupLayout({ label, entries: hardwareTraceSceneEntries() })],
  )
})

/** The maker of the trace's kernel for a device, as the mask hold takes it (`maskHold.use`): one function a device, not one an image. */
const traceMaker = heldMakerOf(traceStages)

/** The shading kernel for the format the light is stored in, the mode, and whether the draw writes the cache's feedback and the emission is compressed, by their key (`sceneKernelKey`). */
const answerStages = oncePerDeviceKey((device: GPUDevice, key: number) => {
  const { light, mode, feedback, compressed } = sceneKernelOf(key)
  return startedComputeKernel(
    device,
    `${LABEL} answer ${light}|${mode}|${feedback}|${compressed}`,
    hardwareAnswerEntries(mode, light, feedback, compressed),
    hardwareAnswerWgsl(light, mode, feedback, compressed),
    [HARDWARE_ANSWER_ENTRY],
  )
})

/** A group a draw binds, kept while the resources it names stand (`createWebgpuBindIdentity`). */
interface KeptGroup {
  readonly identity: WebgpuBindIdentity
  group?: GPUBindGroup
}

const keptGroup = (): KeptGroup => ({ identity: createWebgpuBindIdentity() })

/** The groups of a draw of the image, by its number: each draw binds its own parameters. */
interface DrawGroups {
  readonly list: KeptGroup
  readonly trace: KeptGroup
  readonly answer: KeptGroup
}

/** What the scene view's triangle trace keeps between images (`createSceneHardware`): its target,
 *  the words of its parameters and their fields, the buffers of its tiles and rays, the hit reads
 *  of the image, the groups of each draw and the binder of the scene's group — all rewritten in
 *  place, nothing made at an image whose draws keep their size. */
interface HardwareKept {
  readonly target: HardwareTarget
  readonly words: Uint32Array<ArrayBuffer>
  readonly floats: Float32Array<ArrayBuffer>
  readonly fields: {
    readonly draw: [number, number]
    display: readonly [number, number]
    rect: TileRect
    readonly trace: [number, number, number, number]
    flags: number
    tonemap: boolean
    culling: number
    fogSky: number
  }
  tiles?: GPUBuffer
  work?: GPUBuffer
  readonly reads: ReturnType<typeof surfaceHitReads>
  readonly groups: DrawGroups[]
  readonly sceneGroup: ReturnType<typeof sceneTraceGroupBinder>
  /** What the draw being encoded binds and shades with (`hardwareGroups`), rewritten at each draw. */
  readonly call: HardwareCall
}

/** What a draw binds and shades with: its number and uniform, its kernels, its mode, whether it
 *  writes the cache's feedback and reads a compressed emission, the composition's table, the
 *  scene's rays and the format the light is stored in. */
interface HardwareCall {
  draw: number
  parameters: GPUBuffer
  lists: ReturnType<typeof listStages>
  trace: TraceKernel
  answer: ReturnType<typeof answerStages>
  mode: number
  feedback: boolean
  compressed: boolean
  tone: NonNullable<ReturnType<typeof visualizeTonemapBindings>>
  rays: SceneRays
  light: LightAtlasFormat
}

/** The scene's rays the lighting made for the image, as the trace reads them. */
type SceneRays = NonNullable<ReturnType<typeof sceneRaysOf>>
/** The trace's kernel: its layouts and stages (`traceStages`). */
type TraceKernel = ReturnType<typeof traceStages>

/** The labels of the tiles' and the rays' buffers. */
const TILES_LABEL = `${LABEL} tiles`
const RAYS_LABEL = `${LABEL} rays`

/** The pass of a draw, its label the mode's (`passLabelOf`): no descriptor made at a draw. */
const passDescriptor: GPUComputePassDescriptor = { label: LABEL }
const passLabels = new Map<number, string>()
const passLabelOf = (mode: number) => {
  let label = passLabels.get(mode)
  if (label === undefined)
    passLabels.set(mode, (label = `${LABEL} ${visualizeLabelOf(mode) || mode}`))
  return label
}

type HardwareTextures = ReturnType<HardwareKept['target']['texturesOf']>
type HardwareGroups = NonNullable<HardwareKept['groups'][HardwareKept['call']['draw']]>

/** The group of the kernel that lists the draw's tiles and rays (`hardwareGroups`). */
function listGroup(device: GPUDevice, kept: HardwareKept, groups: HardwareGroups) {
  const { parameters, lists } = kept.call
  const tiles = kept.tiles!,
    work = kept.work!
  const L = RAY_LIST_BINDINGS
  const list = groups.list
  const next = list.identity.next
  next.length = 4
  next[0] = lists.layout
  next[1] = parameters
  next[2] = tiles
  next[3] = work
  if (list.identity.moved())
    list.group = device.createBindGroup({
      label: LABEL,
      layout: lists.layout,
      entries: [
        { binding: L.params, resource: { buffer: parameters } },
        { binding: L.tiles, resource: { buffer: tiles } },
        { binding: L.rays, resource: { buffer: work } },
      ],
    })
}

/** The group of the kernel that traces the draw's rays (`hardwareGroups`). */
function tracedGroup(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: HardwareKept,
  groups: HardwareGroups,
  textures: HardwareTextures,
) {
  const { parameters, trace, rays } = kept.call
  const work = kept.work!,
    deferred = rt.gpu.deferred!
  const traced = groups.trace
  const layout = trace.layouts[0]!
  const next = traced.identity.next
  next.length = 9
  next[0] = layout
  next[1] = parameters
  next[2] = work
  next[3] = textures.hitsView
  next[4] = deferred.uniform
  next[5] = rays.views.nodes
  next[6] = rays.views.frames
  next[7] = rays.views.worlds
  next[8] = rays.views.tree
  if (traced.identity.moved())
    traced.group = device.createBindGroup({
      label: LABEL,
      layout,
      entries: [
        { binding: T.params, resource: { buffer: parameters } },
        { binding: T.rays, resource: { buffer: work } },
        { binding: T.hits, resource: textures.hitsView! },
        { binding: T.view, resource: { buffer: deferred.uniform } },
        ...dagReadGroupEntries(rays.views),
      ],
    })
}

/** The group of the kernel that shades what the draw's rays met (`hardwareGroups`). */
function answeredGroup(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: HardwareKept,
  groups: HardwareGroups,
  textures: HardwareTextures,
) {
  const { parameters, answer, tone } = kept.call
  const work = kept.work!,
    deferred = rt.gpu.deferred!,
    lights = rt.lights.buffer!
  const reads = surfaceHitReads(rt, device, kept.reads, kept.call.light)
  const sky = skyLightReadOf(rt)
  const fogRead = rayFogReadOf(rt.gpu, deferred.placeholders)
  const answered = groups.answer
  const next = answered.identity.next
  next[0] = answer.layout
  next[1] = parameters
  next[2] = work
  next[3] = textures.hitsView
  next[4] = textures.radianceView
  for (let k = 0; k < 4; k++) next[5 + k] = tone.resources[k]
  next[9] = sky
  next[10] = lights
  next[11] = fogRead
  surfaceHitNames(next, 12, reads.hit)
  if (answered.identity.moved()) {
    const { mode, feedback, compressed } = kept.call
    const hit = hardwareAnswerHit(mode, feedback, compressed)
    answered.group = device.createBindGroup({
      label: LABEL,
      layout: answer.layout,
      entries: [
        { binding: A.params, resource: { buffer: parameters } },
        { binding: A.rays, resource: { buffer: work } },
        { binding: A.hits, resource: textures.hitsView! },
        { binding: A.radiance, resource: textures.radianceView! },
        ...tone.resources.map((resource, k) => ({ binding: A.tone + k, resource })),
        ...skyLightReadBindEntries(A.sky, sky),
        ...surfaceHitImprintsEntries(hit, reads.hit),
        { binding: A.lights, resource: { buffer: lights } },
        ...rayFogBindEntries(HARDWARE_ANSWER_FOG, true, fogRead),
      ],
    })
  }
}

/** The groups of the draw `kept.call` names: its three kernels over its uniform, the tiles and
 *  rays, the target's textures, the lit view, the lights, the composition's table and the scene's
 *  rays, each made again only where what it names moved. */
function hardwareGroups(rt: WebgpuPagesRuntime, device: GPUDevice, kept: HardwareKept) {
  const textures = kept.target.texturesOf(kept.fields.draw, true)
  const groups = (kept.groups[kept.call.draw] ??= {
    list: keptGroup(),
    trace: keptGroup(),
    answer: keptGroup(),
  })
  listGroup(device, kept, groups)
  tracedGroup(rt, device, kept, groups, textures)
  answeredGroup(rt, device, kept, groups, textures)
  return groups
}

/** The draw's kernels in one pass: the tiles and rays listed, traced, and shaded. */
function dispatchHardware(
  encoder: GPUCommandEncoder,
  mode: number,
  size: readonly [number, number],
  lists: ReturnType<typeof listStages>,
  trace: TraceKernel,
  answer: ReturnType<typeof answerStages>,
  groups: DrawGroups,
  scene: GPUBindGroup,
) {
  const rows = hardwareDispatchRows(size)
  passDescriptor.label = passLabelOf(mode)
  const pass = encoder.beginComputePass(passDescriptor)
  pass.setPipeline(lists.stages.pipelineOf(RAY_LIST_ENTRIES[0]))
  pass.setBindGroup(0, groups.list.group!)
  pass.dispatchWorkgroups(ceilDiv(size[0], HARDWARE_TILE), ceilDiv(size[1], HARDWARE_TILE))
  pass.setPipeline(lists.stages.pipelineOf(RAY_LIST_ENTRIES[1]))
  pass.dispatchWorkgroups(HARDWARE_DISPATCH_X, rows)
  pass.setPipeline(trace.stages.pipelineOf(HARDWARE_TRACE_ENTRY))
  pass.setBindGroup(0, groups.trace.group!)
  pass.setBindGroup(HARDWARE_TRACE_SCENE.group, scene)
  pass.dispatchWorkgroups(HARDWARE_DISPATCH_X, rows)
  pass.setPipeline(answer.stages.pipelineOf(HARDWARE_ANSWER_ENTRY))
  pass.setBindGroup(0, groups.answer.group!)
  pass.dispatchWorkgroups(HARDWARE_DISPATCH_X, rows)
  pass.end()
}

/** The words of draw number `draw`'s parameters (`hardwareParamsOf`), written into its uniform. */
function hardwareParameters(
  kept: HardwareKept,
  draw: number,
  view: ProbeDebug,
  tiled: boolean,
  maxTrace: number,
  rays: SceneRays,
  fog: { heightFog: boolean; fogSkyDistance: number },
  baked: boolean,
) {
  const { fields } = kept
  const { trace } = fields
  trace[0] = clamp(view.sceneMinTrace, MIN_TRACE, 1000) / CENTIMETRES_PER_METRE
  trace[1] = clamp(maxTrace, MIN_TRACE, MAX_TRACE) / CENTIMETRES_PER_METRE
  trace[2] = rays.depthBias
  trace[3] = rays.minHitDistance
  fields.flags =
    (view.sceneHiRes ? HARDWARE_FLAG.hiRes : 0) |
    (fog.heightFog ? HARDWARE_FLAG.fog : 0) |
    (tiled ? HARDWARE_FLAG.tiled : 0)
  fields.tonemap = view.sceneToneMap && baked
  fields.culling = view.sceneCulling
  fields.fogSky = fog.fogSkyDistance
  return kept.target.paramsOf(draw, hardwareParamsOf(kept.words, kept.floats, fields))
}

/**
 * Draws number `draw` of the image through the triangles: the mode `mode` over `rect` of `display`
 * of `size`, traced as far as `maxTrace` centimetres; false when the image cannot (the lighting made
 * no scene trace for it, the cache's lighting is not there, a kernel is still compiling) and the
 * march of the field draws it instead.
 */
function encodeSceneHardware(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: HardwareKept,
  encoder: GPUCommandEncoder,
  display: GPUTextureView,
  size: readonly [number, number],
  view: ProbeDebug,
  draw: number,
  mode: number,
  rect: TileRect,
  tiled: boolean,
  maxTrace: number,
) {
  const { gpu } = rt
  const { target } = kept
  const tone = visualizeTonemapBindings(rt)
  const deferred = gpu.deferred
  const reflection = gpu.reflection
  const lights = rt.lights.buffer
  const rays = sceneRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame)
  if (!tone || !deferred || !reflection || !lights || !rays || !target.ready) return false
  const light = surfaceAtlasLightOf(rt, device)
  const feedback = view.sceneSurfaceAtlasFeedback && VISUALIZE_LAST_USED_MODES.includes(mode)
  const compressed = !!rt.surfaceAtlas?.atlases?.compressed
  const lists = listStages(device)
  const trace = rays.sceneTrace.maskHold.use(
    'scene debug hardware',
    '',
    traceMaker(device, 'trace'),
    stagesSwapped,
    stagesPending,
  )?.kernel
  const answer = answerStages(device, sceneKernelKey(light, mode, feedback, compressed))
  // Swapped in, each asked whatever the others answer: the view is drawn without this one until they land, and their landing draws it again.
  const listed = lists.stages.swapped(rt.run.gate),
    answered = answer.stages.swapped(rt.run.gate)
  if (!listed || !trace?.stages.ready || !answered) return false
  const fog = reflection.settings(rt.context, waterFrontOf(rt))
  const { fields } = kept
  fields.draw[0] = rect.width
  fields.draw[1] = rect.height
  fields.display = size
  fields.rect = rect
  const parameters = hardwareParameters(kept, draw, view, tiled, maxTrace, rays, fog, tone.baked)
  // The tiles and rays sized for the image's draws by the engine's one rule, at their exact size
  // (`sizedBuffer`): a debug view's screen-sized buffers hold no room past the image.
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const tileBytes = hardwareTileWords(fields.draw) * 4
  kept.tiles = sizedBuffer(device, kept.tiles, tileBytes, usage, TILES_LABEL, undefined, true)
  const rayBytes = hardwareRayWords(fields.draw) * 4
  kept.work = sizedBuffer(device, kept.work, rayBytes, usage, RAYS_LABEL, undefined, true)
  encoder.clearBuffer(kept.tiles, 0, 4)
  encoder.clearBuffer(kept.work, 0, 4)
  const { call } = kept
  call.draw = draw
  call.parameters = parameters
  call.lists = lists
  call.trace = trace
  call.answer = answer
  call.mode = mode
  call.feedback = feedback
  call.compressed = compressed
  call.tone = tone
  call.rays = rays
  call.light = light
  const groups = hardwareGroups(rt, device, kept)
  const scene = kept.sceneGroup(
    trace.layouts[HARDWARE_TRACE_SCENE.group]!,
    rays.sceneTrace,
    HARDWARE_TRACE_SCENE.first,
  )
  dispatchHardware(encoder, mode, fields.draw, lists, trace, answer, groups, scene)
  target.blit(encoder, display, rect, draw)
  return true
}

/** The pass that traces the scene view through the scene's triangles: it lists the tiles and the rays of a draw, traces them, shades what they meet and lays the result over the display. */
export function createSceneHardware(device: GPUDevice, target: HardwareTarget) {
  const words = new Uint32Array(HARDWARE_PARAMS.words)
  const kept: HardwareKept = {
    target,
    words,
    floats: new Float32Array(words.buffer),
    fields: {
      draw: [0, 0],
      display: [0, 0],
      rect: { x: 0, y: 0, width: 0, height: 0 },
      trace: [0, 0, 0, 0],
      flags: 0,
      tonemap: false,
      culling: 0,
      fogSky: 0,
    },
    reads: {} as ReturnType<typeof surfaceHitReads>,
    groups: [],
    sceneGroup: sceneTraceGroupBinder(device),
    call: {} as HardwareCall,
  }
  return {
    /** Draws number `draw` of the image through the triangles (`encodeSceneHardware`); false when the march of the field draws it instead. */
    encode: (
      rt: WebgpuPagesRuntime,
      encoder: GPUCommandEncoder,
      display: GPUTextureView,
      size: readonly [number, number],
      view: ProbeDebug,
      draw: number,
      mode: number,
      rect: TileRect,
      tiled: boolean,
      maxTrace: number,
    ) =>
      encodeSceneHardware(
        rt,
        device,
        kept,
        encoder,
        display,
        size,
        view,
        draw,
        mode,
        rect,
        tiled,
        maxTrace,
      ),
    /** Gives the tiles and rays back, retired on `on` — the device the owner holds now — with the
     *  image that may still name them, destroyed at once where it holds none; the groups over them
     *  with them. */
    dispose(on: GPUDevice | undefined) {
      retireOrDestroy(on, kept.tiles)
      retireOrDestroy(on, kept.work)
      kept.tiles = kept.work = undefined
      kept.groups.length = 0
    },
  }
}
