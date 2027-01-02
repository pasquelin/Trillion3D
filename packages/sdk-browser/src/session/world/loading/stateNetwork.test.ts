// While a read the engine needs waits on the network (a connectivity gate closed), what a person
// waits for is the network, whatever the step; the step under way comes back once the link answers.
// A world closed hears the gates no more.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { drawing } from './state.fixture.ts'
import { waitingFor } from './steps.ts'
import { checked } from '../../../geometry/cluster/checked.ts'
import { platform } from '../../../geometry/cluster/checked.fixture.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

/** The platform offline, the network failing every request, till `back` says `online` and they are
 *  answered; the timers and `Math.random` in the test's hands, `settle` running out the waits of 0. */
function offline(t: TestContext) {
  const { state, back } = platform(t)
  state.online = false
  t.mock.method(Math, 'random', () => 0)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let down = true
  t.mock.method(globalThis, 'fetch', async () => {
    if (down) throw new TypeError('Failed to fetch')
    return new Response('{}')
  })
  const settle = async () => {
    for (let turn = 0; turn < 8; turn++) {
      t.mock.timers.tick(0)
      await turns(1)
    }
  }
  return { back: () => ((down = false), back()), settle }
}

test('a read waiting on the network is what the world waits for, till the link is back', async (t) => {
  const { back, settle } = offline(t)
  const { loading, told } = drawing()
  loading.granted()
  loading.noted('opening', 'The view opens')
  assert.equal(loading.read().step, 'opening')
  const read = checked('http://state/manifest.json')
  await settle() // its request failed, offline: its gate closed, it waits
  assert.deepEqual(
    [loading.read().step, loading.read().words, loading.read().completed],
    ['network', waitingFor('state'), null],
    'the host waited on',
  )
  back()
  await settle()
  assert.ok((await read).ok)
  assert.equal(loading.read().step, 'opening', 'the step under way again')
  // The session's first step makes the meshes and the models whole: the share moves, the step not.
  assert.deepEqual(
    told.map(({ step }) => step),
    ['opening', 'opening', 'network', 'opening'],
  )
  loading.close()
})

test('a world closed hears the gate no more', async (t) => {
  const { back, settle } = offline(t)
  const { loading, told } = drawing()
  loading.granted()
  loading.close()
  const before = told.length
  const read = checked('http://closed/a.bin')
  await settle()
  back()
  await settle()
  await read
  assert.equal(told.length, before, 'nothing told once closed')
})
