// A world's page watched as it leaves: hidden a while, the world gives its session back, and a
// glance away keeps it; a hidden page opens none until it is shown; unloaded, the world is
// disposed; kept for a back navigation, released; stopped, nothing is heard any more.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HIDDEN_RELEASE_MS, pageShown, watchPageLeave } from './pageLeave.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

/** A page whose visibility and leaving the test drives, its globals given back after `t`. */
function fakePage(t: { after(fn: () => void): void }) {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const win = new EventTarget()
  const g = globalThis as unknown as Record<string, unknown>
  const names = ['document', 'addEventListener', 'removeEventListener'] as const
  const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(g, name)] as const)
  g.document = doc
  g.addEventListener = win.addEventListener.bind(win)
  g.removeEventListener = win.removeEventListener.bind(win)
  t.after(() => {
    for (const [name, descriptor] of saved)
      if (descriptor) Object.defineProperty(g, name, descriptor)
      else delete g[name]
  })
  const show = (state: string) => {
    doc.visibilityState = state
    doc.dispatchEvent(new Event('visibilitychange'))
  }
  const leave = (persisted: boolean) =>
    win.dispatchEvent(Object.assign(new Event('pagehide'), { persisted }))
  return { show, leave }
}

/** A world whose leaving is said in `said`. */
const sayingWorld = (said: string[]) => ({
  release: () => void said.push('release'),
  dispose: () => void said.push('dispose'),
})

test('hidden a while, the world gives its session back; a glance away keeps it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = fakePage(t)
  const said: string[] = []
  const stop = watchPageLeave(sayingWorld(said))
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
  const page = fakePage(t)
  const said: string[] = []
  const stop = watchPageLeave(sayingWorld(said))
  page.leave(true)
  page.leave(false)
  assert.deepEqual(said, ['release', 'dispose'])
  stop()
  page.leave(false)
  page.show('hidden')
  assert.deepEqual(said, ['release', 'dispose'], 'nothing heard once stopped')
})

test('a hidden page opens no session until it is shown', async (t) => {
  const page = fakePage(t)
  await pageShown()
  page.show('hidden')
  let shown = false
  const opening = pageShown().then(() => (shown = true))
  await new Promise(setImmediate)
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
  await new Promise(setImmediate)
  assert.equal(world.waited.refused, reason, 'refused at once, with the reason')
  assert.ok(await collectUntil(() => !world.held.deref()), 'nothing of it waits on the page')
  page.show('visible')
})

test('without a page, nothing is watched and nothing waits', async () => {
  const stop = watchPageLeave({ release: () => assert.fail(), dispose: () => assert.fail() })
  stop()
  await pageShown()
})
