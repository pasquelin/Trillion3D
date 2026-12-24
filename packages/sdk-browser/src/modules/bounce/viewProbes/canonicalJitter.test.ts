// The image whose uniform probes leave the surface they stood on for their own pixel's (`canonicalJitter`): a still view's alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalJitter } from './canonicalJitter.ts'
import { beginCamera } from '../../../frame/backend/state/previousCamera.ts'
import { imageCounted, sessionRun } from '../../../frame/loop/imageCount.fixture.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'

// Mutants, each red: the camera's move left out — a moving view with no temporal pass takes its own pixels at each image, and the
// indirect light trails more behind a pillar (the ghost proof of the indirect light) —; the phase left out.
test('a view that moves keeps its probes on their surfaces; still, they take their own pixels at the first phase of the jitter', () => {
  const cam = { viewProjection: new Float64Array(16), eye: new Float64Array(3) }
  const run = Object.assign(sessionRun(), { gate: { cam } })
  const rt = { views: { active: {} }, run, gpu: {} } as unknown as WebgpuPagesRuntime
  /** An image at `x`: whether its probes take their own pixels. */
  const image = (x: number) => {
    cam.viewProjection.fill(x)
    beginCamera(rt, cam as unknown as EngineCamera)
    const canonical = canonicalJitter(rt)
    imageCounted(run)
    return canonical
  }
  assert.deepEqual([1, 2, 3, 3, 3, 4].map(image), [false, false, false, true, true, false])
  const taa = { active: true, sample: 0 }
  Object.assign(rt.gpu, { temporal: { frame: taa } })
  const still = [0, 1, 7, 0].map((sample) => {
    taa.sample = sample
    return image(5)
  })
  assert.deepEqual(still, [false, false, false, true], 'at the first phase, once it stands')
})
