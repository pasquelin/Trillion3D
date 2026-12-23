// The strands' kernels a session makes late — at its first image with strands beside the sampled lighting, or once the setting that
// asks one is on —, each against the layout its pipeline is made on: every group and binding the entry point reads is there, as the
// device asks. The kit's device refuses a pipeline whose layout lacks one (`checkPipelineShaders`); the surfaces' march of the
// strands' voxels, compiled over its own group alone, read the depth pyramid and the view of the reflection group (#1722).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { layoutEntriesOf } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { HAIR_SHADERS } from '../../gpu/core/engineShaders.hair.fixture.ts'
import { layoutProblems } from '../../gpu/core/wgslLayoutMatch.fixture.ts'
import { reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { addedStageSceneEntries } from '../bounce/kit.fixture.ts'
import { envLayout } from '../hair/kit.fixture.ts'
import { sampledHairReady } from './hairFrame.ts'
import { HAIR_SURFACE_TRACE_ENTRY } from './hairSurfaceTraceWgsl.ts'
import { PAGED_SHADOW_TRACE_ENTRY } from './pagedShadowTraceWgsl.ts'
import { sampledView } from './sampledView.fixture.ts'
import type { SampledLightsInputs } from './sampledLights.ts'

/** The entry points of the compute pipelines `device` compiles from here on. */
function compiledOn(device: GPUDevice) {
  const compiled: string[] = []
  const compile = device.createComputePipelineAsync.bind(device)
  device.createComputePipelineAsync = async (descriptor) => {
    const pipeline = await compile(descriptor)
    compiled.push(descriptor.compute.entryPoint!)
    return pipeline
  }
  return compiled
}

test("the surfaces' march of the strands' voxels compiles over the groups it reads", async () => {
  const { device, image, inputs, failed } = sampledView()
  const compiled = compiledOn(device)
  const buffer = () => device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })
  inputs.hairVoxels = {
    set: { paramsBuffer: buffer(), nodes: buffer(), pageIndex: buffer(), voxels: buffer() },
    settings: { densityScaleShadow: 1, steppingScaleShadow: 1 },
  } as unknown as SampledLightsInputs['hairVoxels']
  image(1)
  await turns(20)
  assert.deepEqual(failed, [])
  assert.ok(compiled.includes(HAIR_SURFACE_TRACE_ENTRY), 'the march is compiled')
  assert.equal(image(2), true, 'the image marches the voxels')
})

test('the kernels of a view of several closures and of the classic shadow maps compile over the groups they read', async () => {
  const { device, image, inputs, failed } = sampledView()
  const compiled = compiledOn(device)
  const { key } = inputs
  for (const classicShadows of [false, true])
    for (const closures of [false, true]) {
      Object.assign(inputs, { classicShadows, key: { ...key, closures } })
      image(1)
      await turns(20)
    }
  assert.deepEqual(failed, [])
  const mapTraces = compiled.filter((entry) => entry === PAGED_SHADOW_TRACE_ENTRY)
  assert.ok(mapTraces.length >= 2, 'the several closures have map traces of their own')
})

test("the draws of the strands' samples and their masks compile over the groups they read", async () => {
  const { device } = fakeDevice()
  const compiled = compiledOn(device)
  const failed: unknown[] = []
  const rt = {
    context: { sampledLights: true, sampledLightsHairStrands: true },
    diag: { diagnosticFailure: (_: string, error: unknown) => void failed.push(error) },
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  for (const mipTraversal of [false, true])
    sampledHairReady(rt, device, { mipTraversal } as Parameters<typeof sampledHairReady>[2])
  await turns(20)
  assert.deepEqual(failed, [])
  assert.equal(compiled.length, 3, 'the draws, and the masks by either march')
})

test("the strands' environment kernels read the groups of their layouts alone", () => {
  const { device } = fakeDevice()
  const reflection = layoutEntriesOf(reflectionLayout(device))
  const problems = (['sh', 'adhoc', 'uniform'] as const).flatMap((mode) => {
    const own = layoutEntriesOf(envLayout(device, mode))
    const kernel = `HAIR_ENVIRONMENT_${mode.toUpperCase()}`
    return [
      ...layoutProblems(HAIR_SHADERS[`${kernel}_CACHE`]!, [
        addedStageSceneEntries('r32uint'),
        reflection,
        own,
      ]),
      ...layoutProblems(HAIR_SHADERS[`${kernel}_SKY`]!, [[], reflection, own]),
    ]
  })
  assert.deepEqual(problems, [])
})
