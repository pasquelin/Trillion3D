// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import { afterMasksOf } from './projectionImage.ts'

// The shadows other casters add to a light's layer of the per-light mask — the capsules', the
// first-person self shadow's, the rays' — are run by one callback a view's frame keeps
// (`afterMasksOf`), the frame's written into its record: where each frame chained them in closures
// of its own (`afterBoth`).

type AfterMask = Parameters<typeof afterMasksOf>[1]

test('the added shadows run in order through the frame’s one callback, none where none adds', () => {
  const frame = {} as PagedShadowFrame
  const ran: string[] = []
  const named =
    (name: string): AfterMask =>
    () =>
      void ran.push(name)
  const capsule = named('capsule'),
    rays = named('rays')
  const run = afterMasksOf(frame, capsule, undefined, rays)
  assert.ok(run)
  run({} as GPUCommandEncoder, {} as never, {} as GPUTextureView, [0, 0, 1, 1])
  assert.deepEqual(ran, ['capsule', 'rays'])
  assert.equal(afterMasksOf(frame, undefined, named('self'), undefined), run, 'the same callback')
  assert.equal(afterMasksOf(frame, undefined, undefined, undefined), undefined, 'none adds')
  let other = 0
  const bytes = grown(() => {
    if (afterMasksOf(frame, capsule, undefined, rays) !== run) other++
  }, [afterMasksOf])
  assert.equal(other, 0, 'the frame’s one callback at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
