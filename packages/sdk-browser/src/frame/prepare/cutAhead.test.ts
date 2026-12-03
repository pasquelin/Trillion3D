// The GPU cut's stages are asked first as a preparation starts (`dagStagesAhead`): the opening's
// cut, made late (`prepareGpuCut`), finds them compiled rather than queued behind the hundreds of
// lighting, visibility and reflection compiles the steps before it ask. Only the order moves: the
// cut's making asks the same stages, found on the device (`pipelineCache.ts`), none compiled twice.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { quadBackend } from '../backend/testScenes.fixture.ts'
import { LEVEL_QUEUES } from '../../geometry/dag/shader/levelWgsl.ts'
import { dagSelectionShader } from '../../geometry/dag/shader/shader.ts'

/** The cut's stages by entry point (`../../geometry/dag/stages.ts`, `arm.ts`). */
const CUT_STAGES = [
  ...Array.from({ length: LEVEL_QUEUES }, (_, q) => `dagLevel${q}`),
  ...['dagWanted', 'dagPostNodes', 'dagPostClusters'],
  ...['dagPrepare', 'dagPostPrepare', 'dagFinish', 'dagDrawn', 'dagArm'],
].map((entry) => `cut:${entry}`)

/** Every pipeline `device` is asked, by its entry point, in the order asked; the cut's own named
 *  `cut:`, as another module names its stages alike (the shadows' traversal). */
function askedPipelines(device: GPUDevice) {
  const asked: string[] = []
  const cutCode = dagSelectionShader(false, false)
  const named = ({
    compute,
    vertex,
  }: GPUComputePipelineDescriptor & GPURenderPipelineDescriptor) => {
    const stage = compute ?? vertex
    const code = (stage.module as unknown as { code: string }).code
    return `${code === cutCode ? 'cut:' : ''}${stage.entryPoint ?? ''}`
  }
  const face = device as unknown as Record<string, (d: never) => unknown>
  for (const name of [
    'createComputePipeline',
    'createComputePipelineAsync',
    'createRenderPipeline',
    'createRenderPipelineAsync',
  ]) {
    const create = face[name]
    if (!create) continue
    face[name] = (descriptor: GPUComputePipelineDescriptor & GPURenderPipelineDescriptor) => (
      asked.push(named(descriptor)),
      create.call(device, descriptor as never)
    )
  }
  return asked
}

test("the GPU cut's stages are asked before any other program of the preparation, and once", async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const asked = askedPipelines(gpu.device as unknown as GPUDevice)
  const { backend, fixture } = quadBackend(gpu.device)
  await backend.prepare()
  const cut = new Set(CUT_STAGES)
  assert.ok(asked.length > CUT_STAGES.length, 'the preparation asks programs beyond the cut')
  assert.deepEqual(
    asked.slice(0, CUT_STAGES.length).sort(),
    [...CUT_STAGES].sort(),
    "the cut's stages first",
  )
  assert.deepEqual(
    asked.filter((entry) => cut.has(entry)).sort(),
    [...CUT_STAGES].sort(),
    'each compiled once: the cut found them on the device',
  )
  await backend.dispose()
  fixture.geometry.dispose()
})
