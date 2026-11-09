// What a ray cast before a world opens waits for (`openedOf`): the world's opening through, never
// failing, answered at once where it holds a session, has none on its way, or is disposed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { openedOf } from './readiness.ts'

/** A world's runtime parts as `openedOf` reads them, a model loading when `loading` is given. */
function parts(loading?: Promise<unknown>) {
  const state = { explorer: null as object | null, disposed: false }
  return {
    state,
    parts: {
      state,
      resolves: { running: null },
      inputs: { loading: () => loading },
    } as unknown as Parameters<typeof openedOf>[0],
  }
}

/** An opening under way, its loop cleared once through as `requestLoop.ts` clears it. */
function opening(pass: Promise<void>) {
  const reopens: { running: Promise<void> | null } = { running: null }
  reopens.running = pass.finally(() => void (reopens.running = null))
  return reopens
}

test('a world holding its session, disposed, or with none on its way is answered at once', async () => {
  const held = parts()
  held.state.explorer = {}
  assert.equal(await openedOf(held.parts, { running: null }), true)
  // Disposed, the session it held let go: none to cast at.
  const disposed = parts()
  disposed.state.explorer = {}
  disposed.state.disposed = true
  assert.equal(await openedOf(disposed.parts, { running: Promise.resolve() }), false)
  assert.equal(await openedOf(parts().parts, { running: null }), false, 'nothing on its way')
})

test('an opening is waited for through its steps, and one that fails ends the wait without failing it', async () => {
  // A model loading, then the opening it starts, which opens the session.
  let landed!: () => void
  const loading = new Promise<void>((resolve) => (landed = resolve))
  const world = parts(loading)
  const reopens: { running: Promise<void> | null } = { running: null }
  const answer = openedOf(world.parts, reopens)
  reopens.running = opening(Promise.resolve().then(() => void (world.state.explorer = {}))).running
  landed()
  assert.equal(await answer, true)
  // An opening that throws: no session, no rejection.
  const failed = parts()
  assert.equal(await openedOf(failed.parts, opening(Promise.reject(new Error('refused')))), false)
})

test('a hidden page opens no session until shown: none waited for', async () => {
  const page = globalThis as { document?: unknown }
  const before = page.document
  page.document = { visibilityState: 'hidden' }
  try {
    const world = parts()
    assert.equal(await openedOf(world.parts, opening(new Promise(() => {}))), false)
  } finally {
    page.document = before
  }
})
