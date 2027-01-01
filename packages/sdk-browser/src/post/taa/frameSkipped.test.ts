// The temporal pass keeps the number of the image it was last drawn at, and the view's camera of the image before
// (`beginCamera`) is its history's camera where that is the image: an image it skipped leaves it with no camera, and the history
// starts again, as after a cut.
import { imageCounted } from '../../frame/loop/imageCount.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { beginCamera, NEVER_SEEN } from '../../frame/backend/state/previousCamera.ts'
import { createTaaFrameState } from './frameState.ts'
import { keepImage } from './velocityFrame.ts'
import { dropTaaHistory, standCamera } from './landing.ts'
import { commitSubmitted } from '../../gpu/core/frameRetire.ts'
import { resetHistory, stampFor } from '../../gpu/core/stampOnSubmit.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { runtime } from './frame.fixture.ts'

const CUT = TAA_VIEW.at.params

test('the history reads the camera of the image before while its images follow, and starts again over one it skipped', () => {
  const { rt, cam, velocity, frame } = runtime()
  const state = velocity.frame
  frame(true)
  assert.equal(frame(true)![CUT], 0, 'the second image goes on from the first')
  assert.equal(state.seen, rt.run.images, 'the image it was last drawn at')
  assert.equal(
    state.before.image,
    rt.run.images - 1,
    'its camera is the view’s, of the image before',
  )
  assert.equal('previousViewProjection' in state, false, 'it keeps no camera of its own')
  // An image the pass did not run in: the frame begins its camera all the same.
  imageCounted(rt.run)
  beginCamera(rt, cam)
  assert.equal(frame(true)![CUT], 1, 'the history’s image is no longer the one before: a cut')
  assert.equal(state.accumulated, 1, 'the count starts again')
  assert.equal(frame(true)![CUT], 0, 'and goes on from there')
})

// What an image kept of itself is the next image's once it is submitted (`stampFor`): one asked and
// not drawn leaves the image before's — its number, the jitter's rank, the still count —, and its
// retry goes on from it.
test('an image dropped leaves what the image before kept; its retry goes on from it', () => {
  const { rt, velocity, frame } = runtime()
  const state = velocity.frame
  frame(true)
  frame(true)
  const kept = () => ({
    ...{ seen: state.seen, sample: state.sample, accumulated: state.accumulated },
    ...{ stood: state.stoodKept, flicker: state.flickerRan, thin: state.thinRan },
  })
  const held = kept()
  frame(true, undefined, false)
  assert.deepEqual(kept(), held, 'nothing kept')
  assert.equal(frame(true)![CUT], 0, 'the retry goes on from the image before')
  assert.equal(state.seen, rt.run.images)
})

// A history dropped between an image's encode and its submit — the main image held for its slot, the
// page setting the temporal pass meanwhile — takes none of that image's keep: it holds a history no
// longer there, which the next image would reproject on textures no pass wrote.
test('a history dropped while its image waits for its submit takes none of that image’s keep', () => {
  const state = createTaaFrameState()
  const rt = {
    run: { images: 4, gate: { revisions: { scene: 1, resources: 2 } } },
    vis: {},
  } as unknown as WebgpuPagesRuntime
  const waiting = {} as GPUCommandEncoder
  keepImage(rt, waiting, state, [8, 4])
  dropTaaHistory(state)
  commitSubmitted(waiting)
  assert.deepEqual([state.hasHistory, state.seen], [false, NEVER_SEEN])
})

// A record taken again after a reset holds nothing of the image before (#1618 round 7): image A kept
// whole and submitted, the history dropped (a view cut), image B — whose pass did not run, its
// programs compiling — counting its camera alone: B's submit puts back none of A's history.
test('an image after a dropped history, which keeps its camera alone, brings back none of the image before’s', () => {
  const state = createTaaFrameState()
  const rt = {
    run: { images: 4, gate: { revisions: { scene: 1, resources: 2 } } },
    vis: {},
  } as unknown as WebgpuPagesRuntime
  const a = {} as GPUCommandEncoder
  keepImage(rt, a, state, [8, 4])
  commitSubmitted(a)
  assert.equal(state.hasHistory, true)
  dropTaaHistory(state)
  const b = {} as GPUCommandEncoder
  standCamera(state, { viewProjection: new Float64Array(16), eye: [0, 0, 0] } as never, b)
  commitSubmitted(b)
  assert.equal(state.hasHistory, false, 'the history B drew on is the dropped one')
})

// The pass's state and its ring are one history (`linkHistories`): a reset of the state — a level
// changed while an image waits for its submit — drops that image's ring counts as well.
test('a reset of the pass’s state drops the ring counts of an image in flight', () => {
  const state = createTaaFrameState()
  const waiting = {} as GPUCommandEncoder
  stampFor(waiting, state.ring).set('last', 3)
  resetHistory(state, { resourcesSeen: -1 })
  commitSubmitted(waiting)
  assert.equal(state.ring.last, 0)
})
