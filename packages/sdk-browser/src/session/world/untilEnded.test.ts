// A wait on a session (`untilEnded`, `reopen.ts`) settles with what it waited on, or with the
// session's close, whichever comes first, and leaves the session once over: a session that lives
// long holds none of the waits it outlived — the view's page waits (`awaitViewPages`), one a call of
// `world.awaitPages()`, kept a reaction each on one promise of its close for its life. A session
// closed says why (`closedBy`): its causes and those of every session closed after it (#1619).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getHeapStatistics } from 'node:v8'
import { gcOf } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { worldReopens } from './reopen.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

const track = () =>
  worldReopens(
    { getContext: () => null } as unknown as HTMLCanvasElement,
    { say() {} },
    () => {},
    () => 0,
  )

test('a wait over leaves the session it waited on; its close ends one still waiting; a refusal passes', async () => {
  const reopens = track(),
    session = {}
  /** `count` waits on `session`, each over before the next. */
  const waits = async (count: number) => {
    for (let at = 0; at < count; at++) await reopens.untilEnded(session, Promise.resolve())
  }
  const gc = gcOf()
  // The least the heap kept over rounds of waits, each after a collection: the code they run,
  // compiled and optimised in the first rounds — later ones under load —, is counted in one round
  // or two, never in all; what a wait leaves behind, in every one.
  let kept = Infinity
  for (let round = 0; round < 5; round++) {
    gc()
    const before = getHeapStatistics().used_heap_size
    await waits(20_000)
    gc()
    kept = Math.min(kept, getHeapStatistics().used_heap_size - before)
  }
  assert.ok(kept < 200_000, `the session holds no wait it outlived: ${kept} bytes for 20000 waits`)
  let ended = false
  void reopens.untilEnded(session, new Promise(() => {})).then(() => (ended = true))
  reopens.closing(session)
  await turns(1)
  assert.ok(ended, 'its close ends a wait still waiting')
  await assert.rejects(reopens.untilEnded({}, Promise.reject(new Error('refused'))), /refused/)
})

test('a session closed says why, with the causes of every session closed after it', () => {
  const reopens = track()
  const [a, b, c] = [{}, {}, {}]
  reopens.closing(null)
  assert.deepEqual(reopens.closedBy(a), [], 'none while it is open')
  reopens.request('device-lost')
  reopens.closing(a)
  assert.deepEqual(reopens.closedBy(a), ['device-lost'])
  // `b` lost while an operation past `a` waited for the next session: its close is `a`'s story too.
  reopens.request('option')
  reopens.closing(b)
  assert.deepEqual(reopens.closedBy(a), ['device-lost', 'option'])
  assert.deepEqual(reopens.closedBy(b), ['option'])
  assert.deepEqual(reopens.closedBy(c), [], 'an open session names none')
})
