// Every stage of the DAG selection kernel compiles and validates on the machine's device:
// the text the engine compiles (`shader.ts`, the cut kernels), then the engine's own stages
// (`createDagStages`). The Node gate only parses the text; here the GPU's own WGSL compiler reads
// it. The proof can fail: a copy with a WGSL syntax error in a placement's scales
// (`primitiveWgsl.ts`), and one with a type error, must each be refused — compiled on a device of
// their own, in the test that provokes them. Every device `installProofGpu` grants files the errors
// it raises against the running test (`fileDeviceErrors`): the broken copies' test declares the ones
// it provokes (`expectGpuErrors`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { DAG_SELECTION_SHADER } from '../../../packages/sdk-browser/src/geometry/dag/shader/selectionShader.fixture.ts'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { expectGpuErrors } from '../../kit/gpuErrors.ts'
import type { KernelText } from './kernelsCompilePage.ts'

const SCALES =
  'placedScale=maxAxisScale(mat3x3f(placedPose[0].xyz,placedPose[1].xyz,placedPose[2].xyz));'

/** The kernel with `from` replaced by `to`: the edit must land. */
function edited(from: string, to: string) {
  assert.ok(DAG_SELECTION_SHADER.includes(from), `${from} is no longer in the kernel`)
  return DAG_SELECTION_SHADER.replace(from, to)
}

/** The broken copies, by name: each refused by the device, on purpose. */
const BROKEN: KernelText[] = [
  { name: 'syntax error', code: edited(SCALES, SCALES.slice(0, -1)) },
  { name: 'type error', code: edited(SCALES, SCALES.replace('placedScale=', 'placedScale=1u+')) },
]

/** `texts` compiled on a device of their own (`compileKernels`), within the test that awaits them. */
async function compiled(texts: KernelText[]) {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'kernelsCompilePage.ts'),
    'dagKernels',
  )) as typeof import('./kernelsCompilePage.ts')
  return runOnDawn(page.compileKernels, texts)
}

test('every DAG selection stage compiles and validates on the GPU', async () => {
  const { adapter, verdicts, uncaptured } = await compiled([
    { name: 'shipped', code: DAG_SELECTION_SHADER },
  ])
  assert.equal(verdicts.length, 1)
  assert.deepEqual(
    verdicts.filter(({ errors }) => errors.length),
    [],
  )
  assert.deepEqual(uncaptured, [])
  console.log(JSON.stringify({ adapter, verdicts: verdicts.length }))
})

test('a WGSL syntax error or type error in the kernel is refused', async () => {
  const { verdicts, uncaptured } = await compiled(BROKEN)
  // Provoked here, once the run is done: each copy's module refused, by the device's naming of that
  // module (`[ShaderModuleDescriptor "…"]`, `[Invalid ShaderModule "…"]`); the stages built of it are
  // refused through their own build's promise, read below from the verdict (`stages:`).
  expectGpuErrors(...BROKEN.map(({ name }) => new RegExp(`ShaderModule(Descriptor)? "+${name}"+`)))
  assert.deepEqual(uncaptured, [])
  for (const { name: source } of BROKEN) {
    const of = verdicts.filter(({ name }) => name === source)
    assert.equal(of.length, 1, source)
    assert.ok(
      of[0].errors.some((error) => error.startsWith('module:')),
      `${source}: not refused`,
    )
    assert.ok(
      of[0].errors.some((error) => error.startsWith('stages:')),
      `${source}: its stages not refused`,
    )
  }
})
