// The meshes' fields stage of the reflections is on by default: its kernels and its grid's programs are started with the reflection's own
// kernels, where the device grants the storage buffers its trace binds, so that no image asks them late (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { REFLECTION_MESH_TRACE_STORAGE_BUFFERS } from '../../../lighting/bounce/screen/meshStage.ts'
import { createReflectionPipelines } from '../../../lighting/reflections/reflectionStages.ts'
import { reflectionMeshLists } from './meshes.ts'

/** The entries a started pipeline's label ends with: the stage's two kernels, the grid's cull and its scatter. */
const STARTED = ['compactReflectionMeshes', 'traceReflectionMeshes', 'cull', 'scatter']

/** The reflection's kernels made on a device granting `granted` storage buffers a stage: the labels of the pipelines it was asked, and the
 *  stage's lists over a buffer, none where no stage is kept for the kernels' layouts. */
async function madeOn(granted: number) {
  const gpu = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: granted } })
  const device = gpu.device as GPUDevice
  const stages = await createReflectionPipelines(device)
  const pipelines = [...gpu.computePipelines, ...gpu.renderPipelines]
  const labels = pipelines.map(({ label }) => label ?? '')
  const lists = reflectionMeshLists(stages.layouts, device, {} as GPUBuffer)
  return { labels, lists }
}

test('the stage is made with the reflection’s kernels where the device grants its trace', async () => {
  const { labels, lists } = await madeOn(REFLECTION_MESH_TRACE_STORAGE_BUFFERS)
  assert.ok(lists, 'its kernels kept for the reflection’s layouts')
  for (const entry of STARTED) {
    assert.ok(
      labels.some((label) => label.endsWith(entry)),
      `${entry} started`,
    )
  }
})

test('a device that grants less than the stage’s trace makes none of it', async () => {
  const { labels, lists } = await madeOn(REFLECTION_MESH_TRACE_STORAGE_BUFFERS - 1)
  const stage = /reflection meshes|mesh field trace/
  assert.equal(lists, undefined)
  assert.deepEqual(
    labels.filter((label) => stage.test(label)),
    [],
  )
})
