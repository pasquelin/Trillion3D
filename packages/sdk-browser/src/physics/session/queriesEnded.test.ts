// A scene query its session ends before answering — the physics turned off, or opened again on new
// options (`reopen`) — is refused (`PHYSICS_OFF`), never left waiting: a page that awaits a ray at
// a scene's change goes on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAST_WORDS, OVERLAP_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { fakeWorkers, loaded } from '../worker.fixture.ts'
import { createWorldPhysics } from '../worldPhysics.ts'

/** A world's physics on fake workers, on, its session loaded: what its workers were sent; `ready`
 *  says the last worker is, `answer` has it answer its last query. */
async function physicsOn() {
  const sent: { type: string; id?: number }[] = []
  const { workers, restore } = fakeWorkers((message) => sent.push(message as never))
  const runtime = { invalidate() {}, explorer: null }
  const physics = createWorldPhysics(runtime, new Group(), () => new Camera('perspective'), true)
  await loaded()
  const ready = () => workers.at(-1)!.onmessage({ data: { type: 'ready' } })
  const answer = (hits: Uint32Array) => {
    const { type, id } = sent.at(-1)!
    workers.at(-1)!.onmessage({ data: { type, id, hits } })
  }
  return { physics, ready, answer, restore }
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

test('a query waiting for its worker is refused when its session ends first; one asked of the session opened again is answered there', async () => {
  const { physics, ready, answer, restore } = await physicsOn()
  try {
    const waiting = physics.session()!.cast(new Uint32Array(CAST_WORDS))
    physics.handle.fixedStep = 1 / 120
    await refusedNow(waiting)
    await loaded()
    ready()
    const asked = physics.session()!.cast(new Uint32Array(CAST_WORDS))
    const hits = new Uint32Array(CAST_WORDS)
    answer(hits)
    assert.equal(await asked, hits, 'answered by the session opened again')
  } finally {
    restore()
  }
})
