// The page's one context, held by the browser until the page is first touched, is woken by the
// first gesture the browser counts as one — on a touch screen its release —, and listened for until
// it really runs.
import assert from 'node:assert/strict'
import { test } from 'node:test'

/** The listeners the page holds, by event. */
const listening = new Map<string, Set<() => void>>()
const page = globalThis as unknown as Record<string, unknown>
page.addEventListener = (type: string, listener: () => void) =>
  void (listening.get(type) ?? listening.set(type, new Set()).get(type)!).add(listener)
page.removeEventListener = (type: string, listener: () => void) =>
  void listening.get(type)?.delete(listener)
const fire = (type: string) => {
  for (const listener of [...(listening.get(type) ?? [])]) listener()
}
const listened = () => [...listening].filter(([, set]) => set.size).map(([type]) => type)

/** A context a browser holds suspended: a resume runs it only once `unlocks`. */
class HeldContext {
  state = 'suspended'
  unlocks = false
  async resume() {
    if (this.unlocks) this.state = 'running'
  }
  async close() {
    this.state = 'closed'
  }
  /** Ends the decode under way. */ decoded: (() => void) | null = null
  decodeAudioData() {
    return new Promise<string>((resolve) => (this.decoded = () => resolve('samples')))
  }
}
page.AudioContext = HeldContext

test('the context wakes at the first gesture that runs it, the listeners kept until then', async () => {
  const { pageAudioContext } = await import('./pageAudioCode.ts')
  const context = pageAudioContext() as unknown as HeldContext
  assert.deepEqual(listened().sort(), ['keydown', 'mousedown', 'pointerup', 'touchend'])
  fire('pointerup') // a gesture the browser did not count: the context stays held
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(context.state, 'suspended')
  assert.equal(listened().length, 4, 'still listening')
  context.unlocks = true
  fire('touchend')
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(context.state, 'running')
  assert.deepEqual(listened(), [], 'no longer listening once it runs')
})

test('the context the last hold closes is no longer listened for; the next is a new one', async (t) => {
  const { heldPageContext, pageAudioContext } = await import('./pageAudioCode.ts')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  heldPageContext().letGo(0) // whatever the page held before: closed, none held
  t.mock.timers.tick(1)
  const hold = heldPageContext()
  const held = hold.context as unknown as HeldContext
  assert.equal(listened().length, 4, 'a new context, held until a gesture')
  hold.letGo(0.012)
  t.mock.timers.tick(13)
  assert.deepEqual([held.state, listened()], ['closed', []])
  assert.notEqual(pageAudioContext(), held)
})

test('a close waits for the fades of what was stopped, and a hold taken meanwhile keeps the context', async (t) => {
  const { heldPageContext } = await import('./pageAudioCode.ts')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const first = heldPageContext()
  const context = first.context as unknown as HeldContext
  first.letGo(0.012)
  t.mock.timers.tick(10)
  assert.notEqual(context.state, 'closed', 'open while the fades are heard')
  const again = heldPageContext()
  t.mock.timers.tick(100)
  assert.equal(again.context as unknown, context, 'held again before the close: kept')
  assert.notEqual(context.state, 'closed')
  again.letGo(0.012)
  t.mock.timers.tick(13)
  assert.equal(context.state, 'closed')
})

test('a decode under way holds the context: a close that came due meanwhile waits for it', async (t) => {
  const { decodeSound, heldPageContext } = await import('./pageAudioCode.ts')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const hold = heldPageContext()
  const context = hold.context as unknown as HeldContext
  const decoded = decodeSound(new ArrayBuffer(8))
  hold.letGo(0.012)
  t.mock.timers.tick(13)
  assert.notEqual(context.state, 'closed', 'not under its decode')
  context.decoded?.()
  assert.equal(await decoded, 'samples')
  assert.equal(context.state, 'closed', 'closed as the decode ended')
})
