import { CENTIMETRES_PER_METRE } from '../../../../../../sdk-core/src/page/format.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { waterFrontOf } from '../../../../modules/water/engine.ts'
import { dagReadGroupEntries } from '../../../../geometry/dag/shader/bindings.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { skyLightReadOf } from '../../../../frame/render/skyLightState.ts'
import { startedComputeStages } from '../../../../gpu/core/computeStages.ts'
import { oncePerDevice, oncePerDeviceKey } from '../../../../gpu/core/oncePerDevice.ts'
import type { LightAtlasFormat } from '../../../../gpu/core/lightAtlasFormat.ts'
import { skyLightReadBindEntries } from '../../../../modules/sky/read/engine.ts'
import { sceneTraceGroupBinder } from '../../../rays/sceneTrace/sceneTraceGroup.ts'
import {
  heldMakerOf,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
} from '../../../rays/sceneTrace/sceneMaskPrograms.ts'
import { stagesPending, stagesReady } from '../../../rays/sceneTrace/sceneMaskHold.ts'
import { rayFogBindEntries, rayFogReadOf } from '../../../rays/view/rayFog.ts'
import { sceneRaysOf } from '../../lighting/surfaceLighting.ts'
import { surfaceHitReads } from '../../frame.ts'
import { surfaceHitCardsEntries } from '../../hitWgsl.ts'
import { surfaceCacheLightOf } from '../../light.ts'
import { VISUALIZE_LAST_USED_MODES, visualizeLabelOf, type TileRect } from '../../visualizeModes.ts'
import type { ProbeDebug } from '../probeTables.ts'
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
  HARDWARE_FLAG,
  HARDWARE_PARAMS,
  hardwareDispatchOf,
  hardwareParamsOf,
  hardwareRayWords,
  hardwareTileWords,
  hardwareTiles,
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
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'

const LABEL = 'Trillion3D debug scene visualization triangles'
/** The shortest trace the view asks for, in centimetres, and the longest. */
const MIN_TRACE = 0.01
const MAX_TRACE = 1048576

const listStages = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: `${LABEL} lists`,
    entries: rayListLayoutEntries(),
  })
  return {
    layout,
    stages: startedComputeStages(
      device,
      `${LABEL} lists`,
      device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      device.createShaderModule({ label: `${LABEL} lists`, code: rayListWgsl }),
      RAY_LIST_ENTRIES,
    ),
  }
})

/** The trace's kernel over the graph masks `programs` its rays cut the surfaces by. */
const traceStages = oncePerDeviceOverPrograms((device: GPUDevice, _key: 'trace', programs) => {
  const label = `${LABEL} trace ${sceneMaskKey(programs)}`
  const layouts = [
    device.createBindGroupLayout({ label, entries: hardwareTraceEntries() }),
    device.createBindGroupLayout({ label, entries: hardwareTraceSceneEntries() }),
  ]
  return {
    layouts,
    stages: startedComputeStages(
      device,
      label,
      device.createPipelineLayout({ bindGroupLayouts: layouts }),
      device.createShaderModule({ label, code: hardwareTraceWgsl(programs) }),
      [HARDWARE_TRACE_ENTRY],
    ),
  }
})

/** The maker of the trace's kernel for a device, as the mask hold takes it (`maskHold.use`): one function a device, not one an image. */
const traceMaker = heldMakerOf(traceStages)

/** The shading kernel for the format the light is stored in, the mode, and whether the draw writes the cache's feedback and the emission is compressed. */
const answerStages = oncePerDeviceKey((device: GPUDevice, key: string) => {
  const [light, mode, feedback, compressed] = key.split('|') as [
    LightAtlasFormat,
    string,
    string,
    string,
  ]
  const label = `${LABEL} answer ${key}`
  const layout = device.createBindGroupLayout({
    label,
    entries: hardwareAnswerEntries(Number(mode), light, feedback === 'true', compressed === 'true'),
  })
  return {
    layout,
    stages: startedComputeStages(
      device,
      label,
      device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      device.createShaderModule({
        label,
        code: hardwareAnswerWgsl(light, Number(mode), feedback === 'true', compressed === 'true'),
      }),
      [HARDWARE_ANSWER_ENTRY],
    ),
  }
})

/** A storage buffer of `bytes` at least: `held` where it is large enough, else one made in its
 *  place. */
function sizedBuffer(device: GPUDevice, held: GPUBuffer | undefined, label: string, bytes: number) {
  if (held && held.size >= bytes) return held
  retireOrDestroy(device, held)
  return device.createBuffer({
    label: `${LABEL} ${label}`,
    size: bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
}

/** What the scene view's triangle trace keeps between images (`createSceneHardware`): its target,
 *  the words of its parameters, the buffers of its tiles and rays, and the binder of the scene's
 *  group. */
interface HardwareKept {
  readonly target: HardwareTarget
  readonly words: Uint32Array<ArrayBuffer>
  tiles?: GPUBuffer
  work?: GPUBuffer
  readonly sceneGroup: ReturnType<typeof sceneTraceGroupBinder>
}

/** One draw of the image through the triangles (`SceneHardware.encode`): the mode `mode`, over
 *  `rect` of `display` of `size`, traced as far as `maxTrace` centimetres. */
interface HardwareDraw {
  readonly display: GPUTextureView
  readonly size: readonly [number, number]
  readonly view: ProbeDebug
  readonly draw: number
  readonly mode: number
  readonly rect: TileRect
  readonly tiled: boolean
  readonly maxTrace: number
}

/** The scene's rays the lighting made for the image, as the trace reads them. */
type SceneRays = NonNullable<ReturnType<typeof sceneRaysOf>>
/** The trace's kernel: its layouts and stages (`traceStages`). */
type TraceKernel = ReturnType<typeof traceStages>

/** The uniform of the draw, written with its parameters (`hardwareParamsOf`). */
function hardwareParameters(
  kept: HardwareKept,
  call: HardwareDraw,
  draws: readonly [number, number],
  rays: SceneRays,
  fog: { heightFog: boolean; fogSkyDistance: number },
  baked: boolean,
) {
  const { view, rect, maxTrace, tiled, size } = call
  return kept.target.paramsOf(
    call.draw,
    hardwareParamsOf(kept.words, {
      draw: draws,
      display: size,
      rect,
      trace: [
        clamp(view.sceneMinTrace, MIN_TRACE, 1000) / CENTIMETRES_PER_METRE,
        clamp(maxTrace, MIN_TRACE, MAX_TRACE) / CENTIMETRES_PER_METRE,
        rays.depthBias,
        rays.minHitDistance,
      ],
      flags:
        (view.sceneHiRes ? HARDWARE_FLAG.hiRes : 0) |
        (fog.heightFog ? HARDWARE_FLAG.fog : 0) |
        (tiled ? HARDWARE_FLAG.tiled : 0),
      tonemap: view.sceneToneMap && baked,
      culling: view.sceneCulling,
      fogSky: fog.fogSkyDistance,
    }),
  )
}

/** What the groups of a draw bind: the uniform, the tiles and rays, the target's textures, the
 *  lit view, the lights, the composition's table, the scene's rays and the kernels. */
interface HardwareBinds {
  readonly parameters: GPUBuffer
  readonly tiles: GPUBuffer
  readonly work: GPUBuffer
  readonly textures: ReturnType<HardwareTarget['texturesOf']>
  readonly deferred: NonNullable<WebgpuPagesRuntime['gpu']['deferred']>
  readonly lights: GPUBuffer
  readonly tone: NonNullable<ReturnType<typeof visualizeTonemapBindings>>
  readonly rays: SceneRays
  readonly lists: ReturnType<typeof listStages>
  readonly trace: TraceKernel
  readonly answer: ReturnType<typeof answerStages>
  readonly hit: ReturnType<typeof hardwareAnswerHit>
  readonly reads: ReturnType<typeof surfaceHitReads>
}

/** The groups of the draw's three kernels and of the scene. */
function hardwareGroups(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: HardwareKept,
  {
    parameters,
    tiles,
    work,
    textures,
    deferred,
    lights,
    tone,
    rays,
    lists,
    trace,
    answer,
    hit,
    reads,
  }: HardwareBinds,
) {
  const bind = (group: GPUBindGroupLayout, entries: GPUBindGroupEntry[]) =>
    device.createBindGroup({ label: LABEL, layout: group, entries })
  const L = RAY_LIST_BINDINGS
  const listGroup = bind(lists.layout, [
    { binding: L.params, resource: { buffer: parameters } },
    { binding: L.tiles, resource: { buffer: tiles } },
    { binding: L.rays, resource: { buffer: work } },
  ])
  const traceGroup = bind(trace.layouts[0]!, [
    { binding: T.params, resource: { buffer: parameters } },
    { binding: T.rays, resource: { buffer: work } },
    { binding: T.hits, resource: textures.hits!.createView() },
    { binding: T.view, resource: { buffer: deferred.uniform } },
    ...dagReadGroupEntries(rays.views),
  ])
  const scene = kept.sceneGroup(
    trace.layouts[HARDWARE_TRACE_SCENE.group]!,
    rays.sceneTrace,
    HARDWARE_TRACE_SCENE.first,
  )
  const fogRead = rayFogReadOf(rt.gpu, deferred.placeholders)
  const answerGroup = bind(answer.layout, [
    { binding: A.params, resource: { buffer: parameters } },
    { binding: A.rays, resource: { buffer: work } },
    { binding: A.hits, resource: textures.hits!.createView() },
    { binding: A.radiance, resource: textures.radiance!.createView() },
    ...tone.resources.map((resource, k) => ({ binding: A.tone + k, resource })),
    ...skyLightReadBindEntries(A.sky, skyLightReadOf(rt)),
    ...surfaceHitCardsEntries(hit, reads.hit),
    { binding: A.lights, resource: { buffer: lights } },
    ...rayFogBindEntries(HARDWARE_ANSWER_FOG, true, fogRead),
  ])
  return { listGroup, traceGroup, scene, answerGroup }
}

/** The draw's kernels in one pass: the tiles and rays listed, traced, and shaded. */
function dispatchHardware(
  encoder: GPUCommandEncoder,
  mode: number,
  draws: readonly [number, number],
  { lists, trace, answer }: Pick<HardwareBinds, 'lists' | 'trace' | 'answer'>,
  groups: ReturnType<typeof hardwareGroups>,
) {
  const [across, down] = hardwareTiles(draws)
  const [dispatchX, dispatchY] = hardwareDispatchOf(draws)
  const pass = encoder.beginComputePass({ label: `${LABEL} ${visualizeLabelOf(mode) ?? mode}` })
  pass.setPipeline(lists.stages.pipelineOf(RAY_LIST_ENTRIES[0]))
  pass.setBindGroup(0, groups.listGroup)
  pass.dispatchWorkgroups(across, down)
  pass.setPipeline(lists.stages.pipelineOf(RAY_LIST_ENTRIES[1]))
  pass.dispatchWorkgroups(dispatchX, dispatchY)
  pass.setPipeline(trace.stages.pipelineOf(HARDWARE_TRACE_ENTRY))
  pass.setBindGroup(0, groups.traceGroup)
  pass.setBindGroup(HARDWARE_TRACE_SCENE.group, groups.scene)
  pass.dispatchWorkgroups(dispatchX, dispatchY)
  pass.setPipeline(answer.stages.pipelineOf(HARDWARE_ANSWER_ENTRY))
  pass.setBindGroup(0, groups.answerGroup)
  pass.dispatchWorkgroups(dispatchX, dispatchY)
  pass.end()
}

/**
 * Draws the draw `call` of the image through the triangles; false when the image cannot (the lighting made no scene trace for it, the cache's lighting is not there, a kernel is still
 * compiling) and the march of the field draws it instead.
 */
function encodeSceneHardware(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: HardwareKept,
  encoder: GPUCommandEncoder,
  call: HardwareDraw,
) {
  const { gpu } = rt
  const { target } = kept
  const { view, mode, rect } = call
  const tone = visualizeTonemapBindings(rt)
  const deferred = gpu.deferred
  const reflection = gpu.reflection
  const lights = rt.lights.buffer
  const rays = sceneRaysOf(rt.surfaceCache?.lighting, rt.run.frame)
  if (!tone || !deferred || !reflection || !lights || !rays || !target.ready) return false
  const light = surfaceCacheLightOf(rt, device)
  const feedback = view.sceneSurfaceCacheFeedback && VISUALIZE_LAST_USED_MODES.includes(mode)
  const compressed = !!rt.surfaceCache?.atlases?.compressed
  const lists = listStages(device)
  const trace = rays.sceneTrace.maskHold.use(
    'scene debug hardware',
    '',
    traceMaker(device, 'trace'),
    stagesReady,
    stagesPending,
  )?.kernel
  const answer = answerStages(device, `${light}|${mode}|${feedback}|${compressed}`)
  if (!lists.stages.ready || !trace?.stages.ready || !answer.stages.ready) return false
  const fog = reflection.settings(rt.context, waterFrontOf(rt))
  const draws = [rect.width, rect.height] as const
  const textures = target.texturesOf(draws, true)
  const parameters = hardwareParameters(kept, call, draws, rays, fog, tone.baked)
  const tiles = (kept.tiles = sizedBuffer(
    device,
    kept.tiles,
    'tiles',
    hardwareTileWords(draws) * 4,
  ))
  const work = (kept.work = sizedBuffer(device, kept.work, 'rays', hardwareRayWords(draws) * 4))
  encoder.clearBuffer(tiles, 0, 4)
  encoder.clearBuffer(work, 0, 4)
  const reads = surfaceHitReads(rt, device, undefined, light)
  const hit = hardwareAnswerHit(mode, feedback, compressed)
  const kernels = { lists, trace, answer }
  const binds = { parameters, tiles, work, textures, deferred, lights, tone, rays, hit, reads }
  const groups = hardwareGroups(rt, device, kept, { ...binds, ...kernels })
  dispatchHardware(encoder, mode, draws, kernels, groups)
  target.blit(encoder, call.display, rect, parameters)
  return true
}

/** The pass that traces the scene view through the scene's triangles: it lists the tiles and the rays of a draw, traces them, shades what they meet and lays the result over the display. */
export function createSceneHardware(device: GPUDevice, target: HardwareTarget) {
  const kept: HardwareKept = {
    target,
    words: new Uint32Array(HARDWARE_PARAMS.words),
    sceneGroup: sceneTraceGroupBinder(device),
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
      encodeSceneHardware(rt, device, kept, encoder, {
        display,
        size,
        view,
        draw,
        mode,
        rect,
        tiled,
        maxTrace,
      }),
    dispose() {
      kept.tiles?.destroy()
      kept.work?.destroy()
    },
  }
}
