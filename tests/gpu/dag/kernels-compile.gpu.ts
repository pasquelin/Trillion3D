// Every stage of the DAG selection kernel compiles and validates on the machine's device:
// the text the engine compiles (`shader.ts`, the cut kernels), then the engine's own stages
// (`createDagStages`). The Node gate only parses the text; here the GPU's own WGSL compiler reads
// it. The proof can fail: a copy with a WGSL syntax error in a placement's scales
// (`primitiveWgsl.ts`), and one with a type error, must each be refused — compiled on a device of
// their own, in the test that provokes them, which says so (`expectGpuErrors`): the shipped
// kernel's test files every error its own device raises (`fileDeviceErrors`).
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
const BROKEN = {
  'syntax error': edited(SCALES, SCALES.slice(0, -1)),
  'type error': edited(SCALES, SCALES.replace('placedScale=', 'placedScale=1u+')),
}

/** `texts` compiled on a device of their own (`compileKernels`), within the test that awaits them. */
async function compiled(texts: KernelText[]) {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'kernelsCompilePage.ts'),
    'dagKernels',
  )) as typeof import('./kernelsCompilePage.ts')
  return runOnDawn(page.compileKernels, texts)
}

test('every DAG selection stage compiles and validates on the GPU', async () => {
  const run = await compiled([{ name: 'shipped', code: DAG_SELECTION_SHADER }])
  const verdicts = run.verdicts
  assert.equal(verdicts.length, 1)
  assert.deepEqual(
    verdicts.filter(({ errors }) => errors.length),
    [],
  )
  const { adapter, uncaptured } = run
  assert.deepEqual(uncaptured, [])
  console.log(JSON.stringify({ adapter, verdicts: verdicts.length }))
})

test('a WGSL syntax error or type error in the kernel is refused', async () => {
  // Provoked here: each copy's module and stages refused, by its label.
  expectGpuErrors(/"syntax error"/, /"type error"/)
  const run = await compiled(Object.entries(BROKEN).map(([name, code]) => ({ name, code })))
  for (const source of Object.keys(BROKEN)) {
    const verdicts = run.verdicts.filter(({ name }) => name === source)
    assert.equal(verdicts.length, 1, source)
    for (const { name, errors } of verdicts)
      assert.ok(
        errors.some((error) => error.startsWith('module:')),
        `${name}: not refused`,
      )
  }
})
