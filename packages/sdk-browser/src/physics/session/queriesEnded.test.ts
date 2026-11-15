// A scene query its session ends before answering is never left waiting: the physics turned off,
// it is refused (`PHYSICS_OFF`), and a page that awaits a ray at a scene's change goes on; opened
// again on new envelopes (`reopen`), it is answered — by the ended worker if it was asked of it,
// which answers it before it hands its world on, else — or should it fail first — by the session
// opened in its place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAST_WORDS, OVERLAP_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { fakeWorkers, loaded } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'

/** A world's physics on fake workers, on, its session loaded: what its workers were sent; `ready`
 *  says the last worker is, `answer` has it answer its last query. */
async function physicsOn() {
  const sent: { type: string; id?: number }[] = []
  const { workers, restore } = fakeWorkers((message) => sent.push(message as never))
  const runtime = { invalidate() {}, explorer: null }
  const physics = worldPhysicsAlone(runtime, new Group(), () => new Camera('perspective'), true)
  await loaded()
  const ready = () => workers.at(-1)!.onmessage({ data: { type: 'ready' } })
  const answer = (hits: Uint32Array) => {
    const { type, id } = sent.at(-1)!
    workers.at(-1)!.onmessage({ data: { type, id, hits } })
  }
  return { physics, ready, answer, restore, workers, sent }
}

/** What a query the session ended before answering is refused with. */
const refused = { code: 'PHYSICS_OFF', message: /ended before it answered/ }

/** `query`, refused at once — by the next turn, every worker here a fake —, never left waiting: a
 *  query waiting past it fails the test rather than holding it. */
const refusedNow = (query: Promise<unknown>) =>
  assert.rejects(
    Promise.race([
      query,
      new Promise((done) => setImmediate(() => done('still waiting'))).then((left) => {
        throw new Error(String(left))
      }),
    ]),
    refused,
  )

test('a query asked of a running session is refused when the physics is turned off before it answers', async () => {
  const { physics, ready, restore } = await physicsOn()
  try {
    ready()
    const session = physics.session()!
    const ray = session.cast(new Uint32Array(CAST_WORDS))
    const overlap = session.overlap(new Uint32Array(OVERLAP_WORDS))
    physics.handle.enabled = false
    await refusedNow(ray)
    await refusedNow(overlap)
    await refusedNow(session.cast(new Uint32Array(CAST_WORDS)))
  } finally {
    restore()
  }
})

test('a query waiting for its worker when the session opens again is asked of the new one, and answered there', async () => {
  const { physics, ready, answer, restore } = await physicsOn()
  try {
    const old = physics.session()!
    const waiting = old.cast(new Uint32Array(CAST_WORDS))
    physics.handle.budget.bodies = 8
    await new Promise((done) => setImmediate(done))
    ready()
    await new Promise((done) => setImmediate(done))
    const hits = new Uint32Array(CAST_WORDS)
    answer(hits)
    assert.equal(await waiting, hits, 'answered by the session opened again')
    const late = old.cast(new Uint32Array(CAST_WORDS))
    answer(hits)
    assert.equal(await late, hits, 'asked of the ended one after: answered by the new one')
  } finally {
    restore()
  }
})

test('a query asked of a running session when it opens again is answered by its worker before it ends', async () => {
  const { physics, ready, answer, restore, workers, sent } = await physicsOn()
  try {
    ready()
    const ray = physics.session()!.cast(new Uint32Array(CAST_WORDS))
    physics.handle.budget.bodies = 8
    assert.equal(workers[0].ended, false, 'kept until it answers')
    const { type, id } = sent.filter((one) => one.type === 'cast').at(-1)!
    const hits = new Uint32Array(CAST_WORDS)
    workers[0].onmessage({ data: { type, id, hits } })
    assert.equal(await ray, hits)
    assert.equal(workers[0].ended, true, 'answered: ended')
    ready()
    const asked = physics.session()!.cast(new Uint32Array(CAST_WORDS))
    answer(hits)
    assert.equal(await asked, hits, 'the new one answers its own')
  } finally {
    restore()
  }
})

test('a query asked of a running session when it opens again, its worker failing before it answers, is asked of the new one', async () => {
  const { physics, ready, answer, restore, workers } = await physicsOn()
  try {
    ready()
    const ray = physics.session()!.cast(new Uint32Array(CAST_WORDS))
    physics.handle.budget.bodies = 8
    const fatal = { type: 'error', code: 'PHYSICS_FAILED', message: 'lost', fatal: true }
    workers[0].onmessage({ data: fatal })
    assert.equal(workers[0].ended, true, 'failed: ended')
    ready()
    await new Promise((done) => setImmediate(done))
    const hits = new Uint32Array(CAST_WORDS)
    answer(hits)
    assert.equal(await ray, hits, 'answered by the session opened again, never refused')
  } finally {
    restore()
  }
})
