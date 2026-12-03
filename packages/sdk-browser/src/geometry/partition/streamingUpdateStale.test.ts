// Whether the sources stand where the last frame's plan saw them is asked of that frame's own key
// (`streamingUpdate.ts`, `stale`): every frame keeps it, skipped or not; the camera's step within
// the dead zone or its square, or up on a grid read in 2D, is none; a setting that shapes the
// wishes written since is one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createStreamingUpdate } from './streamingUpdate.ts'

const AHEAD = [0, 0, -1]

test("a frame's key, skipped or not, is what a query reads; a step within its square is none", () => {
  const streaming = resolveWorldStreaming()
  const update = createStreamingUpdate(streaming, 'hashSet')
  // A frame that leaves work: it may not be skipped, and keeps its key all the same.
  update.end(true)
  assert.equal(update.due([0, 0, 0], AHEAD, AHEAD, 0, false), true)
  assert.equal(update.stale(streaming, [0, 0, 0], AHEAD, AHEAD), false)
  assert.equal(update.stale(streaming, [-1, 0, 0], AHEAD, AHEAD), false, 'within the dead zone')
  assert.equal(update.stale(streaming, [10, 0, 0], AHEAD, AHEAD), true, 'past it')
  assert.equal(update.stale(streaming, [0, 0, 0], [1, 0, 0], [1, 0, 0]), true, 'turned')
  assert.equal(update.stale(streaming), false, 'the camera as the frame saw it')
  // A setting that shapes the wishes, written since the frame.
  for (const options of [
    { worldStreamingTargetState: 'loaded' },
    { worldStreamingRangeScale: 2 },
    { worldStreamingCameraSource: false },
    { hlodForcedLevel: 1 },
  ] as const)
    assert.equal(update.stale(resolveWorldStreaming(options)), true, Object.keys(options)[0])
  assert.equal(update.stale(resolveWorldStreaming({ worldStreamingMaxLoadingCells: 9 })), false)
})

test('on a grid read in 2D a step up is no move; in 3D it is', () => {
  for (const [scheme, zCulling, moved] of [
    ['spatialHash', false, false],
    ['spatialHash', true, true],
    ['hashSet', false, true],
  ] as const) {
    const streaming = resolveWorldStreaming({ worldStreamingZCulling: zCulling })
    const update = createStreamingUpdate(streaming, scheme)
    update.due([100, 0, 100], AHEAD, AHEAD, 0, false)
    assert.equal(update.stale(streaming), false, 'the camera as the frame saw it')
    assert.equal(
      update.stale(streaming, [100, 50, 100], AHEAD, AHEAD),
      moved,
      `${scheme} ${zCulling}`,
    )
  }
})
