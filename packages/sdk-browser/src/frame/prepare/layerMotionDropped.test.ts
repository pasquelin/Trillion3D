// The budget refusing a plan of the frame's targets one layers' motion target too large: the same size
// is asked again without it (`stepDownAfterRefusal`, `dropLayerMotion`), the grant forgotten — the next
// frame draws, its layers' motion not followed —, never a step down, a held frame or a throw; a plan
// without it refused is the plan's own refusal.
import test from 'node:test'
import assert from 'node:assert/strict'
import { stepDownAfterRefusal } from './targetGrant.ts'
import { programsMoved } from '../../blend/layerMotionHeld.ts'
import { refusalNow } from '../../gpu/core/refusal.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { WebgpuView } from '../backend/state/view.ts'

test('a plan refused for its motion target is asked again at that size without it, before any step down', () => {
  const asked = {
    width: 16,
    height: 16,
    renderWidth: 16,
    renderHeight: 16,
    scale: 1,
    apart: false,
    requestedBytes: 16 * 16 * 64,
  }
  const said: string[] = []
  const view = {
    sizeKey: { width: 16, height: 16, text: '16x16' },
    scale: {
      memoryRefused: () => {
        throw new Error('stepped down')
      },
    },
  } as unknown as WebgpuView
  const rt = {
    setup: { viewport: [16, 16] },
    gpu: { allocatedSize: [16, 16], temporalLevel: 'max', targetGrant: asked },
    blendState: { blendGpu: [{}] },
    vis: {},
    views: { active: view },
    diag: { engineDiagnostic: (phase: string) => void said.push(phase) },
  } as unknown as WebgpuPagesRuntime
  const refusal = new Error('GPU_BUDGET_EXCEEDED: the frame targets')
  assert.equal(programsMoved(rt, 16, 16), true, 'the plan holds it')
  stepDownAfterRefusal(rt, asked, view, refusal)
  assert.equal(rt.gpu.targetGrant, undefined, 'the grant forgotten: the size asked again, drawn')
  assert.ok((asked as { retryAt?: number }).retryAt! <= refusalNow(), 'a record kept: asked now')
  assert.deepEqual(said, ['layer-motion-dropped'])
  assert.equal(programsMoved(rt, 16, 16), false, 'the plan at that size holds it no more')
  assert.equal(programsMoved(rt, 32, 32), true, 'a plan of another size holds it again')
  // The plan without it refused too: the plan's own refusal, its step down or wait.
  assert.throws(() => stepDownAfterRefusal(rt, asked, view, refusal), /stepped down/)
})
