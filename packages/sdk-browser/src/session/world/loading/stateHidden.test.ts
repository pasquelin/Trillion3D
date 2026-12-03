// An image awaited on a hidden page waits for the page to be shown (#1624): a hidden page opens no
// session and draws nothing, so whatever the step under way, that is what a person waits for, said
// as the page is hidden and the step under way said again as it is shown. A load begun after the
// image is no image awaited: it is said as it goes, hidden or not.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { drawing } from './state.fixture.ts'
import { LOADING_WORDS } from './steps.ts'

/** A page whose visibility the test writes, its `visibilitychange` fired at each write. */
function page(t: TestContext, hidden: boolean) {
  const doc = Object.assign(new EventTarget(), {
    visibilityState: hidden ? 'hidden' : 'visible',
  })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc })
  t.after(() => Reflect.deleteProperty(globalThis, 'document'))
  return (shown: boolean) => {
    doc.visibilityState = shown ? 'visible' : 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
  }
}

test('an opening on a hidden page says it waits for the page to be shown, then its step', (t) => {
  const show = page(t, true)
  const { loading, told } = drawing()
  assert.equal(loading.read().step, 'hidden', 'from its creation, whatever the step')
  loading.granted()
  assert.deepEqual(
    [loading.read().step, loading.read().words, loading.read().waiting],
    ['hidden', LOADING_WORDS.hidden, true],
  )
  show(true)
  assert.equal(loading.read().step, 'opening', 'the step under way said again')
  show(false)
  assert.equal(loading.read().step, 'hidden', 'hidden again, said again')
  assert.deepEqual(
    told.map(({ step }) => step),
    ['opening', 'hidden'],
  )
  loading.close()
  show(true)
  assert.equal(loading.read().step, null, 'closed: the page heard no more')
})

test('a load begun after the image is said as it goes, the page hidden or not', (t) => {
  page(t, true)
  const { loading, frame } = drawing()
  loading.granted()
  frame('drawn')
  const load = loading.started()
  assert.equal(loading.read().step, 'models')
  load.ended()
  loading.close()
})
