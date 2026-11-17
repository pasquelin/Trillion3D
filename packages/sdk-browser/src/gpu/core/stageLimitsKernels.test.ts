// The reflections', the depth pyramid's, the cut's, the decode's, the bins' and the surface cache's kernels fit
// WebGPU's default limits as the lighting's and the blends' programs do (`stageLimits.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createReflectionPipelines,
  hardwareOwnRayKernels,
  hardwareReflectionKernels,
  hitLightingKernels,
} from '../../modules/reflections/kit.fixture.ts'
import { reflectionSceneLayout, reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { createHizPipelines } from '../../visibility/hiz/gpu/pipelines.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { dagBindEntries } from '../../geometry/dag/shader/bindings.ts'
import { createGpuDecode } from '../../visibility/decode/decode.ts'
import { createBinStages } from '../../visibility/bins/bins.ts'
import { createClusterMeasure } from '../../geometry/dag/info/measure.ts'
import { createDeformationCompute } from '../../modules/deformation/kit.fixture.ts'
import { dagDeviceRefusal } from '../../geometry/dag/deviceRefusal.ts'
import { cameraCutBuffers } from '../../geometry/dag/bufferTable.ts'
import type { PackedDag } from '../../geometry/dag/types.ts'
import { TREE_REFIT_WGSL } from '../../geometry/dag/tree/treeRefitWgsl.ts'
import { TREE_LEAVES_WGSL } from '../../placement/tree/treeLeavesWgsl.ts'
import { ROOT_BOXES_WGSL } from '../../placement/roots/rootBoxesWgsl.ts'
import { COMPOSE_ROOTS_WGSL, COMPOSE_WORLDS_WGSL } from '../../placement/compose/gpuComposeWgsl.ts'
import { wgslComputeLayout } from './wgslBindings.fixture.ts'
import { storageBufferCount, withinDefaults } from './stageLimits.fixture.ts'
import { RAY_QUERY_WGSL } from '../../lighting/rays/rayQueryWgsl.ts'
import {
  cacheFixupProgram,
  cacheLitMaker,
  cacheSplatProgramOf,
  cacheTracedProgramOf,
  kernelShapeOf,
  probeLitKey,
  probeLitMaker,
  screenProbeSources,
  temporalEntries,
  tracedCacheKernels,
  tracedSceneKernel,
  YOUNG_BINDINGS,
  YOUNG_COPY_BINDINGS,
} from '../../modules/bounce/kit.fixture.ts'
import { DEFORM_INDEX_SHADER } from '../../lighting/rays/deformIndexWgsl.ts'
import { SCENE_TRACE_PROBE } from '../../lighting/rays/sceneTrace/sceneTraceProbe.fixture.ts'
import { NO_SCENE_MASKS } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'
import { SCENE_CULL_WGSL } from '../../lighting/rays/sceneTrace/sceneCullWgsl.ts'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
const CACHE_FIXUP_PROGRAM = cacheFixupProgram(WORD_LIGHT_FORMAT)
const CACHE_TRACED_PROGRAM = cacheTracedProgramOf(WORD_LIGHT_FORMAT)
const CACHE_SPLAT_PROGRAM = cacheSplatProgramOf(WORD_LIGHT_FORMAT)

test("the reflections' and the depth pyramid's kernels fit WebGPU's defaults", async () => {
  const { device, pipelineLayouts: layouts } = fakeDevice()
  // The trace binds the reflection group (`reflectionLayout`) beside its own: the radiance
  // pyramid one texture, level 0 its opaque and front depths in one (`hizDepthEntries`).
  assert.ok(await createReflectionPipelines(device), 'the reflection kernels build')
  assert.ok(await createHizPipelines(device), 'the depth pyramid kernels build')
  withinDefaults(layouts, 'the reflections and the depth pyramid')
})

/** The entries of the compute pipelines a fake device was asked for. */
const entriesOf = (pipelines: GPUComputePipelineDescriptor[]) =>
  pipelines.map(({ compute }) => compute.entryPoint)

// Mutant: the own rays' kernels compiled with the scene stage (it is ready only once they are, and they compile where no own ray runs).
test("the reflections' scene stage through the scene's triangles fits WebGPU's defaults: the trace of its rays (the cut's tables, the reflection group, the scene trace with its any-hit test) and its answer (the cache, the fog, the reflection group, the scene trace)", () => {
  const { device, pipelineLayouts: layouts, computePipelines } = fakeDevice()
  hardwareReflectionKernels(device, WORD_LIGHT_FORMAT)
  assert.equal(layouts.length, 2)
  assert.deepEqual(entriesOf(computePipelines), ['traceSceneHit', 'traceScene'], 'its two alone')
  withinDefaults(layouts, 'the reflection scene stage through the scene triangles')
})

// Mutant: the round's group left out of the own rays' trace (its layout then holds no binding of the round it reads).
test("the own rays of the outlines fit WebGPU's defaults apart from the scene stage: the marking on the trace's groups, their trace and their answer on the trace's and the answer's with the round's group", () => {
  const { device, pipelineLayouts: layouts, computePipelines } = fakeDevice()
  hardwareOwnRayKernels(device, WORD_LIGHT_FORMAT)
  assert.deepEqual(entriesOf(computePipelines), ['markOwnRays', 'traceOwnHit', 'traceOwnAnswer'])
  assert.deepEqual(
    layouts.map(({ bindGroupLayouts }) => [...bindGroupLayouts].length),
    [3, 4, 4],
  )
  withinDefaults(layouts, 'the own rays of the outlines')
})

test("the reflections' hit lighting fits WebGPU's defaults: the scene stage with its marking, the compaction, the sort and the two lit passes (eight storage buffers each at most)", () => {
  const { device, pipelineLayouts: layouts } = fakeDevice()
  hardwareReflectionKernels(device, WORD_LIGHT_FORMAT, undefined, true)
  hitLightingKernels(device, WORD_LIGHT_FORMAT)
  // The trace and its answer, then the compaction, its dispatch, the copy, the sort's arguments and the sort, and the first and second passes.
  assert.equal(layouts.length, 2 + 5 + 2)
  withinDefaults(layouts, 'the reflection hit lighting')
  for (const layout of layouts.slice(-2))
    assert.ok(
      (storageBufferCount(layout) ?? 0) <= 8,
      'a lit pass binds at most eight storage buffers',
    )
})

// Mutant: a second group of the round bound by a round's lit passes (`extra: [round, round]`) — a fifth group, past the four a device grants.
test("the own rays' rounds under the hit lighting fit WebGPU's defaults: past their marking, trace and answer, a round's list passes and its two lit passes on the hit lighting's groups with the round's (four groups, eight storage buffers each at most)", () => {
  const { device, pipelineLayouts: layouts, computePipelines } = fakeDevice()
  hardwareOwnRayKernels(device, WORD_LIGHT_FORMAT, undefined, true)
  assert.deepEqual(entriesOf(computePipelines).slice(-2), ['litDirectOwn', 'litFinishOwn'])
  assert.deepEqual(
    layouts.map(({ bindGroupLayouts }) => [...bindGroupLayouts].length),
    [3, 4, 4, 1, 1, 1, 1, 1, 1, 4, 4],
  )
  withinDefaults(layouts, 'the own rays under the hit lighting')
  for (const layout of layouts.slice(-2))
    assert.ok((storageBufferCount(layout) ?? 0) <= 8, 'a round’s lit pass binds at most eight')
})

test("the cut's programs fit WebGPU's default limits, whatever the world", () => {
  // The culling's one layout, whatever the device splits nothing: its tables are record tables.
  withinDefaults([{ bindGroupLayouts: [{ entries: dagBindEntries() }] as never }], 'the culling')
  for (const [name, text] of [
    ['the refit', TREE_REFIT_WGSL],
    ['the tree leaves', TREE_LEAVES_WGSL],
    ['the root boxes', ROOT_BOXES_WGSL],
    ['the compose roots', COMPOSE_ROOTS_WGSL],
    ['the compose worlds', COMPOSE_WORLDS_WGSL],
    // The ray query reads the cut's nodes, frame words, worlds and tree where the culling reads
    // them, at its bindings: four sampled textures, whatever the world's size.
    ['the ray trace', RAY_QUERY_WGSL],
    ['the deformation index', DEFORM_INDEX_SHADER],
    // The scene trace reads the same four tables, and binds three storage buffers and a uniform of its own.
    ['the scene trace', SCENE_TRACE_PROBE],
  ] as const)
    withinDefaults([wgslComputeLayout(text)], name)
})

test('a device whose binding holds the cut’s largest buffer binds the cut at the defaults', () => {
  // The binding-limit proof's narrow case at its tightest (`tests/gpu/dag/frame-ranges.gpu.ts`,
  // whose binding holds the decoded records of its visible list besides): its binding holds the
  // clusters' records of a thousand pages, 44 bytes a page and the largest buffer the cut binds,
  // and `work` whole: 376 bytes for a thousand pages — two masks of sixteen blocks of two words,
  // twenty-nine frame counters and the lists' group words (`dagWorkLayout`).
  const packed = {
    pageCount: 1000,
    nodeCount: 10,
    worldCount: 600,
    ...Object.fromEntries(
      ['clusters', 'nodes', 'worlds', 'coldWords'].map((name) => [name, new Float32Array(16)]),
    ),
  } as unknown as PackedDag
  // Every other limit at WebGPU's default: the check reads a limit the device leaves out as such.
  const largest = maxOf(Object.values(cameraCutBuffers(packed).rows).map((row) => row.size))
  const limits = { maxStorageBufferBindingSize: largest }
  assert.equal(dagDeviceRefusal(limits, packed), undefined, 'the device holds the cut')
  withinDefaults([{ bindGroupLayouts: [{ entries: dagBindEntries() }] as never }], 'its culling')
})

test("the decode, the bins, the measure and the deformation fit WebGPU's default limits", async () => {
  // The decode and its plan, the bins' four kernels and the measure's, each on a layout of its own.
  const { device, pipelineLayouts: layouts } = fakeDevice()
  createGpuDecode(device)
  createBinStages(device, 1)
  createClusterMeasure(device).ask()
  await createDeformationCompute(device)
  withinDefaults(layouts, 'the decode, the bins, the measure and the deformation')
})

test('the decode of a session that draws no copy binds the seven buffers it ever bound; the copies’ eight, within the defaults', () => {
  const storage = (copies: boolean) => {
    const { device, pipelineLayouts: layouts } = fakeDevice()
    createGpuDecode(device, copies)
    withinDefaults(layouts, `the decode${copies ? ' of copies' : ''}`)
    const groups = layouts.flatMap((layout) => [...layout.bindGroupLayouts]) as unknown as {
      entries: unknown[]
    }[]
    return maxOf(groups.map((group) => group.entries.length))
  }
  assert.deepEqual([storage(false), storage(true)], [7, 8])
})

test("the radiance cache's trace through the scene's triangles fits WebGPU's default limits: its group with the cut's tables, the scene trace's beside", () => {
  const { device, pipelineLayouts: layouts } = fakeDevice()
  tracedCacheKernels(device, WORD_LIGHT_FORMAT)
  withinDefaults(layouts, 'the radiance cache traced kernels')
  withinDefaults([wgslComputeLayout(CACHE_TRACED_PROGRAM)], 'the radiance cache traced trace')
})

test("the radiance cache's hit lighting fits WebGPU's default limits: the trace that marks the hits, the compaction, the list's passes, the two lit passes (eight storage buffers each at most)", () => {
  const { device, pipelineLayouts: layouts } = fakeDevice()
  cacheLitMaker(device, WORD_LIGHT_FORMAT)(NO_SCENE_MASKS)
  withinDefaults(layouts, 'the radiance cache hit lighting')
  for (const layout of layouts)
    assert.ok((storageBufferCount(layout) ?? 0) <= 8, 'a pass binds at most eight storage buffers')
})

test("the radiance cache's spread of the trace atlas and its final maps fit WebGPU's default limits: the fixup writes four storage textures", () => {
  withinDefaults([wgslComputeLayout(CACHE_SPLAT_PROGRAM)], 'the radiance cache spread')
  withinDefaults([wgslComputeLayout(CACHE_FIXUP_PROGRAM)], 'the radiance cache fixup')
})

test("the screen probes' scene stage through the scene's triangles fits WebGPU's default limits, with the fog on its rays or not: its group with the cut's tables, the reflection group the scene stages read, the scene trace's", () => {
  const { device, pipelineLayouts: layouts } = fakeDevice()
  tracedSceneKernel(device, {
    side: 8,
    samples: [4, 4],
    heightFog: false,
    light: WORD_LIGHT_FORMAT,
  })
  tracedSceneKernel(device, { side: 8, samples: [4, 4], heightFog: true, light: WORD_LIGHT_FORMAT })
  withinDefaults(layouts, 'the screen probes traced scene stage')
})

test("the screen probes' hit lighting fits WebGPU's default limits, with the fog on the rays or not: the stage that marks the hits, the compaction, the list's passes, the two lit passes (eight storage buffers each at most)", () => {
  for (const heightFog of [false, true]) {
    const { device, pipelineLayouts: layouts } = fakeDevice()
    const shape = { side: 8, samples: [4, 4] as const, heightFog, light: WORD_LIGHT_FORMAT }
    probeLitMaker(device, probeLitKey(shape))(NO_SCENE_MASKS)
    withinDefaults(layouts, 'the screen probes hit lighting')
    for (const layout of layouts)
      assert.ok(
        (storageBufferCount(layout) ?? 0) <= 8,
        'a pass binds at most eight storage buffers',
      )
  }
})

test("the scene trace's culling pass fits WebGPU's default limits: the cut's tables in group 0, its parameters and the table it writes in group 1", () => {
  withinDefaults([wgslComputeLayout(SCENE_CULL_WGSL)], 'the scene trace culling')
})

test("every kernel of the screen probes fits WebGPU's default limits at the levels that cast, with the extra occlusion, the filter of the probes, the levels of the gather and the fog on the rays on, the integration reduced or not, its tiles classified or the integral numerical: its group with the reflection group", () => {
  const { device } = fakeDevice()
  const group = reflectionLayout(device)
  const sceneGroup = reflectionSceneLayout(device)
  for (const screenProbes of ['ultra', 'cinematic'] as const)
    for (const [screenProbeIntegrateDownsampleFactor, screenProbeDiffuseIntegralMethod] of [
      [1, 0],
      [2, 1],
      [2, 2],
    ]) {
      const shape = kernelShapeOf(
        screenProbeSettings({
          screenProbes,
          screenProbeExtraAmbientOcclusion: true,
          screenProbeGatherNumMips: 2,
          screenProbeHeightFogOnGI: true,
          screenProbeIntegrateDownsampleFactor,
          screenProbeDiffuseIntegralMethod,
        }),
      )
      for (const [name, source] of [false, true].flatMap((overflow) =>
        Object.entries(
          screenProbeSources(
            { ...shape, overflow },
            undefined,
            undefined,
            undefined,
            undefined,
            false,
          ),
        ),
      ))
        withinDefaults(
          [
            {
              bindGroupLayouts: [
                { entries: [...source.entries] },
                source.scene ? sceneGroup : group,
              ] as never,
            },
          ],
          `the screen probes' ${name} at ${screenProbes}, the integration reduced ${screenProbeIntegrateDownsampleFactor}, integral method ${screenProbeDiffuseIntegralMethod}`,
        )
    }
})

test("the screen probes' temporal pass binds three storage textures, the integration reduced or not (a reduced integration's offsets read as sampled), six with the short-range illumination, the young history's filter two and its copy one", () => {
  const storageTextures = (entries: readonly GPUBindGroupLayoutEntry[]) =>
    entries.filter((entry) => entry.storageTexture).length
  for (const bentNormal of [false, true])
    assert.deepEqual(
      [false, true].flatMap((gi) =>
        [1, 2].map((integrate) => storageTextures(temporalEntries(bentNormal, integrate, gi))),
      ),
      [3, 3, 6, 6],
      `the bent normal ${bentNormal}`,
    )
  assert.equal(
    storageTextures(YOUNG_BINDINGS.entries),
    2,
    'the filtered words and the words set aside',
  )
  assert.equal(storageTextures(YOUNG_COPY_BINDINGS.entries), 1, 'the words copied over')
})
