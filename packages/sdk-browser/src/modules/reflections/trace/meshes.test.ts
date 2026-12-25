// The meshes' fields stage of the reflections: its program declares every name it uses, its kernels compile on a device granted the storage buffers they read, and the scene stage leaves
// a ray the stage answered.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshStageKernel, MeshStageRun } from '../../../lighting/bounce/screen/meshStage.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { valid } from '../../../gpu/core/wgslNames.fixture.ts'
import { reflectionFrontMeshesOf, reflectionMeshKernel, startReflectionMeshes } from './meshes.ts'
import { REFLECTION_MESH_ANSWERED } from './meshesWgsl.ts'
import { reflectionTraceShader } from './trace.ts'
import { traceLayouts } from '../../../lighting/reflections/trace/traceBindings.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling, pipelinesSettled } from '../../../lighting/deferred/compileLedger.ts'
import {
  device as layoutDevice,
  reached,
} from '../../../lighting/reflections/trace/traceLayouts.fixture.ts'
import { turns, stepUntil } from '../../../../../../tests/kit/turns.ts'

for (const compaction of ['native', 'polyfill'] as const) {
  test(`the reflection program with the meshes' fields stage (${compaction}) declares what it uses`, () => {
    const code = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT, compaction)
    assert.match(code, /fn compactReflectionMeshes\(/)
    assert.match(code, /fn compactPaneMeshes\(/)
    assert.match(code, /fn traceReflectionMeshes\(/)
    valid(code)
  })
}

test('the program without the stage has neither kernel, and its scene stage still leaves an answered ray', () => {
  const code = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT)
  assert.doesNotMatch(code, /compactReflectionMeshes/)
  assert.ok(code.includes(`if(missed.y==${REFLECTION_MESH_ANSWERED}){return;}`))
  // The scene stage through the scene's triangles runs no meshes' stage: nothing to leave.
  assert.doesNotMatch(reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT), /missed\.y==/)
})

test('the stage tells a hit’s light a mover’s where the hit lies in the box a placement that moved stands in, and its layout holds the movers’ list it reads (#1598)', () => {
  const code = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT, 'native')
  assert.ok(
    code.includes('reflectionMoverHolds(own.P+R*(bias+left),derived.reach*0.01)'),
    'the hit’s point, metres along the ray from the pixel’s, and its reach',
  )
  const layout = traceLayouts(layoutDevice, false).meshTrace as unknown as {
    entries: { binding: number }[]
  }
  const held = new Set(layout.entries.map(({ binding }) => binding))
  const reads = reached(code, 'traceReflectionMeshes')
  for (const [binding, name] of reads) assert.ok(held.has(binding), `${name} (${binding})`)
  assert.ok([...reads.values()].includes('moverList'), 'the movers’ list')
})

test('the stage’s kernels are ready once compiled, and say so live', async () => {
  const gpu = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: 16 } })
  const device = gpu.device as GPUDevice
  const kernels = reflectionMeshKernel(device, traceLayouts(device, false), WORD_LIGHT_FORMAT)
  const ready = async (kernel: MeshStageKernel) => {
    assert.equal(kernel.started(NO_GATE), false, 'nothing is compiled at the call')
    await stepUntil(() => kernel.started(NO_GATE), 20, turns, 1)
    assert.equal(kernel.compact.started(NO_GATE) && kernel.trace.started(NO_GATE), true)
    assert.ok(kernel.compact.pipeline() && kernel.trace.pipeline())
  }
  await ready(kernels.opaque)
  // The panes' are compiled from the first time they are asked for (`ready` sees them not started), once, over the opaque surface's layouts:
  // one group 2 and one pair of lists serve both.
  const front = kernels.front()
  await ready(front)
  assert.equal(kernels.front(), front)
  assert.equal(front.group, kernels.opaque.group)
  assert.equal(front.compact.list, kernels.opaque.compact.list)
  assert.equal(front.trace.list, kernels.opaque.trace.list)
})

test('read before the session’s first image, the stage’s kernels hold no frame: the traced reflections are no image’s to wait for (#1677)', async () => {
  const device = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: 16 } }).device as GPUDevice
  const kernel = reflectionMeshKernel(device, traceLayouts(device, false), WORD_LIGHT_FORMAT).opaque
  assert.equal(kernel.started(NO_GATE), false, 'compiling')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  await pipelinesSettled(device)
  assert.equal(kernel.started(NO_GATE), true, 'landed')
})

test('the panes’ stage of an image runs the front kernels over the opaque surface’s grid and the front surface’s own list, once they are compiled; none on an image that traces no front surface (kills: kernels compiled for a session without a pane, a second grid culled)', async () => {
  const gpu = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: 16 } })
  const device = gpu.device as GPUDevice
  const layouts = traceLayouts(device, false)
  startReflectionMeshes(device, layouts, WORD_LIGHT_FORMAT)
  const half = (name: string) =>
    ({ pipeline: name, group: `${name} group`, list: `${name} list` }) as never
  const opaque = { compact: half('compact'), trace: half('trace') } as MeshStageRun
  const meshRays = device.createBuffer({ size: 32, usage: 128 })
  const rt = { run: { gate: NO_GATE } } as never
  const stage = (front: unknown, sceneTraces = true) =>
    reflectionFrontMeshesOf(
      rt,
      { device, frame: { front }, front: { grids: { meshRays } } },
      { layouts },
      { frontSceneTraces: sceneTraces },
      opaque,
    )
  const label = (created: { label?: string }) => !!created.label?.includes('meshes front')
  await pipelinesSettled(device)
  assert.equal(stage(undefined), undefined, 'no pane')
  assert.equal(stage({}, false), undefined, 'the scene stage of the panes off')
  assert.ok(!gpu.computePipelines.some(label), 'no kernel made for them')
  assert.equal(stage({}), undefined, 'compiling')
  await pipelinesSettled(device)
  const run = stage({})!
  assert.ok(run)
  // The panes' compaction reads the meshes' boxes: the group of the trace, of the same grid.
  assert.equal(run.compact.group, opaque.trace.group)
  assert.equal(run.trace.group, opaque.trace.group)
  assert.notEqual(run.trace.pipeline, opaque.trace.pipeline)
  assert.notEqual(run.trace.list, opaque.trace.list)
  assert.equal(opaque.trace.pipeline, 'trace' as never, 'the opaque surface’s run stands')
  assert.equal(stage({}), run, 'the next image makes none')
})
