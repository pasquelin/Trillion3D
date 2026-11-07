// A stage that traces the meshes' fields bound more storage buffers than a device grants: fourteen, against ten in Chrome here. Asked by its
// setting, the layout's refusal took the whole session down. It binds what it reads now, which its text is held to here; a device that grants
// less leaves the rays to the global field. The pixels' side: `tests/gpu/bounce/mesh-probes.gpu.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { storageBufferCount } from '../../../gpu/core/stageLimits.fixture.ts'
import { layoutProblems } from '../../../gpu/core/wgslLayoutMatch.fixture.ts'
import { reflectionMeshKernel } from '../../reflections/trace/meshes.ts'
import { reflectionTraceShader } from '../../reflections/trace/trace.ts'
import { traceLayouts } from '../../reflections/trace/traceBindings.ts'
import { reflectionLayout, reflectionSceneLayout } from '../../reflections/reflectionPipelines.ts'
import { meshStageKernel, meshTraceSettingsOf } from './meshStage.ts'
import {
  REFLECTION_MESH_TRACE_STORAGE_BUFFERS,
  SCREEN_MESH_TRACE_STORAGE_BUFFERS,
  TRACE_MESH_LIST,
  traceMeshEntries,
  traceMeshListEntries,
  traceMeshShader,
} from './traceMeshWgsl.ts'
import { TRACE_SCENE_BINDINGS, traceMeshSceneEntries, traceSceneEntries } from './traceSceneWgsl.ts'

const LIMITS = {
  limits: { maxStorageBuffersPerShaderStage: REFLECTION_MESH_TRACE_STORAGE_BUFFERS },
}

const widest = (layouts: GPUPipelineLayoutDescriptor[]) =>
  Math.max(...layouts.map((layout) => storageBufferCount(layout) ?? 0))

/** The entries a layout the device made holds. */
const entriesOf = (layout: GPUBindGroupLayout) =>
  (layout as unknown as { entries: GPUBindGroupLayoutEntry[] }).entries

for (const heightFog of [false, true])
  test(`the screen probes' trace of the meshes fits a device's storage buffers and holds what its text reaches, ${heightFog ? 'with' : 'without'} the fog`, () => {
    const { device, pipelineLayouts: layouts } = fakeDevice(LIMITS)
    const light = WORD_LIGHT_FORMAT
    const layout = device.createBindGroupLayout({
      entries: traceSceneEntries(heightFog, light, false),
    })
    meshStageKernel(
      device,
      { side: 8, samples: [4, 2], heightFog, light },
      { traceScene: { layout } as never },
    )
    assert.equal(layouts.length, 2, 'the compaction and the trace')
    assert.equal(widest(layouts), SCREEN_MESH_TRACE_STORAGE_BUFFERS)
    const groups = [
      traceMeshSceneEntries(heightFog, light),
      entriesOf(reflectionSceneLayout(device)),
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
    entriesOf(made.meshTrace),
    entriesOf(reflectionLayout(device)),
    traceMeshEntries(),
  ]
  groups[TRACE_MESH_LIST] = traceMeshListEntries(false)
  const text = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT, 'native')
  assert.deepEqual(layoutProblems(text, groups, 'traceReflectionMeshes'), [])
})

test('a device that grants less than a stage leaves its rays to the global field: no stage, no refusal', () => {
  const rt = { context: { meshDistanceFieldTrace: true } } as never
  const stages = (maxStorageBuffersPerShaderStage: number) => {
    const device = { limits: { maxStorageBuffersPerShaderStage } } as never
    const { screenProbes, reflections } = meshTraceSettingsOf(rt, device)
    return { screenProbes, reflections }
  }
  assert.deepEqual(stages(REFLECTION_MESH_TRACE_STORAGE_BUFFERS), {
    screenProbes: true,
    reflections: true,
  })
  assert.deepEqual(stages(SCREEN_MESH_TRACE_STORAGE_BUFFERS), {
    screenProbes: true,
    reflections: false,
  })
  assert.deepEqual(stages(SCREEN_MESH_TRACE_STORAGE_BUFFERS - 1), {
    screenProbes: false,
    reflections: false,
  })
})
