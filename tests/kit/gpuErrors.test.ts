// A GPU error a test did not ask for fails that test by name (`gpuErrors.ts`): run on the side, in a
// `node --test` of this very file (`GPU_ERRORS_PROBE`), probes that each raise one — a refusal of the kit's
// rules the code swallows, as the engine swallows one in a scope, a pass's usage refused, a pipeline whose
// `'auto'` layout passes a stage's limit, an error a proof's device raises uncaptured or pops from a scope —
// and probes that say so, or say so and raise none. The run's report reads which passed and why each failed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { fakeDevice } from './fakeDevice/fakeDevice.ts'
import { BACKEND } from './fakeDevice/fakeRecords.ts'
import { assertRefused, expectGpuErrors, fileDeviceErrors } from './gpuErrors.ts'

/** A buffer the kit refuses: mapped at creation, its size no whole word. */
const refusedBuffer = (device: GPUDevice) =>
  device.createBuffer({ size: 6, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true })
const REFUSED = /mappedAtCreation with a size of 6/

/** `call`, its throw swallowed, as the engine swallows a refusal in its error scope. */
const swallowed = (call: () => unknown) => {
  try {
    call()
  } catch {
    /* Taken in. */
  }
}

/** A compute program whose one entry point reads `count` storage buffers, its layout `'auto'`. */
function autoPipeline(device: GPUDevice, count: number) {
  const names = Array.from({ length: count }, (_, k) => `b${k}`)
  const code = `${names.map((name, k) => `@group(0) @binding(${k}) var<storage,read_write> ${name}:array<u32>;`).join('\n')}
@compute @workgroup_size(1) fn main(){b0[0]=${names.map((name) => `${name}[0]`).join('+')};}`
  const module = device.createShaderModule({ code })
  return device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } })
}

if (process.env.GPU_ERRORS_PROBE) {
  test('probe unasked', () => swallowed(() => refusedBuffer(fakeDevice().device)))
  test('probe asked', () => {
    expectGpuErrors(REFUSED)
    swallowed(() => refusedBuffer(fakeDevice().device))
  })
  test('probe asserted', () => assertRefused(() => refusedBuffer(fakeDevice().device), REFUSED))
  test('probe said, none raised', () => expectGpuErrors(/no such refusal/))
  test('probe pass scope', () => {
    const { device } = fakeDevice(BACKEND)
    const pass = device.createCommandEncoder().beginComputePass()
    swallowed(() =>
      pass.setBindGroup(0, { layout: { entries: [] } } as unknown as GPUBindGroup, [0]),
    )
  })
  test('probe auto within', () => void autoPipeline(fakeDevice().device, 8))
  test('probe auto past', () => swallowed(() => autoPipeline(fakeDevice().device, 9)))
  test('probe uncaptured', () => {
    const made = fakeDevice()
    fileDeviceErrors(made.device)
    made.raise('an error no scope caught')
  })
  test('probe popped', async () => {
    const made = fakeDevice()
    fileDeviceErrors(made.device)
    made.device.pushErrorScope('validation')
    made.raise('an error a scope caught')
    await made.device.popErrorScope()
  })
} else
  test('a GPU error a test did not ask for fails it by name; one it asked for, or asserted, does not', () => {
    const { NODE_TEST_CONTEXT: _runner, ...env } = process.env
    const run = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--test',
        '--test-reporter=tap',
        fileURLToPath(import.meta.url),
      ],
      { env: { ...env, GPU_ERRORS_PROBE: '1' }, encoding: 'utf8' },
    )
    const report = run.stdout
    const passed = (name: string) => new RegExp(`^ok \\d+ - probe ${name}$`, 'm').test(report)
    const failed = (name: string) => new RegExp(`^not ok \\d+ - probe ${name}$`, 'm').test(report)
    assert.notEqual(run.status, 0, 'the probes that raised what they did not ask for fail the run')
    for (const name of ['asked', 'asserted', 'auto within']) assert.ok(passed(name), name)
    for (const name of [
      'unasked',
      'said, none raised',
      'pass scope',
      'auto past',
      'uncaptured',
      'popped',
    ])
      assert.ok(failed(name), name)
    assert.match(report, /probe unasked: its device refused what it did not ask for/)
    assert.match(report, /mappedAtCreation with a size of 6/)
    assert.match(report, /a refusal it says it provokes was not raised: \/no such refusal\//)
    assert.match(report, /does not match the number of dynamic buffers/)
    assert.match(report, /storage buffers in the Compute stage \(9\) exceeds/)
    assert.match(report, /an error no scope caught/)
    assert.match(report, /an error a scope caught/)
  })
