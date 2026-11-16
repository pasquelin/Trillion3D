import { buildComputeStages } from '../../../gpu/core/computeStages.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import {
  REFLECTION_BILATERAL_PASS,
  REFLECTION_CLEAR_PASS,
  REFLECTION_HIT_LIGHTING_PASS,
  REFLECTION_KEEP_DEPTH_PASS,
  REFLECTION_RESOLVE_PASS,
  REFLECTION_SCENE_PASS,
  REFLECTION_TEMPORAL_PASS,
  REFLECTION_TRACE_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { REFLECTION_SIDE } from '../../../lighting/reflections/constants.ts'
import { resetListIn } from '../../../gpu/dispatch/list.ts'
import { REFLECTION_GROUP } from '../../../lighting/rays/view/viewLayout.ts'
import { encodeClosureFlags } from '../../../lighting/reflections/closureFlags.ts'
import type { SurfaceBuffer } from '../../../materials/surface/surfaceBuffer.ts'
import type { ClosureSide } from '../../../lighting/reflections/closureSides.ts'
import type { ReflectionGrids } from '../../../lighting/reflections/grids.ts'
import type { ClosureTiles } from '../../../visibility/closureTiles/closureTiles.ts'
import { classifyGroups } from '../tiles.ts'
import type { MeshStageRun } from '../../../lighting/bounce/screen/meshStage.ts'
import { reflectionMeshLists } from './meshes.ts'
import { closureClassifyGroups, closureClassifyKernels, listGroups } from './closureClassify.ts'
import { closureArgsAt } from '../../../visibility/closureTiles/closureTilesWgsl.ts'
import { TRACE_MESH_GROUP, TRACE_MESH_LIST } from '../../../lighting/rays/meshTrace/stageLayout.ts'
import type { RadianceCacheStage } from '../radianceCache/stage.ts'
import {
  encodeHitLighting,
  resetHitLighting,
  type HitLightingRun,
  type LitSide,
} from '../hitLighting/stage.ts'
import { REFLECTION_HARDWARE_SCENE } from '../../../lighting/reflections/trace/traceBindings.ts'
import { hardwareTraceGroups } from './traceHardwareGroups.ts'
import {
  KERNELS,
  traceGroups,
  type TraceInputs,
  type TraceLayouts,
  type TraceResources,
} from './traceGroups.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** The kernels' entries on their module, the opaque surface's then the front one's, each compiled for its surface's layer (`REFLECTION_LAYER_WGSL`): what reads the surface's block of pixels (`reflectionBlock`) reads its own. */
const ENTRIES = {
  generate: ['generateRays', 'generateRays'],
  screen: ['traceScreen', 'traceScreen'],
  clearTracing: ['clearTracing', 'clearTracing'],
  scene: ['traceScene', 'traceScene'],
  clear: ['clearOpaque', 'clearFront'],
  resolve: ['resolveSurface', 'resolveSurface'],
  temporal: ['temporalSurface', 'temporalSurface'],
  bilateral: ['bilateralOpaque', 'bilateralFront'],
  classify: ['classifyTiles', 'classifyTiles'],
} as const

type SurfaceKernel = keyof typeof ENTRIES
const SURFACE_KERNELS = Object.keys(ENTRIES) as SurfaceKernel[]

/** The reflections' kernels on the trace's module (`REFLECTION_TRACE_SHADER`), each surface's —
 *  its classification (`../tiles.ts`) among them —, over the reflection group's layout `groupLayout`
 *  (`reflectionLayout`) and their groups 0's layouts `layouts` (`traceLayouts`), made by the caller
 *  before its first `await`, in its validation scope. */
export async function createTraceStages(
  device: GPUDevice,
  modules: { trace: GPUShaderModule },
  groupLayout: GPUBindGroupLayout,
  layouts: TraceLayouts,
) {
  const kernelLayouts = (layer: number) =>
    ({
      generate: layouts.generate,
      screen: layouts.screen,
      clearTracing: layouts.clearTracing,
      scene: layouts.scene,
      clear: layer === 0 ? layouts.clear : layouts.clearFront,
      resolve: layouts.resolve,
      temporal: layouts.temporal,
      bilateral: layer === 0 ? layouts.bilateral : layouts.bilateralFront,
      classify: layouts.classify,
    }) as const
  // The surface's layer, the pipeline's (`REFLECTION_LAYER_WGSL`): 0 the opaque, 1 the front.
  const surface = async (layer: number) => {
    const own = kernelLayouts(layer)
    const built = await Promise.all(
      SURFACE_KERNELS.map((kernel) =>
        buildComputeStages(
          device,
          [own[kernel], groupLayout],
          modules.trace,
          [ENTRIES[kernel][layer]],
          { REFLECTION_LAYER: layer },
        ).then((s) => s[ENTRIES[kernel][layer]]),
      ),
    )
    return Object.fromEntries(SURFACE_KERNELS.map((kernel, at) => [kernel, built[at]])) as Record<
      SurfaceKernel,
      GPUComputePipeline
    >
  }
  const [opaque, front, keepDepth] = await Promise.all([
    surface(0),
    surface(1),
    buildComputeStages(device, [layouts.keepDepth, groupLayout], modules.trace, ['keepDepth']),
  ])
  return {
    layouts,
    /** The reflection group's layout, which the kernels of a closure past the first (`closureClassify.ts`) are made over. */
    group: groupLayout,
    opaque,
    front,
    keepDepth: keepDepth.keepDepth,
  }
}
type TraceStages = Awaited<ReturnType<typeof createTraceStages>>

/** The scene stage that casts the opaque surface's rays through the scene's triangles, compiled (`hardwareReflectionKernels`, `../reflectionPipelines.ts`). */
interface HardwareStage {
  /** The trace of the rays through the triangles, then `pipeline` answers from what they met. */
  hit(): GPUComputePipeline
  pipeline(): GPUComputePipeline
  /** The format of the surface cache's final light the stage is for (`lightAtlasFormat`). */
  readonly light: LightAtlasFormat
  /** Whether the stage marks the hits to light again, the records of its hits being a word longer (`reflectionHitWords`). */
  readonly lit: boolean
}

/** The trace's passes, each timed alone under its label: the clear of the unused tracing tiles, the ray generation and the screen stage (the
 *  classification first, the clear then the generation before the screen march), the scene stage, the denoising — the last pass's clear
 *  over the clear tiles, then the resolve, the accumulation and the last pass over the resolve tiles, each its own pass, the depth kept for the next image last —;
 *  and their kernels. */
const PASSES = [
  { label: REFLECTION_TRACE_PASS, kernels: ['clearTracing', 'generate', 'screen'] },
  { label: REFLECTION_SCENE_PASS, kernels: ['scene'] },
  { label: REFLECTION_HIT_LIGHTING_PASS, kernels: [] },
  { label: REFLECTION_CLEAR_PASS, kernels: ['clear'] },
  { label: REFLECTION_RESOLVE_PASS, kernels: ['resolve'] },
  { label: REFLECTION_TEMPORAL_PASS, kernels: ['temporal'] },
  { label: REFLECTION_BILATERAL_PASS, kernels: ['bilateral'] },
  { label: REFLECTION_KEEP_DEPTH_PASS, kernels: [] },
] as const satisfies readonly { label: string; kernels: readonly (typeof KERNELS)[number][] }[]

/** The list each kernel is dispatched over. */
const LISTS = {
  generate: 'tracing',
  screen: 'tracing',
  clearTracing: 'clearTracing',
  scene: 'pending',
  clear: 'clear',
  resolve: 'resolve',
  temporal: 'resolve',
  bilateral: 'resolve',
} as const satisfies Record<(typeof KERNELS)[number], string>

/** The surfaces a trace answers: the opaque one alone, or the front one after it. */
const OPAQUE = ['opaque'] as const
const BOTH = ['opaque', 'front'] as const

/** Whether the resolve of `side` reads the rays of texels outside its own tile: it reconstructs from its neighbours, or its blocks are larger than a pixel. */
const readsNeighbours = (
  side: (typeof BOTH)[number],
  block: readonly [number, number],
  frontBlock: readonly [number, number],
  reconstruct: readonly [boolean, boolean],
) => {
  const blocks = side === 'opaque' ? block : frontBlock
  return reconstruct[side === 'opaque' ? 0 : 1] || blocks[0] !== 1 || blocks[1] !== 1
}

/** The classification's workgroups, written in place each image (`classifyGroups`). */
const classifying: [number, number] = [0, 0]

/** Each list's head as an image starts it, of each side the image traces: one copy a list. */
function resetHeads(
  encoder: GPUCommandEncoder,
  reflection: TraceResources,
  sides: readonly ('opaque' | 'front')[],
) {
  for (const side of sides) {
    const { lists } = side === 'opaque' ? reflection.grids : reflection.front.grids
    for (const list of lists) resetListIn(reflection.device, encoder, list)
  }
}

/** What the traced reflections of the closures past the first read of the frame: the surface record (the words and the closures' normals) and the closure tiles whose overflow regions they run over. */
export interface ClosureInputs {
  surfaces: Pick<SurfaceBuffer, 'words' | 'closureNormals' | 'closures'>
  tiles: ClosureTiles | undefined
}

/** The ranks of the closure sides traced this image, written in place each image (`closuresTraced`). */
const tracedSides: number[] = []

/** The closure sides traced this image, by their rank among the sides: those whose groups exist and whose flags were written (`encodeClosureFlags`), their lists emptied as an image starts them. */
function closuresTraced(
  encoder: GPUCommandEncoder,
  reflection: TraceResources,
  groups: readonly (unknown | undefined)[],
  closures: ClosureInputs | undefined,
  classifier: unknown,
) {
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const traced = tracedSides
  let n = 0
  const sides = reflection.closureSides?.sides
  if (closures && sides && classifier)
    for (let at = 0; at < sides.length; at++) {
      const side = sides[at]!
      if (!groups[at]) continue
      if (
        !encodeClosureFlags(
          reflection.device,
          encoder,
          closures.surfaces,
          closures.tiles,
          side.closure,
          side.flags,
          side.flagsView,
          side.lobesView,
        )
      )
        continue
      for (const list of side.grids.lists) resetListIn(reflection.device, encoder, list)
      resetListIn(reflection.device, encoder, side.marked)
      traced[n++] = at
    }
  if (traced.length !== n) traced.length = n
  return traced
}

/** The hit lighting's view of a closure past the first, kept while its textures stay. */
const litSides = new WeakMap<ClosureSide, { normals: GPUTextureView; side: LitSide }>()

/** The closure sides traced this image as the hit lighting lights them, written in place each image. */
const litScratch: LitSide[] = frameRecord([])

/** `side` as the hit lighting lights its traces: its grids and the pixels it traces for, made
 *  again when the side's grids are (the module's stop gave them back, `ClosureSide.releaseGrids`). */
export function litSideOf(side: ClosureSide, inputs: Pick<TraceInputs, 'closureNormals'>): LitSide {
  const normals = inputs.closureNormals![side.closure - 1]!
  const grids = side.grids
  let held = litSides.get(side)
  if (
    !held ||
    held.normals !== normals ||
    held.side.pixels.lobes !== side.lobesView ||
    held.side.grids !== grids
  ) {
    held = {
      normals,
      side: {
        grids,
        pixels: { flags: side.flagsView, normals, lobes: side.lobesView },
      },
    }
    litSides.set(side, held)
  }
  return held.side
}

/** The stage's two dispatches in the scene pass, before the scene stage: the first compaction over the list of the rays the screen missed, then the trace over the list it made. Group 1 is set (the reflection group). */
function dispatchReflectionMeshes(
  pass: GPUComputePassEncoder,
  groups: Record<'meshCompact' | 'meshTrace', readonly GPUBindGroup[]>,
  parity: number,
  meshes: MeshStageRun,
  lists: { pending: GPUBuffer; meshRays?: GPUBuffer },
  traced?: readonly [GPUBindGroup, GPUBindGroup],
) {
  if (!lists.meshRays) return
  dispatchMeshStage(pass, meshes.compact, groups.meshCompact[parity], traced?.[0], lists.pending)
  dispatchMeshStage(pass, meshes.trace, groups.meshTrace[parity], traced?.[1], lists.meshRays)
}

/** One dispatch of the meshes' stage `stage` over the list `over`, its texels' group `texels`: the list of the rays traced is the surface's own
 *  (`list`, a closure past the first has its grids'), else the stage's. */
function dispatchMeshStage(
  pass: GPUComputePassEncoder,
  stage: MeshStageRun['compact'],
  texels: GPUBindGroup,
  list: GPUBindGroup | undefined,
  over: GPUBuffer,
) {
  pass.setPipeline(stage.pipeline)
  pass.setBindGroup(0, texels)
  pass.setBindGroup(TRACE_MESH_GROUP, stage.group)
  pass.setBindGroup(TRACE_MESH_LIST, list ?? stage.list)
  pass.dispatchWorkgroupsIndirect(over, 0)
}

/** The mirror rays through the scene's triangles over the list `over` (`trace.ts`): the trace of the rays, then the answer from the triangles they met (the second dispatch sees the first's writes), the groups those of the surface `hit` and `answer` name. */
function dispatchHardwareScene(
  pass: GPUComputePassEncoder,
  traced: {
    stage: HardwareStage
    groups: { maskedScene: GPUBindGroup; scene: GPUBindGroup }
  },
  hit: GPUBindGroup,
  answer: GPUBindGroup,
  over: GPUBuffer,
) {
  pass.setPipeline(traced.stage.hit())
  pass.setBindGroup(0, hit)
  pass.setBindGroup(REFLECTION_HARDWARE_SCENE.group, traced.groups.maskedScene)
  pass.dispatchWorkgroupsIndirect(over, 0)
  pass.setPipeline(traced.stage.pipeline())
  pass.setBindGroup(0, answer)
  pass.setBindGroup(REFLECTION_HARDWARE_SCENE.group, traced.groups.scene)
  pass.dispatchWorkgroupsIndirect(over, 0)
}

type Kernel = (typeof KERNELS)[number]

/** The stage that casts the opaque surface's rays through the scene's triangles, and its groups for the image (`hardwareTraceGroups`). */
interface TracedScene {
  stage: HardwareStage
  groups: ReturnType<typeof hardwareTraceGroups>
}

/** One image's trace as its passes read it (`encodeReflectionTrace`). */
interface TraceRun {
  reflection: TraceResources
  stages: TraceStages
  inputs: TraceInputs
  /** The trace's groups 0 (`traceGroups`). */
  groups: ReturnType<typeof traceGroups>
  depthGroup: GPUBindGroup
  size: readonly [number, number]
  block: readonly [number, number]
  frontBlock: readonly [number, number]
  grid: readonly [number, number]
  reconstruct: readonly [boolean, boolean]
  /** The surfaces the image traces. */
  sides: typeof OPAQUE | typeof BOTH
  /** The history's parity of the image. */
  parity: number
  /** The trace through the scene's triangles, where the image has one. */
  traced: TracedScene | undefined
  meshes: MeshStageRun | undefined
  cache: RadianceCacheStage | undefined
  lit: HitLightingRun | undefined
  closures: ClosureInputs | undefined
  /** The kernels of a closure's classification, where a closure past the first is traced (`closureClassifyKernels`). */
  classifier: ReturnType<typeof closureClassifyKernels>
  /** The ranks of the closure sides traced this image (`closuresTraced`). */
  past: readonly number[]
}

/** The image's trace as its passes read it, refilled at each image: an image allocates none. */
const traceRun = frameRecord({} as TraceRun)
/** The image's trace through the scene's triangles, refilled at each image. */
const tracedScene = frameRecord({} as TracedScene)

/** `hardware` and its groups over the image's scene rays `rays`, its hits' buffers sized on `grid`. */
function tracedSceneOf(
  reflection: TraceResources,
  inputs: TraceInputs,
  rays: NonNullable<TraceInputs['rays']>,
  hardware: HardwareStage,
  grid: readonly [number, number],
) {
  tracedScene.stage = hardware
  tracedScene.groups = hardwareTraceGroups(
    reflection,
    inputs,
    rays,
    hardware.light,
    hardware.lit,
    grid,
  )
  return tracedScene
}

/** The hit lighting's lists emptied as the image starts them, the opaque surface's and those of the closure sides traced this image, where the image lights hits again. */
function resetLitSides(encoder: GPUCommandEncoder, run: TraceRun) {
  const { lit, reflection, inputs } = run
  if (!lit || !run.traced) return
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { past } = run
  for (let k = 0; k < past.length; k++)
    litScratch[k] = litSideOf(reflection.closureSides!.sides[past[k]]!, inputs)
  if (litScratch.length !== past.length) litScratch.length = past.length
  resetHitLighting(encoder, reflection, run.grid, lit.vertices, litScratch)
}

/** The kernels `kernels` of the surface `side` over its lists `grids`: the clear of the unused tracing tiles only where its resolve reads a texel of another tile; for the
 *  opaque surface, the radiance cache's limits before the screen stage, the meshes' fields stage before the scene stage and the trace through the triangles after it. */
function dispatchSurfaceKernels(
  pass: GPUComputePassEncoder,
  run: TraceRun,
  kernels: readonly Kernel[],
  side: 'opaque' | 'front',
  grids: ReflectionGrids,
) {
  const { reflection, stages, groups, parity, meshes, traced } = run
  const opaque = side === 'opaque'
  for (const kernel of kernels) {
    if (
      kernel === 'clearTracing' &&
      !readsNeighbours(side, run.block, run.frontBlock, run.reconstruct)
    )
      continue
    if (kernel === 'screen' && opaque) run.cache?.limits(pass, grids.tracing)
    if (kernel === 'scene' && opaque && meshes)
      dispatchReflectionMeshes(pass, groups.opaque, parity, meshes, reflection.grids)
    pass.setPipeline(stages[side][kernel])
    pass.setBindGroup(0, groups[side][kernel][parity])
    pass.dispatchWorkgroupsIndirect(grids[LISTS[kernel]], 0)
    if (kernel === 'scene' && opaque && traced)
      dispatchHardwareScene(pass, traced, traced.groups.hits, traced.groups.opaque, grids.refined)
  }
}

/** What the pass `label` runs for the surface `side`: its tiles classified over the grid of this image's blocks in the trace pass, the opaque surface's hits lit
 *  again in the hit lighting pass, its kernels `kernels`, and the opaque surface's reads of the radiance cache in the scene pass. */
function encodeSurface(
  pass: GPUComputePassEncoder,
  run: TraceRun,
  label: string,
  kernels: readonly Kernel[],
  side: 'opaque' | 'front',
) {
  const { reflection, inputs, lit, traced } = run
  const opaque = side === 'opaque'
  const grids = opaque ? reflection.grids : reflection.front.grids
  if (label === REFLECTION_TRACE_PASS) {
    pass.setPipeline(run.stages[side].classify)
    pass.setBindGroup(0, run.groups[side].classify[run.parity])
    classifyGroups(run.size, opaque ? run.block : run.frontBlock, classifying)
    pass.dispatchWorkgroups(classifying[0], classifying[1])
  }
  if (label === REFLECTION_HIT_LIGHTING_PASS && opaque && lit && traced && inputs.rays)
    encodeHitLighting(
      pass,
      lit,
      reflection,
      inputs,
      inputs.rays,
      'opaque',
      traced.groups,
      run.grid,
      run.depthGroup,
    )
  dispatchSurfaceKernels(pass, run, kernels, side, grids)
  // The rays that met nothing within the distance the cache shortened them to, given the cache's light (`../../../lighting/reflections/radianceCache/wgsl.ts`).
  if (label === REFLECTION_SCENE_PASS && opaque) run.cache?.reads(pass, grids.tracing)
}

/** The tiles of the closure `side`'s overflow tiles alone: their tracing tiles marked, listed, and classified (`closureClassify.ts`). */
function classifyClosure(pass: GPUComputePassEncoder, run: TraceRun, side: ClosureSide) {
  const classifier = run.classifier!
  const tiles = run.closures!.tiles!
  const tiled = closureClassifyGroups(
    run.reflection.device,
    classifier.layouts,
    side,
    run.inputs.closureNormals![side.closure - 1]!,
    side.lobesView,
    tiles,
  )
  pass.setPipeline(classifier.mark)
  pass.setBindGroup(0, tiled.mark)
  pass.dispatchWorkgroupsIndirect(tiles.args, closureArgsAt(side.closure))
  pass.setPipeline(classifier.list)
  pass.setBindGroup(0, tiled.list)
  pass.dispatchWorkgroups(listGroups(run.grid))
  pass.setPipeline(classifier.classify)
  pass.setBindGroup(0, tiled.classify)
  pass.dispatchWorkgroupsIndirect(side.marked, 0)
}

/** The kernels `kernels` of the closure side of rank `at`, the opaque surface's over the closure's own groups and lists, its scene path the opaque surface's: the
 *  meshes' fields stage, the radiance cache's limits, the triangles' trace. */
function dispatchClosureKernels(
  pass: GPUComputePassEncoder,
  run: TraceRun,
  kernels: readonly Kernel[],
  side: ClosureSide,
  at: number,
) {
  const { reflection, stages, parity, meshes, traced } = run
  const own = run.groups.closures[at]!
  const { grids } = side
  for (const kernel of kernels) {
    if (
      kernel === 'clearTracing' &&
      !readsNeighbours('opaque', run.block, run.frontBlock, run.reconstruct)
    )
      continue
    if (kernel === 'screen') run.cache?.limits(pass, grids.tracing)
    if (kernel === 'scene' && meshes) {
      const listed = reflectionMeshLists(stages.layouts, reflection.device, grids.meshRays!)
      if (listed) dispatchReflectionMeshes(pass, own, parity, meshes, grids, listed)
    }
    pass.setPipeline(stages.opaque[kernel])
    pass.setBindGroup(0, own[kernel][parity])
    pass.dispatchWorkgroupsIndirect(grids[LISTS[kernel]], 0)
    if (kernel === 'scene' && traced) {
      const answer = traced.groups.closures[at]
      if (answer) dispatchHardwareScene(pass, traced, answer.hits, answer.surface, grids.refined)
    }
  }
}

/** What the pass `label` runs for the closure side of rank `at`: its tiles classified over its overflow tiles in the trace pass, its hits lit again in the hit
 *  lighting pass, its kernels `kernels`, and its reads of the radiance cache in the scene pass. */
function encodeClosure(
  pass: GPUComputePassEncoder,
  run: TraceRun,
  label: string,
  kernels: readonly Kernel[],
  at: number,
) {
  const { reflection, inputs, lit, traced } = run
  const side = reflection.closureSides!.sides[at]!
  if (label === REFLECTION_TRACE_PASS) classifyClosure(pass, run, side)
  if (label === REFLECTION_HIT_LIGHTING_PASS && lit && traced && inputs.rays)
    encodeHitLighting(
      pass,
      lit,
      reflection,
      inputs,
      inputs.rays,
      litSideOf(side, inputs),
      traced.groups,
      run.grid,
      run.depthGroup,
    )
  dispatchClosureKernels(pass, run, kernels, side, at)
  if (label === REFLECTION_SCENE_PASS) run.cache?.reads(pass, side.grids.tracing)
}

/** The pass `label` of the image's trace (`PASSES`) on `encoder`: opened, its kernels `kernels` run for each surface then each closure side traced, the depth
 *  kept in the last, and ended. The hit lighting pass exists only for an image that lights hits again. */
function encodeTracePass(
  encoder: GPUCommandEncoder,
  run: TraceRun,
  label: string,
  kernels: readonly Kernel[],
) {
  if (label === REFLECTION_HIT_LIGHTING_PASS && !(run.lit && run.traced && run.inputs.rays)) return
  const pass = encoder.beginComputePass({ label })
  // The depth pyramid's group, every kernel's: set once, kept across their pipelines.
  pass.setBindGroup(REFLECTION_GROUP, run.depthGroup)
  for (const side of run.sides) encodeSurface(pass, run, label, kernels, side)
  for (const at of run.past) encodeClosure(pass, run, label, kernels, at)
  // The depth this image's march walked (`reflectionKeptDepth`, `../../../lighting/reflections/past.ts`: the opaque one, the nearest transparent folded over it where the image folds the transparents), kept after every kernel that reads the last image's, for the next image's hits.
  if (label === REFLECTION_KEEP_DEPTH_PASS) {
    pass.setPipeline(run.stages.keepDepth)
    pass.setBindGroup(0, run.groups.keepDepth)
    pass.dispatchWorkgroups(
      ceilDiv(run.size[0], REFLECTION_SIDE),
      ceilDiv(run.size[1], REFLECTION_SIDE),
    )
  }
  pass.end()
}

/** A closure whose layers no trace wrote yet reads the first closure's, which the trace just wrote; one traced has its own from then on. Where no surface has the
 *  closure (`closures` none) no pixel reads its layers: nothing is copied. */
function copyUnwrittenClosures(encoder: GPUCommandEncoder, run: TraceRun) {
  const closureSides = run.closures ? run.reflection.closureSides?.sides : undefined
  for (let at = 0; closureSides && at < closureSides.length; at++) {
    const side = closureSides[at]!
    if (run.past.includes(at)) side.written = true
    else if (!side.written) side.copyFirst(encoder)
  }
}

/**
 * The reflections of the pixels of `size` in the trace's three passes on `encoder` (`PASSES`), each
 * opened, filled and ended in turn (`trace.ts`): for the opaque surface — and, with `front`, the image's
 * front pass having written a reflecting surface, for the front one —, its lists emptied on the encoder,
 * its tiles classified (`../tiles.ts`) over the grid of this image's blocks, its rays generated (the kernel `generateRays`, after the clear of the
 * unused tiles, as the reference's pass of its own is) and traced on the screen; the rays the screen missed traced through the scene; then resolved, accumulated and filtered
 * over the resolve tiles, and answered by the field over the clear ones. Every kernel after the
 * classification is dispatched indirectly: over a list of tiles, the scene stage over the rays missed.
 * `depthGroup` is the reflection group over the depth pyramid, `block` the blocks of pixels a grid texel
 * traces, across and down (the level's row), `frontBlock` the front layer's, `grid` the grid this image uses (`usedAxis` of them along each axis: what the buffers of the scene stage's hits and of the hit lighting are sized on), `reconstruct` whether the opaque surface's and
 * the front one's resolve reads the neighbours' rays. The clear of the unused tracing tiles runs only where a resolve reads
 * a texel of another tile: a surface reconstructing, or tracing for blocks larger than one pixel. With `hardware` and the scene
 * trace of the image (`inputs.rays`) the opaque surface's and the closures' scene stages are followed by the program that casts the mirror rays the
 * march listed through the scene's triangles (`../sceneTraceHardware.ts`), over its own groups (`traceHardwareGroups.ts`). With `meshes` (`meshes.ts`) the opaque surface's scene pass starts with the meshes' fields stage over the
 * rays the screen missed. With `cache` (`../radianceCache/stage.ts`) the opaque surface's rays are shortened before the screen stage and the ones that met nothing
 * within their distance read the radiance cache after the scene stage. The history's parity turns every call.
 * With `closures` and the sides of the closures past the first (`TraceResources.closureSides`), each such closure is traced after the opaque surface, by the same
 * kernels over its own textures (the reference's `Reflections.cpp:1511-1823`, a classification, a trace and a resolve for each closure of the overflow region): its flags written first, over its
 * overflow tiles (`closureFlags.ts`); its tiles classified over those overflow tiles (`closureClassify.ts`: marked, listed, classified), not over the grid; and its scene path is the opaque surface's:
 * the meshes' fields stage, the radiance cache's limits and reads, the trace through the triangles and the hit lighting, each over the closure's own lists. A closure no trace has written
 * yet gets the first closure's layers (`ClosureSide.copyFirst`).
 */
export function encodeReflectionTrace(
  encoder: GPUCommandEncoder,
  reflection: TraceResources,
  stages: TraceStages,
  inputs: TraceInputs,
  depthGroup: GPUBindGroup,
  size: readonly [number, number],
  block: readonly [number, number],
  frontBlock: readonly [number, number],
  grid: readonly [number, number],
  reconstruct: readonly [boolean, boolean],
  front: boolean,
  hardware?: HardwareStage,
  meshes?: MeshStageRun,
  cache?: RadianceCacheStage,
  lit?: HitLightingRun,
  closures?: ClosureInputs,
) {
  const run = traceRun
  run.reflection = reflection
  run.stages = stages
  run.inputs = inputs
  run.depthGroup = depthGroup
  run.size = size
  run.block = block
  run.frontBlock = frontBlock
  run.grid = grid
  run.reconstruct = reconstruct
  run.meshes = meshes
  run.cache = cache
  run.lit = lit
  run.closures = closures
  run.groups = traceGroups(reflection, stages, stages.layouts, inputs)
  run.traced =
    hardware && inputs.rays
      ? tracedSceneOf(reflection, inputs, inputs.rays, hardware, grid)
      : undefined
  reflection.trace.parity ^= 1
  run.parity = reflection.trace.parity
  run.sides = front ? BOTH : OPAQUE
  resetHeads(encoder, reflection, run.sides)
  run.classifier =
    closures && reflection.closureSides?.sides.length
      ? closureClassifyKernels(reflection.device, stages.group)
      : undefined
  run.past = closuresTraced(encoder, reflection, run.groups.closures, closures, run.classifier)
  resetLitSides(encoder, run)
  for (const { label, kernels } of PASSES) encodeTracePass(encoder, run, label, kernels)
  copyUnwrittenClosures(encoder, run)
}
