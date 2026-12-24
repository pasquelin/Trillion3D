// What a session's first image waits for past its view's load (`firstImageWaits.ts`, #1745): a view drawn with a part missing.
// A bed of pebbles had holes in the first images shown, its cut's list of visible clusters too short; thin water was missing over
// its bed, its code on its way.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { followFirstImage } from './firstImage.ts'
import { settledRt } from './hold.fixture.ts'
import { firstImageShown } from '../../lighting/deferred/compileLedger.ts'

/** The longest the waits hold the first image, as `docs/RESIDENCY.md` says it. */
const BOUND_MS = 5000

/** A session whose view loaded, its roots not read back, its first image withheld; a clock its test moves. */
function loadedRt(t: TestContext, context = {}) {
  const rt = settledRt()
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const device = {} as GPUDevice,
    cut = { unread: true, visibleAsked: 0, visibleCap: 64 }
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true, streamingBlocks: false })
  Object.assign(rt.run, { gpuSelection: cut, frameHeld: false, heldEmpty: false })
  Object.assign(rt, { clock: { narrow: () => {}, widen: () => {} } })
  Object.assign(rt.gpu, { device })
  Object.assign(rt.context, context)
  Object.assign(rt.diag, { engineDiagnostic: () => {} })
  /** An image entered: whether the session loads still. */
  const loading = () => (followFirstImage(rt), rt.run.initialLoad)
  return { rt, cut, device, loading, pass: (ms: number) => void (now += ms) }
}

// Mutants: `unread` unread, the room asked unread; each red.
test('the first image waits for the readback of its roots, then for the list that readback asked', (t) => {
  const { cut, loading } = loadedRt(t)
  assert.equal(loading(), true, 'no readback counted the roots that joined')
  Object.assign(cut, { unread: false, visibleAsked: 98 })
  assert.equal(loading(), true, 'the list is made longer beside the one in place')
  cut.visibleCap = 98
  assert.equal(loading(), false)
  cut.unread = true
  assert.equal(loading(), false, 'shown on: a join after the first image withholds none')
})

test('a longer list the device refuses is waited for no more', (t) => {
  const { cut, loading } = loadedRt(t)
  Object.assign(cut, { unread: false, visibleAsked: 98 })
  assert.equal(loading(), true)
  cut.visibleAsked = 0
  assert.equal(loading(), false)
})

// Mutant: the images unread not counted, red: withheld five seconds.
test('a scene that changes its roots at every image shows its first image three images later', (t) => {
  const { loading } = loadedRt(t)
  assert.deepEqual([loading(), loading(), loading(), loading()], [true, true, true, false])
})

test('an entry that draws no image counts for none: the readback is waited for', (t) => {
  const { rt, loading } = loadedRt(t)
  for (const held of ['frameHeld', 'heldEmpty']) {
    Object.assign(rt.run, { frameHeld: false, heldEmpty: false, [held]: true })
    for (let entry = 0; entry < 9; entry++) assert.equal(loading(), true, held)
  }
})

test('a new cut adopted meanwhile is waited for as the first: its readback, then its list', (t) => {
  const { rt, cut, loading } = loadedRt(t)
  Object.assign(cut, { unread: false, visibleAsked: 98 })
  assert.equal(loading(), true)
  const next = { unread: true, visibleAsked: 0, visibleCap: 64 }
  Object.assign(rt.run, { gpuSelection: next })
  assert.equal(loading(), true, 'not read back')
  Object.assign(next, { unread: false, visibleAsked: 98 })
  assert.equal(loading(), true, 'its list too short')
  next.visibleCap = 98
  assert.equal(loading(), false)
})

// Mutants: the time spent set back by a load, or a load's time counted; each red.
test('a scene that loads again before the first image is waited for again, within the one bound', (t) => {
  let arriving = false
  const { cut, loading, pass } = loadedRt(t, { arriving: () => arriving })
  Object.assign(cut, { unread: false, visibleAsked: 98 })
  assert.equal(loading(), true)
  pass(BOUND_MS - 1)
  assert.equal(loading(), true)
  arriving = true
  pass(BOUND_MS)
  assert.equal(loading(), true, 'the load takes the time it takes')
  arriving = false
  pass(BOUND_MS)
  assert.equal(loading(), true, 'what it brought is waited for')
  pass(1)
  assert.equal(loading(), false, 'the bound: one for the opening')
})

// Unveiled, the images are on screen: a program asked past the view's load must hold none of them.
test('without the veil the load ends with the view, none of these waits made', (t) => {
  const { device, loading } = loadedRt(t, { loadingVeil: false })
  assert.equal(loading(), false)
  assert.equal(firstImageShown(device), true, 'what is asked from now on is swapped in')
})
