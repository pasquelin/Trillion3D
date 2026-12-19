// An image awaited on a hidden page waits for the page to be shown (#1624): a hidden page opens no
// session and draws nothing, so whatever the step under way, that is what a person waits for, said
// as the page is hidden and the step under way said again as it is shown. A load begun after the
// image is no image awaited: it is said as it goes, hidden or not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawing } from './state.fixture.ts'
import { LOADING_WORDS } from './steps.ts'
import { fakePage } from '../fakePage.fixture.ts'

test('an opening on a hidden page says it waits for the page to be shown, then its step', (t) => {
  const { show } = fakePage(t)
  show('hidden')
  const { loading, told } = drawing()
  assert.equal(loading.read().step, 'hidden', 'from its creation, whatever the step')
  loading.granted()
  assert.deepEqual(
    [loading.read().step, loading.read().words, loading.read().waiting],
    ['hidden', LOADING_WORDS.hidden, true],
  )
  show('visible')
  assert.equal(loading.read().step, 'opening', 'the step under way said again')
  show('hidden')
  assert.equal(loading.read().step, 'hidden', 'hidden again, said again')
  // The device granted on the hidden page moves the share of the opening: told, still hidden.
  assert.deepEqual(
    told.map(({ step }) => step),
    ['hidden', 'opening', 'hidden'],
  )
  loading.close()
  show('visible')
  assert.equal(loading.read().step, null, 'closed: the page heard no more')
})

test('a load begun after the image is said as it goes, the page hidden or not', (t) => {
  fakePage(t).show('hidden')
  const { loading, frame } = drawing()
  loading.granted()
  frame('drawn')
  const load = loading.started()
  assert.equal(loading.read().step, 'models')
  load.ended()
  loading.close()
})
