// The budget refusing a plan of the frame's targets for the bytes of its layers' motion target — the
// room it holds takes the plan without it (`motionCoversRefusal`) —: the same size is asked again
// without it (`stepDownAfterRefusal`, `dropLayerMotion`), the grant forgotten — the next frame draws,
// its layers' motion not followed —, never a step down, a held frame or a throw; the scale's clock is
// told, and once its wait is out the plan counts the target again, so room the budget gained brings it
// back, each size on its own. A deficit larger than the target, or the device's own refusal, which
// tells no deficit, is the plan's own refusal (V11 M2).
import test from 'node:test'
import assert from 'node:assert/strict'
import { stepDownAfterRefusal } from './targetGrant.ts'
import { programsMoved } from '../../blend/layerMotionHeld.ts'
import { refusalNow } from '../../gpu/core/refusal.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { WebgpuView } from '../backend/state/view.ts'

/** The motion target's bytes at 16×16. */
const MOTION = 16 * 16 * 4

/** A view whose plan of 16×16 targets, `requested` bytes with the motion target, the budget refused
 *  with `room` bytes left; the scale's refusals wait `wait` ms from their time. */
function refusedPlan(room: number, wait = 1000) {
  const { device } = fakeDevice()
  installGpuDeviceLedger(device, { limit: () => room })
  const asked: { retryAt?: number } & Record<string, number | boolean> = {
    width: 16,
    height: 16,
    renderWidth: 16,
    renderHeight: 16,
    scale: 1,
    apart: false,
    requestedBytes: 16 * 16 * 64,
  }
  const said: string[] = [],
    waits: number[] = []
  const view = {
    sizeKey: { width: 16, height: 16, text: '16x16' },
    scale: {
      // A scale the page fixed: a refusal it does not cover waits, never steps down.
      bounds: { min: 1, max: 1 },
      memoryRefused: (_size: string, now: number) => (waits.push(now), now + wait),
    },
  } as unknown as WebgpuView
  const rt = {
    setup: { viewport: [16, 16] },
    context: {},
    capture: { capturing: false },
    gpu: { device, allocatedSize: [16, 16], temporalLevel: 'max', targetGrant: asked },
    blendState: { blendGpu: [{}] },
    vis: {},
    views: { active: view },
    diag: { engineDiagnostic: (phase: string) => void said.push(phase) },
  } as unknown as WebgpuPagesRuntime
  const refuse = (error?: unknown) => stepDownAfterRefusal(rt, asked as never, view, error)
  return { rt, asked, said, waits, refuse }
}

const BUDGET = new Error('GPU_BUDGET_EXCEEDED: the frame targets')

test('a plan the budget refused for its motion target is asked again at that size without it until the wait is out, before any step down', () => {
  const p = refusedPlan(16 * 16 * 64 - MOTION)
  assert.equal(programsMoved(p.rt, 16, 16), true, 'the plan holds it')
  p.refuse(BUDGET)
  assert.equal(p.rt.gpu.targetGrant, undefined, 'the grant forgotten: the size asked again, drawn')
  assert.ok(p.asked.retryAt! <= refusalNow(), 'a record kept: asked now')
  assert.deepEqual(p.said, ['layer-motion-dropped'])
  assert.equal(p.waits.length, 1, "the scale's clock told")
  assert.equal(programsMoved(p.rt, 16, 16), false, 'the plan at that size holds it no more')
  assert.equal(programsMoved(p.rt, 32, 32), true, 'a plan of another size holds it')
  // The plan without it refused too: the plan's own refusal, its wait.
  p.refuse(BUDGET)
  assert.deepEqual(p.said, ['layer-motion-dropped'], 'said once')
  assert.ok(p.asked.retryAt! > refusalNow(), 'its own wait')
})

test('a refusal whose wait is out counts the motion target again at that size', () => {
  const p = refusedPlan(16 * 16 * 64 - MOTION, 0)
  p.refuse(BUDGET)
  assert.deepEqual(p.said, ['layer-motion-dropped'])
  assert.equal(programsMoved(p.rt, 16, 16), true, 'the wait out: counted again, the budget asked')
})

test("a deficit larger than the motion target, or the device's own refusal, is the plan's own", () => {
  const short = refusedPlan(16 * 16 * 64 - MOTION - 1)
  short.refuse(BUDGET)
  assert.deepEqual(short.said, [], 'no drop: the target would not cover it')
  assert.equal(programsMoved(short.rt, 16, 16), true)
  assert.ok(short.asked.retryAt! > refusalNow(), 'the size waits for its own')
  const device = refusedPlan(16 * 16 * 64)
  device.refuse(undefined)
  assert.deepEqual(device.said, [], "the device's refusal tells no deficit")
  assert.equal(programsMoved(device.rt, 16, 16), true)
})
