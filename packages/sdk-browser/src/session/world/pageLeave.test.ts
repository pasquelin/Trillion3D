// A world's page watched as it leaves: hidden a while, the world gives its session back, and a
// glance away keeps it; a person waiting on the world keeps it hidden, till they no longer do; a
// hidden page opens none until it is shown; unloaded, the world is disposed; kept for a back
// navigation, released, waited on or not; stopped, nothing is heard any more. An operation in
// flight (a lease) keeps a hidden world's session till it ends, at most its bound: a page hidden for
// good gives its GPU back all the same.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  HIDDEN_LEASE_MS,
  HIDDEN_RELEASE_MS,
  pageShown,
  sessionLeases,
  watchPageLeave,
} from './pageLeave.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { fakePage } from './fakePage.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** A world's loading as a test drives it: whether a person waits on it, told to its listeners. */
function drivenLoading(waiting: boolean) {
  const hooks = new Set<() => void>()
  return {
    read: () => ({ waiting }),
    listen(hook: () => void) {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
    set(now: boolean) {
      waiting = now
      for (const hook of [...hooks]) hook()
    },
    get heard() {
      return hooks.size
    },
  }
}

/** A world whose leaving is said in `said`, waited on as `loading` says, leased as `leases` holds. */
const sayingWorld = (said: string[], loading = drivenLoading(false), leases = sessionLeases()) => ({
  release: () => void said.push('release'),
  dispose: () => void said.push('dispose'),
  loading,
  leases,
})

/** A page `t` drives (`fakePage`), watched for a world whose leaving is said in `said`
 *  (`sayingWorld`, its `loading` and `leases` as given): what stops the watch. */
function watched(
  t: Parameters<typeof fakePage>[0],
  loading?: ReturnType<typeof drivenLoading>,
  leases?: ReturnType<typeof sessionLeases>,
) {
  const page = fakePage(t)
  const said: string[] = []
  const stop = watchPageLeave(sayingWorld(said, loading, leases))
  return { page, said, stop }
}

test('hidden a while, the world gives its session back; a glance away keeps it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { page, said, stop } = watched(t)
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_RELEASE_MS / 2)
  page.show('visible')
  t.mock.timers.tick(HIDDEN_RELEASE_MS)
  assert.deepEqual(said, [], 'a glance at another tab keeps the session')
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_RELEASE_MS)
  assert.deepEqual(said, ['release'])
  stop()
})

test('unloaded, the world is disposed; kept for a back navigation, released; stopped, deaf', (t) => {
  const { page, said, stop } = watched(t)
  page.leave(true)
  page.leave(false)
  assert.deepEqual(said, ['release', 'dispose'])
  stop()
  page.leave(false)
  page.show('hidden')
  assert.deepEqual(said, ['release', 'dispose'], 'nothing heard once stopped')
})

test('hidden the whole delay while its first image is awaited, the world keeps its session', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const loading = drivenLoading(true)
  const { page, said, stop } = watched(t, loading)
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_RELEASE_MS * 3)
  assert.deepEqual(said, [], 'the opening a person waits for is not thrown away')
  page.show('visible')
  assert.equal(loading.heard, 0, 'shown, its loading is no longer heard')
  loading.set(false)
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_RELEASE_MS)
  assert.deepEqual(said, ['release'], 'its image shown, hidden the whole delay, it is released')
  stop()
})

test('an image shown while the page is hidden is released the whole delay after it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const loading = drivenLoading(true)
  const { page, said, stop } = watched(t, loading)
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_RELEASE_MS + 1)
  loading.set(false)
  assert.equal(loading.heard, 0, 'nobody waits: its loading is no longer heard')
  t.mock.timers.tick(HIDDEN_RELEASE_MS - 1)
  assert.deepEqual(said, [], 'the delay starts again once nobody waits')
  loading.set(true) // a session opening again, waited on anew
  t.mock.timers.tick(1)
  assert.deepEqual(said, [], 'a wait read as the delay ends keeps it again')
  loading.set(false)
  t.mock.timers.tick(HIDDEN_RELEASE_MS)
  assert.deepEqual(said, ['release'])
  stop()
  assert.equal(loading.heard, 0)
})

test('an operation in flight keeps a hidden world its session till it ends, then the whole delay', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const leases = sessionLeases()
  const { page, said, stop } = watched(t, drivenLoading(false), leases)
  const end = leases.take()
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_RELEASE_MS * 3)
  assert.deepEqual(said, [], 'a path running while the page is hidden keeps its session')
  end()
  end() // a lease ends once
  assert.equal(leases.held, false)
  t.mock.timers.tick(HIDDEN_RELEASE_MS - 1)
  assert.deepEqual(said, [], 'the delay starts again once no lease holds it')
  t.mock.timers.tick(1)
  assert.deepEqual(said, ['release'])
  page.show('visible')
  const again = leases.take()
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_RELEASE_MS)
  page.show('visible')
  again()
  assert.deepEqual(said, ['release'], 'shown before its bound, the session is kept')
  stop()
})

test('a page hidden for good gives its session back past the lease bound, a lease held or not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const leases = sessionLeases()
  const { page, said, stop } = watched(t, drivenLoading(false), leases)
  leases.take() // an operation that never ends
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_LEASE_MS - 1)
  assert.deepEqual(said, [], 'kept up to its bound')
  t.mock.timers.tick(1)
  assert.deepEqual(said, ['release'], 'released at the bound')
  t.mock.timers.tick(HIDDEN_LEASE_MS * 2)
  assert.deepEqual(said, ['release'], 'once')
  // Shown and hidden again, the bound counts from the new hiding.
  page.show('visible')
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_LEASE_MS - 1)
  assert.deepEqual(said, ['release'])
  t.mock.timers.tick(1)
  assert.deepEqual(said, ['release', 'release'])
  stop()
})

test('a person waiting on the world keeps it past the lease bound, as ever', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const loading = drivenLoading(true)
  const leases = sessionLeases()
  const { page, said, stop } = watched(t, loading, leases)
  leases.take()
  page.show('hidden')
  t.mock.timers.tick(HIDDEN_LEASE_MS * 2)
  assert.deepEqual(said, [], 'its opening is not thrown away')
  loading.set(false)
  t.mock.timers.tick(HIDDEN_RELEASE_MS)
  assert.deepEqual(said, ['release'], 'the lease past its bound no longer keeps it')
  stop()
})

test('a page kept for a back navigation is released while its world is waited on', (t) => {
  const { page, said, stop } = watched(t, drivenLoading(true))
  page.leave(true)
  page.leave(false)
  assert.deepEqual(said, ['release', 'dispose'])
  stop()
})

test('a hidden page opens no session until it is shown', async (t) => {
  const page = fakePage(t)
  await pageShown()
  page.show('hidden')
  let shown = false
  const opening = pageShown().then(() => (shown = true))
  await turns(1)
  assert.equal(shown, false)
  page.show('visible')
  await opening
  assert.equal(shown, true)
})

test('a world disposed while its hidden page waits is let go then, not once the page is shown', async (t) => {
  const page = fakePage(t)
  page.show('hidden')
  const ending = new AbortController()
  const world = (() => {
    const disposed = { name: 'a world disposed while hidden' }
    const waited = { refused: undefined as unknown }
    pageShown(ending.signal).then(
      () => assert.fail(disposed.name),
      (error) => void (waited.refused = error),
    )
    return { waited, held: new WeakRef(disposed) }
  })()
  const reason = new DOMException('disposed', 'AbortError')
  ending.abort(reason)
  await turns(1)
  assert.equal(world.waited.refused, reason, 'refused at once, with the reason')
  assert.ok(await collectUntil(() => !world.held.deref()), 'nothing of it waits on the page')
  page.show('visible')
})

test('without a page, nothing is watched and nothing waits', async () => {
  const loading = { read: () => ({ waiting: false }), listen: () => () => {} }
  const leases = sessionLeases()
  const stop = watchPageLeave({ release: assert.fail, dispose: assert.fail, loading, leases })
  stop()
  await pageShown()
})
