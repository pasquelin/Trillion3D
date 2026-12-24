// What a session's first image waits for once its view has loaded (`firstImageWaits.ts`, #1745): what was on its way then, once,
// five seconds at most in all. A bed of pebbles had holes in the first images shown, its cut's list of visible clusters too short;
// thin water was missing over its bed, its code and programs on their way.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { followFirstImage } from './firstImage.ts'
import { FIRST_IMAGE_WAITS_MS } from './firstImageWaits.ts'
import { settledRt } from './hold.fixture.ts'
import { unsettledMask } from './unsettled.ts'
import {
  askedWhileLoading,
  firstImageShown,
  pipelinesCompiling,
  track,
} from '../../lighting/deferred/compileLedger.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** A cut whose roots nothing read back yet, and the list it asks. */
const unreadCut = () => ({ rootsRevision: 4, readRevision: 3, visibleAsked: 0, visibleCap: 64 })

/** A session whose view loaded, its first image withheld, and a clock its test moves. */
function loadedRt(t: TestContext, context = {}) {
  const rt = settledRt()
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const device = {} as GPUDevice,
    cut = unreadCut()
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true, streamingBlocks: false })
  Object.assign(rt.run, { gpuSelection: cut })
  Object.assign(rt, { clock: { narrow: () => {}, widen: () => {} } })
  Object.assign(rt.gpu, { device })
  Object.assign(rt.context, context)
  Object.assign(rt.diag, { engineDiagnostic: () => {} })
  const loading = () => (followFirstImage(rt), rt.run.initialLoad)
  return { rt, cut, device, loading, pass: (ms: number) => void (now += ms) }
}

// Mutants: the readback's revision unread, the room asked unread; each red.
test('the first image waits for the readback of its roots, then for the list that readback asked', (t) => {
  const { cut, loading } = loadedRt(t)
  assert.equal(loading(), true, 'no readback counted the roots that joined')
  Object.assign(cut, { readRevision: 4, visibleAsked: 98 })
  assert.equal(loading(), true, 'the list is made longer beside the one in place')
  cut.visibleCap = 98
  assert.equal(loading(), false)
  cut.rootsRevision = 9
  assert.equal(loading(), false, 'shown on: a join after the first image withholds none')
})

test('a longer list the device refuses is waited for no more', (t) => {
  const { cut, loading } = loadedRt(t)
  Object.assign(cut, { readRevision: 4, visibleAsked: 98 })
  assert.equal(loading(), true)
  cut.visibleAsked = 0
  assert.equal(loading(), false)
})

// Mutant: the live revision read in place of the mark's, red: withheld until the bound.
test('a scene that changes its roots at every image shows its first image all the same', (t) => {
  const { cut, loading } = loadedRt(t)
  let shown = 0
  for (let image = 1; image <= 12 && !shown; image++) {
    // Each image moves the roots; its readback lands three images later, asking a list longer again.
    cut.rootsRevision++
    cut.readRevision = cut.rootsRevision - 3
    cut.visibleAsked = 64 + image
    if (image > 6) cut.visibleCap = 70
    if (!loading()) shown = image
  }
  assert.equal(shown, 7, 'once the list the first readback asked is in place')
})

test('what never lands holds the first image no longer than its bound', (t) => {
  const { loading, pass } = loadedRt(t)
  assert.equal(loading(), true)
  pass(FIRST_IMAGE_WAITS_MS - 1)
  assert.equal(loading(), true)
  pass(1)
  assert.equal(loading(), false)
})

test('the first image waits for the programs its frames are held on', async (t) => {
  const { cut, device, loading } = loadedRt(t)
  cut.readRevision = 4
  const { promise, resolve } = createDeferred<void>()
  track(device, promise, true, 'a program')
  assert.equal(loading(), true, 'no image is drawn yet: none was shown')
  resolve()
  await promise
  await turns(1)
  assert.equal(loading(), false)
})

// Mutant: `releaseLoadHeld` dropped, red: the frames held for good on a compile that never ends.
test('a program asked for the load alone that never compiles holds no frame past the bound', (t) => {
  const { device, loading, pass } = loadedRt(t)
  const never = new Promise<void>(() => {}),
    pipeline = { ask: () => track(device, never, true, 'water'), start: () => {} }
  askedWhileLoading(device, pipeline)
  assert.equal(loading(), true)
  assert.equal(pipelinesCompiling(device), true)
  pass(FIRST_IMAGE_WAITS_MS)
  assert.equal(loading(), false)
  assert.equal(pipelinesCompiling(device), false, 'drawn without it, as one asked after')
})

test('a program a frame binds is waited for by the frames past the bound, asked for the load too', (t) => {
  const { device, loading, pass } = loadedRt(t)
  const bound = new Promise<void>(() => {})
  askedWhileLoading(device, { ask: () => track(device, bound, true, 'lit'), start: () => {} })
  track(device, bound, true, 'lit')
  loading()
  pass(FIRST_IMAGE_WAITS_MS)
  loading()
  assert.equal(pipelinesCompiling(device), true)
})

// Unveiled, the images are on screen: a program asked past the view's load must hold none of them.
test('without the veil the load ends with the view, none of these waits made', (t) => {
  const { device, loading } = loadedRt(t, { loadingVeil: false })
  assert.equal(loading(), false)
  assert.equal(firstImageShown(device), true, 'what is asked from now on is swapped in')
})

// Mutant: the list being made read by the still view's mask, red: a view at rest drawn for nothing.
test('a list being made keeps no still view drawing', (t) => {
  const { rt, cut } = loadedRt(t)
  Object.assign(cut, { short: true, readRevision: 4, visibleAsked: 98 })
  const before = unsettledMask(rt)
  Object.assign(cut, { short: false, visibleAsked: 0 })
  assert.equal(before, unsettledMask(rt))
})
