// A stage that traces the meshes' fields bound more storage buffers than a device grants: fourteen, against ten in Chrome here. Asked by its
// setting, the layout's refusal took the whole session down. It binds what it reads now, which its text is held to here; a device that grants
// less leaves the rays to the global field. The pixels' side: `tests/gpu/bounce/mesh-probes.gpu.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { storageBufferCount } from '../../../gpu/core/stageLimits.fixture.ts'
import { layoutProblems } from '../../../gpu/core/wgslLayoutMatch.fixture.ts'
import {
  reflectionMeshKernel,
  reflectionTraceShader,
} from '../../../modules/reflections/kit.fixture.ts'
import { traceLayouts } from '../../reflections/trace/traceBindings.ts'
import { reflectionLayout, reflectionSceneLayout } from '../../rays/view/layouts.ts'
import { hizDepthEntries } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import { resourcesOn } from '../../rays/meshTrace/bindResources.fixture.ts'
import { sceneLayoutEntries } from '../../distanceField/sceneBindings.ts'
import {
  meshStageOf,
  meshTraceSettingsOf,
  newMeshStageState,
  REFLECTION_MESH_TRACE_STORAGE_BUFFERS,
  SCREEN_MESH_TRACE_STORAGE_BUFFERS,
} from './meshStage.ts'
import {
  TRACE_MESH_GROUP,
  TRACE_MESH_LIST,
  traceMeshEntries,
  traceMeshListEntries,
  traceMeshParamsEntries,
} from '../../rays/meshTrace/stageLayout.ts'
import {
  meshStageKernel,
  TRACE_SCENE_BINDINGS,
  traceMeshSceneEntries,
  traceMeshShader,
  traceSceneEntries,
} from '../../../modules/bounce/kit.fixture.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { layoutEntriesOf } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

const LIMITS = {
  limits: { maxStorageBuffersPerShaderStage: REFLECTION_MESH_TRACE_STORAGE_BUFFERS },
}

const widest = (layouts: GPUPipelineLayoutDescriptor[]) =>
  maxOf(layouts.map((layout) => storageBufferCount(layout) ?? 0))

/** The entries a layout the device made holds. */

for (const heightFog of [false, true])
  test(`the view probes' trace of the meshes fits a device's storage buffers and holds what its text reaches, ${heightFog ? 'with' : 'without'} the fog`, () => {
    const { device, pipelineLayouts: layouts } = fakeDevice(LIMITS)
    const light = WORD_LIGHT_FORMAT
    const layout = device.createBindGroupLayout({
      entries: traceSceneEntries(heightFog, light, false),
    })
    meshStageKernel(
      device,
      { side: 8, samples: [4, 2], heightFog, light, amortized: false },
      { traceScene: { layout } as never },
    )
    assert.equal(layouts.length, 2, 'the compaction and the trace')
    assert.equal(widest(layouts), SCREEN_MESH_TRACE_STORAGE_BUFFERS)
    const groups = [
      traceMeshSceneEntries(heightFog, light),
      layoutEntriesOf(reflectionSceneLayout(device)),
      traceMeshEntries(),
    ]
    groups[TRACE_MESH_LIST] = traceMeshListEntries(false)
    const text = traceMeshShader(8, [4, 2], heightFog, light)
    assert.deepEqual(layoutProblems(text, groups, 'traceMeshes'), [])
    assert.ok(
      groups[0].every(({ binding }) => binding !== TRACE_SCENE_BINDINGS.at.sceneRays),
      'its group binds no rays of the scene stage: the group it is made with holds none',
    )
  })

test("the reflections' trace of the meshes fits a device's storage buffers and holds what its text reaches, and it is the widest", () => {
  const { device, pipelineLayouts: layouts } = fakeDevice(LIMITS)
  const made = traceLayouts(device, false, WORD_LIGHT_FORMAT)
  reflectionMeshKernel(device, made, WORD_LIGHT_FORMAT)
  assert.equal(widest(layouts), REFLECTION_MESH_TRACE_STORAGE_BUFFERS)
  const groups = [
    layoutEntriesOf(made.meshTrace),
    layoutEntriesOf(reflectionLayout(device)),
    traceMeshEntries(),
  ]
  groups[TRACE_MESH_LIST] = traceMeshListEntries(false)
  const text = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT, 'native')
  assert.deepEqual(layoutProblems(text, groups, 'traceReflectionMeshes'), [])
  // The panes' compaction reads the boxes of the meshes: it binds the trace's group 2, and writes the list.
  const compaction = [
    layoutEntriesOf(made.meshCompact),
    layoutEntriesOf(reflectionLayout(device)),
    traceMeshEntries(),
  ]
  compaction[TRACE_MESH_LIST] = traceMeshListEntries(true)
  assert.deepEqual(layoutProblems(text, compaction, 'compactPaneMeshes'), [])
  compaction[TRACE_MESH_GROUP] = traceMeshParamsEntries()
  assert.deepEqual(layoutProblems(text, compaction, 'compactReflectionMeshes'), [])
})

test('a device that grants less than a stage leaves its rays to the global field: no stage, no refusal, and it says so once', () => {
  const told: { message: string; details: Record<string, unknown> }[] = []
  const diag = {
    engineDiagnostic: (_: string, message: string, details: Record<string, unknown>) =>
      told.push({ message, details }),
  }
  const rt = { context: { meshFieldTrace: true }, diag } as never
  const stages = (maxStorageBuffersPerShaderStage: number) => {
    const device = { limits: { maxStorageBuffersPerShaderStage } } as never
    const { viewProbes, reflections } = meshTraceSettingsOf(rt, device)
    return { viewProbes, reflections }
  }
  assert.deepEqual(stages(REFLECTION_MESH_TRACE_STORAGE_BUFFERS), {
    viewProbes: true,
    reflections: true,
  })
  assert.deepEqual(stages(SCREEN_MESH_TRACE_STORAGE_BUFFERS), {
    viewProbes: true,
    reflections: false,
  })
  assert.deepEqual(stages(SCREEN_MESH_TRACE_STORAGE_BUFFERS - 1), {
    viewProbes: false,
    reflections: false,
  })
  stages(SCREEN_MESH_TRACE_STORAGE_BUFFERS - 1)
  assert.deepEqual(
    told.map(({ details }) => [details.stage, details.wanted, details.granted]),
    [
      ['reflections', REFLECTION_MESH_TRACE_STORAGE_BUFFERS, SCREEN_MESH_TRACE_STORAGE_BUFFERS],
      ['viewProbes', SCREEN_MESH_TRACE_STORAGE_BUFFERS, SCREEN_MESH_TRACE_STORAGE_BUFFERS - 1],
      ['reflections', REFLECTION_MESH_TRACE_STORAGE_BUFFERS, SCREEN_MESH_TRACE_STORAGE_BUFFERS - 1],
    ],
    'each refusal once, a warning',
  )
  assert.ok(told.every(({ details }) => details.kind === 'warning'))
  // Not asked, nothing refused is said.
  const quiet = { context: { meshFieldTrace: false }, diag } as never
  meshTraceSettingsOf(quiet, { limits: { maxStorageBuffersPerShaderStage: 4 } } as never)
  assert.equal(told.length, 3)
})

test('a grid whose cells fill a binding leaves the rays to the global field and says so once', async () => {
  const { device } = fakeDevice({
    limits: { maxStorageBuffersPerShaderStage: 16, maxStorageBufferBindingSize: 100_000 },
  })
  const resources = resourcesOn(device)
  const told: string[] = []
  const matrix = new Float32Array(16)
  const rt = {
    context: { freezeTemporalSequences: true },
    diag: { engineDiagnostic: (_: string, message: string) => told.push(message) },
    distanceFields: {
      settings: { meshFieldSurfaceBiasExpand: 0.25 },
      scene: {
        meshes: {
          count: 1,
          generation: 1,
          bindEntries: (first: number) => resources(sceneLayoutEntries(first)),
        },
      },
    },
    vis: {
      gpuHiz: {
        depth: () => ({ resources: resources(hizDepthEntries(0, 2)).map((e) => e.resource) }),
      },
    },
    run: {
      gate: { cam: { world: matrix, projection: matrix, near: 0.1, far: 100, perspective: 1 } },
    },
    gpu: { targetSize: [4096, 4096], allocatedSize: [4096, 4096] },
  } as never
  const state = newMeshStageState()
  // Compiled: read as it stands, nothing followed.
  const kernel = { started: () => true } as never
  const settings = meshTraceSettingsOf({ context: {}, diag: {} } as never, device)
  for (let turn = 0; turn < 40 && !told.length; turn++) {
    const stage = meshStageOf(
      rt,
      device,
      device.createCommandEncoder(),
      state,
      kernel,
      settings,
      matrix,
      {} as never,
    )
    assert.equal(stage, undefined)
    await turns(1)
  }
  meshStageOf(
    rt,
    device,
    device.createCommandEncoder(),
    state,
    kernel,
    settings,
    matrix,
    {} as never,
  )
  assert.equal(told.length, 1, 'once')
  assert.match(told[0]!, /do not fit a binding: the rays march the global field alone/)
})
