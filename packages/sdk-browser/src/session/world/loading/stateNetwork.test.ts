// While a read the engine needs waits on the network (the connectivity gate), what a person waits
// for is the network, whatever the step; the step under way comes back once the link answers. A
// world closed hears the gate no more.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { drawing } from './state.fixture.ts'
import { LOADING_WORDS } from './steps.ts'
import { checked } from '../../../geometry/cluster/checked.ts'

/** The platform offline till `back` says `online`, every request answered at once. */
function offline(t: TestContext) {
  let online = false
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  const platform = new EventTarget()
  Object.assign(globalThis, {
    addEventListener: platform.addEventListener.bind(platform),
    removeEventListener: platform.removeEventListener.bind(platform),
  })
  t.after(() => {
    delete (navigator as { onLine?: boolean }).onLine
    delete (globalThis as { addEventListener?: unknown }).addEventListener
    delete (globalThis as { removeEventListener?: unknown }).removeEventListener
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  return () => {
    online = true
    platform.dispatchEvent(new Event('online'))
  }
}

test('a read waiting on the network is what the world waits for, till the link is back', async (t) => {
  const back = offline(t)
  const { loading, told } = drawing()
  loading.granted()
  loading.noted('opening', 'The view opens')
  assert.equal(loading.read().step, 'opening')
  const read = checked('http://cache/manifest.json')
  assert.deepEqual(
    [loading.read().step, loading.read().words, loading.read().completed],
    ['network', LOADING_WORDS.network, null],
    'the network waited for',
  )
  back()
  assert.ok((await read).ok)
  assert.equal(loading.read().step, 'opening', 'the step under way again')
  assert.deepEqual(
    told.map(({ step }) => step),
    ['opening', 'network', 'opening'],
  )
  loading.close()
})

test('a world closed hears the gate no more', async (t) => {
  const back = offline(t)
  const { loading, told } = drawing()
  loading.granted()
  loading.close()
  const before = told.length
  const read = checked('http://cache/a.bin')
  back()
  await read
  assert.equal(told.length, before, 'nothing told once closed')
})
