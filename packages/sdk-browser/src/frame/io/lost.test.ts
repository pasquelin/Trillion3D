import test from 'node:test'
import assert from 'node:assert/strict'
import { claimWebgpuDevice, markWebgpuLost } from './lost.ts'
import { asWebgpuDevice } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { opened } from '../../gpu/core/frameRetire.fixture.ts'
import { standInPresenter } from '../../gpu/core/presenter.fixture.ts'

function runtime() {
  const announced: Array<{ phase: string; details: Record<string, unknown> }> = []
  const rt = {
    run: {
      lost: false,
      frameHeld: true,
      besideAwaited: true,
      lostCause: undefined as string | undefined,
    },
    gpu: { presenter: { ...standInPresenter(), disposed: 0 } },
    diag: {
      engineDiagnostic: (phase: string, _message: string, details: Record<string, unknown>) => {
        announced.push({ phase, details })
      },
    },
  }
  rt.gpu.presenter.dispose = () => {
    rt.gpu.presenter.disposed++
  }
  return { rt, announced, presenter: rt.gpu.presenter }
}

test('a lost device withdraws the surface and the held frame, then announces it once', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const { rt, announced, presenter } = runtime()
  rt.diag.engineDiagnostic = (phase, message, details) => {
    // Announced after the withdrawal: the host already finds nothing to present.
    assert.equal(rt.gpu.presenter, undefined, 'the canvas is withdrawn before the announcement')
    announced.push({ phase, details })
  }
  assert.equal(markWebgpuLost(rt as never, { reason: 'destroyed', message: 'gone' }), true)
  assert.equal(rt.run.lost, true)
  assert.equal(presenter.disposed, 1, 'the presenter is disposed, which blanks its canvas')
  assert.equal(rt.run.frameHeld, false, 'no frame of a lost device is still held')
  assert.equal(rt.run.besideAwaited, false, 'nor a view beside awaited')
  assert.deepEqual(announced, [
    {
      phase: 'gpu-device-lost',
      details: { code: 'WEBGPU_LOST', reason: 'destroyed', message: 'gone', memory: null },
    },
  ])
  assert.equal(markWebgpuLost(rt as never, { reason: 'residency', message: 'again' }), false)
  assert.equal(announced.length, 1, 'a second cause announces nothing')
  // Said on the console too, once: a canvas gone blank says nothing by itself.
  assert.equal(logged.mock.callCount(), 1)
  assert.match(String(logged.mock.calls[0].arguments[0]), /device lost \(destroyed\): gone/)
  assert.equal(presenter.disposed, 1)
})

test('a dispose withdraws the same things without announcing a loss', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const { rt, announced, presenter } = runtime()
  assert.equal(markWebgpuLost(rt as never), true)
  assert.equal(rt.gpu.presenter, undefined)
  assert.equal(presenter.disposed, 1)
  assert.deepEqual(announced, [])
  assert.equal(logged.mock.callCount(), 0)
})

// Playwright's headless shell hands an invalid canvas texture, then drops the device; the
// session's pass on it abandons the device first, and the device's own cause, heard after, was
// dropped.
test('the device lost after an error of its own keeps both causes, said on the console', async (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const { rt, announced } = runtime()
  const gpu = asWebgpuDevice({})
  const { tag } = claimWebgpuDevice(rt as never, gpu.device)
  const error = `[Invalid Texture] is invalid.\n - While encoding [CommandEncoder "frame ${tag}"]`
  gpu.raise(error)
  gpu.lose({ reason: 'unknown', message: 'unknown' })
  await gpu.device.lost
  await Promise.resolve()
  assert.equal(rt.run.lostCause, `uncaptured-error: ${error}; then the device, unknown: unknown`)
  assert.equal(announced.length, 1, 'the loss is announced once')
  assert.equal(logged.mock.callCount(), 2)
  assert.match(String(logged.mock.calls[1].arguments[0]), /lost after the error \(unknown\)/)
})

test('an error naming no session is said as a warning, and abandons nothing', (t) => {
  t.mock.method(console, 'warn', () => {})
  const { rt, announced } = runtime()
  const gpu = asWebgpuDevice({})
  claimWebgpuDevice(rt as never, gpu.device)
  gpu.raise('[RenderPipeline "page"] is invalid.')
  assert.deepEqual([rt.run.lost, rt.gpu.presenter.disposed], [false, 0], 'still drawing')
  assert.deepEqual(announced, [
    {
      phase: 'gpu-unowned-error',
      details: {
        kind: 'warning',
        reason: 'uncaptured-error',
        message: '[RenderPipeline "page"] is invalid.',
      },
    },
  ])
})

test('a loss says what the GPU held: its bytes, its largest labels, what waits to be destroyed and the encoders open', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const { rt, announced } = runtime()
  const { device } = fakeDevice()
  installGpuDeviceLedger(device)
  const lane = device.createBuffer({
    label: 'Trillion3D lane',
    size: 3 * 2 ** 20,
    usage: GPUBufferUsage.STORAGE,
  })
  device.createBuffer({ label: 'Trillion3D table', size: 2 ** 20, usage: GPUBufferUsage.STORAGE })
  opened(device)
  retire(device, lane)
  Object.assign(rt.gpu, { device })
  markWebgpuLost(rt as never, { reason: 'out-of-memory', message: 'Insufficient Memory' })
  const { memory } = announced[0].details as { memory: Record<string, unknown> }
  assert.deepEqual(memory, {
    bytes: 4 * 2 ** 20,
    live: 2,
    largest: [
      ['Trillion3D lane', 3 * 2 ** 20],
      ['Trillion3D table', 2 ** 20],
    ],
    retired: 1,
    open: 1,
    oldestOpenSubmits: 0,
    orphaned: 0,
  })
  assert.match(
    String(logged.mock.calls[1].arguments[0]),
    /GPU memory at the loss: 4\.0 MiB in 2 resources; largest: Trillion3D lane 3\.0 MiB, Trillion3D table 1\.0 MiB; retired, not yet destroyed: 1; encoders open: 1 \(the oldest for 0 submits\); encoders of closed sessions never settled: 0/,
  )
})
