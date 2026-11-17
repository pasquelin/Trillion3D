// The load's pace (`VoxelPace.loading`, `createVoxelLine`): before the session's first image no image is watched, and a build waits for
// neither the refresh's measure nor an image's turn — a chunk goes as soon as one may fly, four at most, the line waits only for the
// oldest's results once none may, and each lands as it comes —, each chunk within the frame the load takes (`imageShareMs`). Paced by
// the images then, a chart's builds waited for the refresh to be measured and took 1.2 to 1.8 s of images for some 30 ms of the
// device's work, its first image shown without them (#1599). Once the first image is shown the same line is paced again: no chunk
// without an image, one sent an image (`voxelKernelFlight.test.ts`, `voxelKernelShare.test.ts`).
// Mutants, each red: `loading ? FALLBACK_REFRESH_MS :` dropped from `imageShareMs` (no share known while loading: nothing sent);
// `if (!pace.loading()) await pace.turn(signal)` as `await pace.turn(signal)` (a chunk waits for an image); the branch that goes on at
// once where a chunk may fly dropped (the line waits for a chunk none sent: it fails); `pace.loading()` answering `true` once shown (a
// chunk sent without an image); `cameOf`'s abort listener dropped (an abort with chunks in flight never ends the build: the timeout).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import { FALLBACK_REFRESH_MS } from '../../../frame/scale/scaleTargets.ts'
import { createImagePace, createVoxelKernel, imageShareMs } from './voxelKernel.ts'
import { device, groups, job, settle } from './voxelKernel.fixture.ts'

/** A session's pace, its first image not shown while `state.loading`, its refresh `state.refreshMs` (none measured by default). */
function paceOf(state: { loading: boolean; refreshMs: number | null }) {
  return createImagePace(
    () => imageShareMs(state.refreshMs, 10, false, state.loading),
    () => state.loading,
  )
}

/** A device whose read-backs come when the test lets them (`come`), and what it saw; the page's clock stands, so a chunk's thread
 *  part reads none and each chunk is twice the largest landed (`pacedChunk`). */
function heldDevice(t: TestContext) {
  t.mock.method(performance, 'now', () => 0)
  const due: (() => void)[] = []
  const { gpu, seen } = device({ map: () => new Promise<void>((come) => due.push(come)) })
  const come = async () => {
    for (const result of due.splice(0)) result()
    await settle()
  }
  return { gpu, seen, due, come }
}

/** `built` told on `state` once it ended. */
function followed(built: Promise<void>) {
  const state = { ended: false }
  void built.then(() => (state.ended = true))
  return state
}

test('the load’s share is the whole frame the load takes, known whether the refresh is measured or not; the world’s clock keeps its own', () => {
  assert.equal(imageShareMs(null, 10, false, true), FALLBACK_REFRESH_MS)
  assert.equal(imageShareMs(1000 / 120, 10, false, true), FALLBACK_REFRESH_MS)
  assert.equal(imageShareMs(1000 / 60, 10, true, true), Infinity, 'unbounded, loading or not')
  assert.equal(paceOf({ loading: true, refreshMs: null }).loading(), true)
  assert.equal(createImagePace(() => 0).loading(), false, 'a pace with no load: paced')
})

test('before the first image a build waits for no image nor refresh: four chunks fly at once, each landing as it comes sends the next', async (t) => {
  const { gpu, seen, due, come } = heldDevice(t)
  const pace = paceOf({ loading: true, refreshMs: null })
  const landed: number[] = []
  const built = createVoxelKernel(gpu, pace)(job(WORKGROUP * 4096), (_, results) =>
    landed.push(results.length / 2),
  )
  const state = followed(built)
  await settle()
  assert.equal(seen.submits, 4, 'four chunks in flight, no image submitted, no refresh measured')
  assert.equal(due.length, 4)
  await come()
  assert.equal(landed.length, 4, 'their results came: all landed')
  assert.equal(seen.submits, 8, 'and four more sent')
  for (let round = 0; !state.ended && round < 16; round++) await come()
  await built
  assert.deepEqual(
    landed,
    groups(64, 16, 16, 16, 128, 128, 128, 128, 256, 256, 256, 256, 512, 512, 512, 512, 400),
    'built without one image: each chunk twice the largest landed, within the load’s share',
  )
})

test('once the first image is shown, the same line is paced again: no chunk without an image, one sent an image', async (t) => {
  const { gpu, seen, come } = heldDevice(t)
  const session = { loading: true, refreshMs: null as number | null }
  const pace = paceOf(session)
  const built = createVoxelKernel(gpu, pace)(job(WORKGROUP * 4096), () => {})
  const state = followed(built)
  await settle()
  assert.equal(seen.submits, 4, 'loading: four at once')
  // The first image shown, the refresh measured.
  Object.assign(session, { loading: false, refreshMs: 1000 / 60 })
  await come()
  const shown = seen.submits
  assert.ok(shown <= 5, 'the turn begun at the load’s pace sends one chunk at most')
  await come()
  await come()
  assert.equal(seen.submits, shown, 'shown: none sent without an image')
  for (let image = 0; image < 3; image++) {
    const before: number = seen.submits
    pace.submitted()
    await come()
    assert.equal(seen.submits - before, 1, 'one chunk an image')
  }
  for (let image = 0; !state.ended && image < 256; image++) {
    pace.submitted()
    await come()
  }
  await built
})

test(
  'a build aborted before the first image with chunks in flight ends with the abort’s reason and frees what it made',
  { timeout: 5000 },
  async () => {
    const { gpu, seen } = device({ map: () => new Promise<void>(() => {}) })
    const abort = new AbortController()
    const pace = paceOf({ loading: true, refreshMs: null })
    const built = createVoxelKernel(gpu, pace, abort.signal)(job(WORKGROUP * 512), () => {})
    await settle()
    assert.equal(seen.submits, 4, 'four in flight, their results never coming')
    abort.abort(new Error('gone'))
    await assert.rejects(built, /gone/)
    assert.equal(seen.destroyed, 8, 'the scene, the chunk, the points, the values, four read-backs')
  },
)
