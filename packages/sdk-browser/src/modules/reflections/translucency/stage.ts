import { stagesPending, stagesSwapped } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { followsLast } from '../../../frame/loop/imageNumber.ts'
import { resetHistory } from '../../../gpu/core/stampOnSubmit.ts'
import {
  heldMakerOf,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { turnOnSubmit } from '../../../gpu/core/turnOnSubmit.ts'
import {
  tracedDownsampleOf,
  tracedPrimaryEventsOf,
  tracedRefractionOn,
  tracedSecondaryEventsOf,
  type TracedTranslucencyValues,
} from '../../../../../sdk-core/src/contracts/tracedTranslucencyOptions.ts'
import { tracedTranslucencyValuesOf } from '../../../lighting/reflections/wanted.ts'
import {
  TRACED_TRANSLUCENCY_COMPOSE_PASS,
  TRACED_TRANSLUCENCY_DENOISE_PASS,
  TRACED_TRANSLUCENCY_TRACE_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import { dagReadGroupEntries } from '../../../geometry/dag/shader/bindings.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { startedComputeStagesOver } from '../../../gpu/core/computeStages.ts'
import { storageTexture } from '../../../gpu/core/storageTexture.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { computeTextureEntry } from '../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { HDR_FORMAT } from '../../../scene/targetFormats.ts'
import {
  BLEND_EQUATIONS,
  COLOUR_ONLY,
  OVER,
  SCALED_BY_ALPHA,
} from '../../../materials/surface/materialBlending.ts'
import {
  TRACE_TRACED_FOG,
  TRACE_TRACED_HIT,
  TRACE_TRACED_SCENE,
} from '../../../lighting/rays/sceneTrace/tracedBindings.ts'
import {
  fullscreenDescriptor,
  listSwapped,
  preparedPipeline,
} from '../../../lighting/deferred/fullscreen.ts'
import { loadedView } from '../../../gpu/core/passTargets.ts'
import { sceneTraceGroupBinder } from '../../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import { surfaceHitReads } from '../../../lighting/surfaceAtlas/frame.ts'
import { surfaceHitImprintsEntries } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import { surfaceAtlasLightOf } from '../../../lighting/surfaceAtlas/light.ts'
import { sceneRaysOf } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { lightingPhase } from '../../../lighting/surfaceAtlas/lighting/phase.ts'
import {
  rayFogBindEntries,
  rayFogReadOf,
  type RayFogRead,
} from '../../../lighting/rays/view/rayFog.ts'
import { frontStamp } from '../../../lighting/reflections/frontLayer.ts'
import { reflectionGroup, reflectionLightView } from '../../../lighting/rays/view/group.ts'
import { reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import {
  RTT_DENOISE_BINDINGS,
  RTT_FINAL_FORMAT,
  RTT_HISTORY_FORMAT,
  RTT_PASS_ENTRIES,
  RTT_PAST_FORMAT,
  RTT_RESOLVE_ENTRY,
  RTT_RESOLVED_FORMAT,
  RTT_SPATIAL_ENTRY,
  RTT_TEMPORAL_ENTRY,
  tracedTranslucencyDenoiseProgram,
} from './denoiseWgsl.ts'
import {
  RTT_BACKGROUND_FORMAT,
  RTT_FLAG,
  RTT_PARAMS,
  RTT_RADIANCE_FORMAT,
  RTT_THROUGHPUT_FORMAT,
  RTT_TRACE_BINDINGS,
  RTT_TRACE_ENTRY,
  tracedTranslucencyEntries,
  tracedTranslucencyProgram,
  tracedTranslucencySceneEntries,
} from './traceWgsl.ts'
import { COMPOSE_BINDINGS, TRACED_TRANSLUCENCY_COMPOSE_WGSL } from './composeWgsl.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { viewState } from '../../../frame/backend/state/viewState.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { putVec4 } from '../../../gpu/core/fieldLayout.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

/** The kernel's workgroup side. */
const SIDE = 8

const composeLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D traced translucency compose',
    entries: [
      computeTextureEntry(COMPOSE_BINDINGS.radiance, 'float', '2d', GPUShaderStage.FRAGMENT),
      computeTextureEntry(COMPOSE_BINDINGS.throughput, 'float', '2d', GPUShaderStage.FRAGMENT),
    ],
  }),
)

/** The composition's two draws, compiled off the frame: the image times the throughput (and its alpha times the background left visible), then the radiance laid over it. */
const composePipelines = oncePerDevice((device: GPUDevice) => {
  const module = device.createShaderModule({
    label: 'Trillion3D traced translucency compose',
    code: TRACED_TRANSLUCENCY_COMPOSE_WGSL,
  })
  const draw = (entry: string, blend: GPUBlendState, writeMask?: number) =>
    preparedPipeline(
      device,
      fullscreenDescriptor(
        device,
        module,
        composeLayout(device),
        entry,
        [{ format: HDR_FORMAT, blend, ...(writeMask !== undefined && { writeMask }) }],
        'Trillion3D traced translucency compose',
      ),
    )
  return [
    draw('scale', { color: BLEND_EQUATIONS.multiply.color, alpha: SCALED_BY_ALPHA }),
    draw('add', { color: OVER, alpha: OVER }, COLOUR_ONLY),
  ] as const
})

/** A kernel of the trace or the denoising named `label`, compiled off the frame from `entry` of `code`: over its own group of
 *  `entries`, the reflections' group and, where given, a third of `scene`. */
function kernelOver<E extends string>(
  device: GPUDevice,
  label: string,
  entries: readonly GPUBindGroupLayoutEntry[],
  code: string,
  entry: E,
  scene?: readonly GPUBindGroupLayoutEntry[],
) {
  const layouts = [
    device.createBindGroupLayout({ label, entries }),
    reflectionLayout(device),
    ...(scene ? [device.createBindGroupLayout({ label, entries: scene })] : []),
  ]
  return { layouts, stages: startedComputeStagesOver(device, label, layouts, code, [entry]) }
}

/** The trace's kernel for the surface atlas's final light in `light`, over the graph masks `programs` its rays cut the surfaces by (the programs `maskHold.use` returns), compiled off the frame and not waited for: the raster draws the surfaces until it is. */
const traceKernel = oncePerDeviceOverPrograms(
  (device: GPUDevice, light: LightAtlasFormat, programs) => {
    const label = `Trillion3D traced translucency trace ${light} ${sceneMaskKey(programs)}`
    return kernelOver(
      device,
      label,
      tracedTranslucencyEntries(light),
      tracedTranslucencyProgram(light, programs),
      RTT_TRACE_ENTRY,
      tracedTranslucencySceneEntries(),
    )
  },
)
const traceMaker = heldMakerOf(traceKernel)

/** The denoising's three kernels (the resolve, the temporal accumulation, the spatial filter), compiled off the frame, each over its own layout. */
const denoiseKernels = oncePerDevice((device: GPUDevice) =>
  ([RTT_RESOLVE_ENTRY, RTT_TEMPORAL_ENTRY, RTT_SPATIAL_ENTRY] as const).map((entry) => ({
    entry,
    ...kernelOver(
      device,
      `Trillion3D traced translucency ${entry}`,
      RTT_PASS_ENTRIES[entry](),
      tracedTranslucencyDenoiseProgram(entry),
      entry,
    ),
  })),
)

/** The textures of one size: the trace's three (a texel a block of pixels), the resolved radiance, the history and its past, two each that take turns, and the radiance and throughput the composition reads. */
function createTextures(device: GPUDevice, size: readonly [number, number], block: number) {
  const make = (label: string, format: GPUTextureFormat, [w, h]: readonly [number, number]) =>
    storageTexture(device, `Trillion3D traced translucency ${label}`, [w, h], format)
  const trace: [number, number] = [ceilDiv(size[0], block), ceilDiv(size[1], block)]
  return {
    size: [size[0], size[1]] as const,
    block,
    trace,
    radiance: make('radiance', RTT_RADIANCE_FORMAT, trace),
    throughput: make('throughput', RTT_THROUGHPUT_FORMAT, trace),
    background: make('background', RTT_BACKGROUND_FORMAT, trace),
    resolved: make('resolved', RTT_RESOLVED_FORMAT, size),
    history: [
      make('history 0', RTT_HISTORY_FORMAT, size),
      make('history 1', RTT_HISTORY_FORMAT, size),
    ] as const,
    past: [make('past 0', RTT_PAST_FORMAT, size), make('past 1', RTT_PAST_FORMAT, size)] as const,
    finalRadiance: make('final radiance', RTT_FINAL_FORMAT, size),
    finalThroughput: make('final throughput', RTT_FINAL_FORMAT, size),
  }
}
type Textures = ReturnType<typeof createTextures>

/** Each texture of `t` handed to `give`: retired, or destroyed where its device was replaced. */
function giveTextures(t: Textures, give: (texture: GPUTexture) => void) {
  give(t.radiance)
  give(t.throughput)
  give(t.background)
  give(t.resolved)
  give(t.history[0])
  give(t.history[1])
  give(t.past[0])
  give(t.past[1])
  give(t.finalRadiance)
  give(t.finalThroughput)
}

/** A resource of a replaced device, which can run nothing more: destroyed at once. */
const destroyNow = (resource: { destroy(): void }) => resource.destroy()

/** What the stage keeps on a runtime between images. */
interface TracedTranslucencyState {
  device: GPUDevice
  textures?: Textures
  params?: GPUBuffer
  /** The history that holds the last image (0 or 1), the image it was written in (`run.viewImages`, once
   *  submitted), and what the surface atlas's hit reads were. */
  turn: 0 | 1
  lastFrame: number
  reads?: ReturnType<typeof surfaceHitReads>
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  readonly composeIdentity: ReturnType<typeof createWebgpuBindIdentity>
  traceGroup?: GPUBindGroup
  /** The resolve's group, then the temporal and spatial groups of each turn; made again when the front layer's normals are another view. */
  resolveGroup?: GPUBindGroup
  denoiseGroups: [GPUBindGroup | undefined, GPUBindGroup | undefined]
  spatialGroups: [GPUBindGroup | undefined, GPUBindGroup | undefined]
  normals?: GPUTextureView
  composeGroup?: GPUBindGroup
  readonly sceneGroup: ReturnType<typeof sceneTraceGroupBinder>
}

/** The traced translucency's images and parameters of a view let go with it, each retired with the frame that may still name it. */
const states = viewState<TracedTranslucencyState>((state) => {
  const { device } = state
  if (state.textures) giveTextures(state.textures, (texture) => retire(device, texture))
  if (state.params) retire(device, state.params)
})

/** The traced translucency's images and parameters of the view of `gpu` given back, retired with the
 *  image that may still name them — the traced reflections module's stop (`releaseReflections`):
 *  whether it held any. */
export const releaseTracedTranslucency = (gpu: { viewKey?: object }) => states.release(gpu)

/** The history `encoder` writes into the other turn, the next image's once that encoder is
 *  submitted as the image `image` (`run.images`), never where it is dropped (`commitOnSubmit`). */
function turnNextOnSubmit(
  encoder: GPUCommandEncoder,
  state: TracedTranslucencyState,
  image: number,
) {
  turnOnSubmit(encoder, state, (1 - state.turn) as 0 | 1, image)
}

/** @internal The history of the view of `gpu`: the turn that holds its last image and the image it
 *  was written in (`run.images`); none before its first trace. */
export function tracedTranslucencyHistory(gpu: { viewKey?: object }) {
  const state = states.get(gpu)
  return state && { turn: state.turn, lastFrame: state.lastFrame }
}

function stateOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let state = states.get(rt.gpu)
  if (state?.device !== device) {
    if (state?.textures) giveTextures(state.textures, destroyNow)
    state?.params?.destroy()
    state = {
      device,
      turn: 0,
      lastFrame: -2,
      identity: createWebgpuBindIdentity(),
      composeIdentity: createWebgpuBindIdentity(),
      denoiseGroups: [undefined, undefined],
      spatialGroups: [undefined, undefined],
      sceneGroup: sceneTraceGroupBinder(device),
    }
    states.set(rt.gpu, state)
  }
  return state
}

/** The image's parameters (`RTT_PARAMS`), as words and as floats over the same bytes: written in
 *  place by each image (`writeParams`) — a frame allocates none —, the queue taking them at its
 *  write. */
const paramWords = new Uint32Array(RTT_PARAMS.words)
const paramFloats = new Float32Array(paramWords.buffer)

/** Writes the image's parameters (`RTT_PARAMS`) into the stage's uniform. */
function writeParams(
  device: GPUDevice,
  state: TracedTranslucencyState,
  v: TracedTranslucencyValues,
  textures: Textures,
  rt: WebgpuPagesRuntime,
  historyValid: boolean,
) {
  const reflection = rt.gpu.reflection!
  const P = RTT_PARAMS.at
  // The rays' noise turns on the lighting's phase: a view at rest holds the canonical one.
  const { trace, block } = textures
  putVec4(paramWords, P.size, trace[0], trace[1], block, lightingPhase(rt) & 0xffff)
  const flags =
    (tracedRefractionOn(v) ? RTT_FLAG.refraction : 0) |
    (v.tracedTranslucencyNestedReflections ? RTT_FLAG.sampleReflection : 0) |
    (v.tracedTranslucencyAsOpaque ? RTT_FLAG.forceOpaque : 0)
  putVec4(paramWords, P.events, tracedPrimaryEventsOf(v), tracedSecondaryEventsOf(v), flags, 0)
  putVec4(
    paramFloats,
    P.limits,
    v.tracedTranslucencyThroughputCutoff,
    v.tracedTranslucencyRayClamp,
    reflection.frame.preExposure ?? 1,
    0,
  )
  putVec4(paramFloats, P.history, 0, 0, historyValid ? 1 : 0, 0)
  state.params ??= uniformBuffer(
    device,
    'Trillion3D traced translucency parameters',
    RTT_PARAMS.words * 4,
  )
  device.queue.writeBuffer(state.params, 0, paramWords)
}

/** The scene trace of the image the see-through surfaces' rays are cast through (`sceneRaysOf`). */
type SceneRays = NonNullable<ReturnType<typeof sceneRaysOf>>

/** The trace's kernel over the graph masks the scene trace `rays` holds, for the surface atlas's
 *  final light in `light`, once it, the denoising's `denoise` and the composition's `compose` are
 *  compiled — all three asked of the device at each call, the trace and the denoising swapped in
 *  (their landing tells `gate`) —; none before, the raster drawing the surfaces meanwhile. */
function readyTrace(
  rays: SceneRays,
  device: GPUDevice,
  light: LightAtlasFormat,
  denoise: ReturnType<typeof denoiseKernels>,
  compose: ReturnType<typeof composePipelines>,
  gate: LandingGate,
) {
  const trace = rays.sceneTrace.maskHold.use(
    'translucency reflections',
    light,
    traceMaker(device, light),
    stagesSwapped,
    stagesPending,
  )?.kernel
  // Every denoising kernel asked, whatever the others answer.
  let denoised = true
  for (let at = 0; at < denoise.length; at++)
    if (!denoise[at]!.stages.swapped(gate)) denoised = false
  // Both draws, held for the device: swapped in where not compiled, whatever the trace answers.
  const composed = listSwapped(device, compose, gate)
  const ready = trace?.stages.ready && denoised && composed
  return ready ? trace : undefined
}

/** The textures `state` holds for a view of `size` traced in blocks of `block` pixels a side: made
 *  again where either moved, the groups made over them forgotten and the history cut. */
function texturesOf(
  state: TracedTranslucencyState,
  device: GPUDevice,
  size: readonly [number, number],
  block: number,
) {
  const held = state.textures
  if (held?.size[0] === size[0] && held.size[1] === size[1] && held.block === block) return held
  // Retired, not destroyed: an image still being encoded may name them.
  if (held) giveTextures(held, (texture) => retire(device, texture))
  state.resolveGroup = undefined
  state.denoiseGroups[0] = state.denoiseGroups[1] = undefined
  state.spatialGroups[0] = state.spatialGroups[1] = undefined
  // The images in flight wrote the textures let go: none of their turns is the new history's.
  resetHistory(state, { lastFrame: -2 })
  return (state.textures = createTextures(device, size, block))
}

/** The trace's group 0 of `state` over its textures, its parameters and hit reads, the nodes of the
 *  scene trace `rays` and the lights and the fog its rays read (`lights`, `fog`: the image's own,
 *  whatever the opaque trace bound): made again where one of them moved. */
function bindTrace(
  device: GPUDevice,
  state: TracedTranslucencyState,
  trace: ReturnType<typeof traceKernel>,
  rays: SceneRays,
  lights: GPUBuffer,
  fog: RayFogRead,
) {
  const textures = state.textures!,
    reads = state.reads!.hit
  const { next } = state.identity
  next[0] = trace.layouts[0]
  next[1] = state.params
  next[2] = textures.radiance
  next[3] = textures.throughput
  next[4] = textures.background
  next[5] = rays.views.nodes
  next[6] = rays.views.frames
  next[7] = rays.views.worlds
  next[8] = rays.views.tree
  next[9] = reads.tables
  next[10] = reads.depth
  next[11] = reads.final
  next[12] = reads.instances
  next[13] = lights
  next[14] = fog.cubemap
  next[15] = fog.sampler
  if (state.identity.moved())
    state.traceGroup = device.createBindGroup({
      label: 'Trillion3D traced translucency trace',
      layout: trace.layouts[0],
      entries: [
        { binding: RTT_TRACE_BINDINGS.params, resource: { buffer: state.params! } },
        { binding: RTT_TRACE_BINDINGS.radiance, resource: textures.radiance.createView() },
        { binding: RTT_TRACE_BINDINGS.throughput, resource: textures.throughput.createView() },
        { binding: RTT_TRACE_BINDINGS.background, resource: textures.background.createView() },
        ...dagReadGroupEntries(rays.views),
        ...surfaceHitImprintsEntries(TRACE_TRACED_HIT, reads),
        { binding: TRACE_TRACED_FOG.lights, resource: { buffer: lights } },
        ...rayFogBindEntries(TRACE_TRACED_FOG, true, fog),
      ],
    })
  return state.traceGroup!
}

/** The denoising's groups of `state` for its turn (`TracedTranslucencyState.turn`): the resolve's,
 *  then the temporal and spatial ones of the turn, each made once, all made again where the front
 *  layer's normals `normals` are another view. */
function bindDenoise(
  device: GPUDevice,
  state: TracedTranslucencyState,
  normals: GPUTextureView,
  kernels: ReturnType<typeof denoiseKernels>,
) {
  const textures = state.textures!,
    turn = state.turn
  if (state.normals !== normals) {
    state.normals = normals
    state.denoiseGroups[0] = state.denoiseGroups[1] = undefined
    state.spatialGroups[0] = state.spatialGroups[1] = undefined
  }
  // Every group of the turn made: nothing to make, nothing allocated.
  if (state.resolveGroup && state.denoiseGroups[turn] && state.spatialGroups[turn]) return
  const D = RTT_DENOISE_BINDINGS
  const view = (texture: GPUTexture) => texture.createView()
  const params = { binding: D.params, resource: { buffer: state.params! } }
  state.resolveGroup ??= device.createBindGroup({
    label: 'Trillion3D traced translucency resolve',
    layout: kernels[0]!.layouts[0],
    entries: [
      params,
      { binding: D.radiance, resource: view(textures.radiance) },
      { binding: D.throughput, resource: view(textures.throughput) },
      { binding: D.background, resource: view(textures.background) },
      { binding: D.resolved, resource: view(textures.resolved) },
      { binding: D.finalThroughput, resource: view(textures.finalThroughput) },
    ],
  })
  state.denoiseGroups[turn] ??= device.createBindGroup({
    label: 'Trillion3D traced translucency temporal',
    layout: kernels[1]!.layouts[0],
    entries: [
      params,
      { binding: D.resolved, resource: view(textures.resolved) },
      { binding: D.history, resource: view(textures.history[turn]) },
      { binding: D.past, resource: view(textures.past[turn]) },
      { binding: D.normals, resource: normals },
      { binding: D.historyOut, resource: view(textures.history[1 - turn]) },
      { binding: D.pastOut, resource: view(textures.past[1 - turn]) },
    ],
  })
  state.spatialGroups[turn] ??= device.createBindGroup({
    label: 'Trillion3D traced translucency spatial',
    layout: kernels[2]!.layouts[0],
    entries: [
      params,
      { binding: D.history, resource: view(textures.history[1 - turn]) },
      { binding: D.past, resource: view(textures.past[1 - turn]) },
      { binding: D.normals, resource: normals },
      { binding: D.finalRadiance, resource: view(textures.finalRadiance) },
    ],
  })
}

/** The groups each pass of the trace binds: its group 0, the reflection's group and the scene
 *  trace's (`bindTrace`, `reflectionGroup`, `TracedTranslucencyState.sceneGroup`). */
interface TraceGroups {
  trace: GPUBindGroup
  reflection: GPUBindGroup
  scene: GPUBindGroup
}

/** The groups of the image's trace (`TraceGroups`), rewritten by each image — a frame allocates
 *  none — and put back at a session's close (`frameRecord`). */
const traceGroups = frameRecord({
  trace: undefined,
  reflection: undefined,
  scene: undefined,
} as unknown as TraceGroups)

/** The trace's pass, then the denoising's three kernels in one pass, over `state`'s textures and
 *  the groups of its turn (`bindDenoise`), for a view of `size`. */
function encodeTraceAndDenoise(
  encoder: GPUCommandEncoder,
  state: TracedTranslucencyState,
  trace: ReturnType<typeof traceKernel>,
  denoise: ReturnType<typeof denoiseKernels>,
  groups: TraceGroups,
  size: readonly [number, number],
) {
  const textures = state.textures!,
    turn = state.turn
  const traced = encoder.beginComputePass({ label: TRACED_TRANSLUCENCY_TRACE_PASS })
  traced.setPipeline(trace.stages.pipelineOf(RTT_TRACE_ENTRY))
  traced.setBindGroup(0, groups.trace)
  traced.setBindGroup(1, groups.reflection)
  traced.setBindGroup(TRACE_TRACED_SCENE.group, groups.scene)
  traced.dispatchWorkgroups(ceilDiv(textures.trace[0], SIDE), ceilDiv(textures.trace[1], SIDE))
  traced.end()
  const denoised = encoder.beginComputePass({ label: TRACED_TRANSLUCENCY_DENOISE_PASS })
  for (let pass = 0; pass < denoise.length; pass++) {
    const { entry, stages } = denoise[pass]!
    denoised.setPipeline(stages.pipelineOf(entry))
    denoised.setBindGroup(
      0,
      pass === 0
        ? state.resolveGroup!
        : pass === 1
          ? state.denoiseGroups[turn]!
          : state.spatialGroups[turn]!,
    )
    denoised.setBindGroup(1, groups.reflection)
    denoised.dispatchWorkgroups(ceilDiv(size[0], SIDE), ceilDiv(size[1], SIDE))
  }
  denoised.end()
}

/** The composition into the image's colour `colour` by its draws `compose`: the image times the
 *  throughput, then the radiance laid over it, over the final textures of `state`, for a view of
 *  `size`. */
function encodeCompose(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: TracedTranslucencyState,
  colour: GPUTextureView,
  size: readonly [number, number],
  compose: ReturnType<typeof composePipelines>,
) {
  const textures = state.textures!
  const { next: composeNext } = state.composeIdentity
  composeNext[0] = textures.finalRadiance
  composeNext[1] = textures.finalThroughput
  if (state.composeIdentity.moved())
    state.composeGroup = device.createBindGroup({
      layout: composeLayout(device),
      entries: [
        { binding: COMPOSE_BINDINGS.radiance, resource: textures.finalRadiance.createView() },
        { binding: COMPOSE_BINDINGS.throughput, resource: textures.finalThroughput.createView() },
      ],
    })
  const pass = encoder.beginRenderPass({
    label: TRACED_TRANSLUCENCY_COMPOSE_PASS,
    colorAttachments: [loadedView(colour)],
  })
  pass.setViewport(0, 0, size[0], size[1], 0, 1)
  pass.setBindGroup(0, state.composeGroup!)
  for (const draw of compose) {
    pass.setPipeline(draw.get()!)
    pass.draw(3)
  }
  pass.end()
}

/**
 * THE SEE-THROUGH SURFACES DRAWN BY RAYS, in the image's colour: where the settings say so (`tracedTranslucencyOn`) and the image has what the rays need — the scene trace the lighting made for it, the
 * front pass's depth, the lights' buffer, the kernels compiled — the three passes run on `encoder` and the raster draws of the transparents are left out; false otherwise, and the raster draws them as before.
 * The trace (`traceWgsl.ts`) casts a ray for each pixel the front layer covers (a block of `tracedDownsampleOf` pixels a side casting one, a different pixel each image), the denoising
 * (`denoiseWgsl.ts`) resolves and accumulates them, and the composition multiplies the lit image by the throughput and lays the radiance over it. The lights and the fog its rays read are
 * the image's own (`rt.lights.buffer`, `rayFogReadOf`), never the opaque trace's record: they are traced whether the reflections are or not.
 */
export function encodeTracedTranslucency(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
): boolean {
  const v = tracedTranslucencyValuesOf(rt)
  const { gpu, vis, run } = rt
  const reflection = gpu.reflection
  const depth = vis.gpuHiz?.depth()
  const lightView = reflectionLightView(rt)
  const rays = sceneRaysOf(rt.surfaceAtlas?.lighting, run.frame)
  const lights = rt.lights.buffer,
    deferred = gpu.deferred
  if (
    !v ||
    !reflection ||
    !depth ||
    !lightView ||
    !rays ||
    !lights ||
    !deferred ||
    !gpu.hdrView ||
    !vis.textures ||
    !vis.mapsSampler ||
    reflection.front.drawn !== frontStamp(run.frame)
  )
    return false
  const light = surfaceAtlasLightOf(rt, device)
  // The device's denoising kernels and composition draws, read once an image.
  const denoise = denoiseKernels(device),
    compose = composePipelines(device)
  const trace = readyTrace(rays, device, light, denoise, compose, run.gate)
  if (!trace) return false
  const state = stateOf(rt, device)
  const size = gpu.targetSize
  const textures = texturesOf(state, device, size, tracedDownsampleOf(v))
  // Its history is the image before's where that image was submitted with it (`commitOnSubmit`),
  // counted in the view's own images drawn (`run.viewImages`): a frame not drawn wrote none, nor moved
  // the count, and an image another view drew between is none of its own.
  const image = run.viewImages
  const historyValid = followsLast(state.lastFrame, image) && !reflection.frame.historyCut
  writeParams(device, state, v, textures, rt, historyValid)
  state.reads = surfaceHitReads(rt, device, state.reads, light)
  traceGroups.reflection = reflectionGroup(reflection, depth, lightView, skyLightReadOf(rt))
  const fog = rayFogReadOf(gpu, deferred.placeholders)
  traceGroups.trace = bindTrace(device, state, trace, rays, lights, fog)
  traceGroups.scene = state.sceneGroup(
    trace.layouts[TRACE_TRACED_SCENE.group],
    rays.sceneTrace,
    TRACE_TRACED_SCENE.first,
  )
  bindDenoise(device, state, reflection.front.views.normals, denoise)
  encodeTraceAndDenoise(encoder, state, trace, denoise, traceGroups, size)
  encodeCompose(device, encoder, state, gpu.hdrView, size, compose)
  run.gpuDrawCalls += 2
  turnNextOnSubmit(encoder, state, image)
  return true
}
