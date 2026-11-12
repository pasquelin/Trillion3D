// A copy what it replaces waits on never holds the view: a copy whose read fails lands refused, said
// by name — nothing of it to draw, as a load that fails completes empty —, and what it replaced
// leaves at once; one whose read neither lands nor fails is waited `LIVE_MS` at most on the world's
// clock (`leaving.ts`), what it replaced drawn till then. Either way no set waits on it any more, the
// copy in no image. The engine's own session over the mock device (`engineWorld`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as task } from 'node:timers/promises'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { running, type World } from './restyle.fixture.ts'
import { meshSeen, pageFrames } from './replaced.fixture.ts'
import { LIVE_MS } from './residentWait.ts'

/** The world's clock between two frames, in milliseconds: the most a step counts (`stepSpan`). */
const STEP_MS = 100

/** From now on, the read of `mesh`'s content — its packed bytes digested (`cuts.ts`), their first
 *  word the count of its positions (`packDrawn`) — fails, or never ends where `never` says. */
function brokenRead(t: TestContext, mesh: Mesh, never = false) {
  const count = mesh.geometry.attributes.position!.array.length,
    subtle = globalThis.crypto.subtle,
    digest = subtle.digest.bind(subtle)
  t.mock.method(subtle, 'digest', async (...asked: Parameters<SubtleCrypto['digest']>) => {
    const bytes = asked[1]
    if (bytes instanceof ArrayBuffer && new Uint32Array(bytes, 0, 1)[0] === count) {
      if (never) await new Promise<never>(() => {})
      throw new Error('no digest on this origin')
    }
    return digest(...asked)
  })
}

/** `world` drawing a box, replaced in one frame by a sphere whose read `brokenRead` breaks. */
async function replacedByBroken(t: TestContext, world: World, never: boolean) {
  const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  world.scene.add(mesh)
  await running(world, () => world.draws(mesh))
  const copy = object.mesh(geometry.sphere(1, 16, 8), material.meshStandard())
  brokenRead(t, copy, never)
  world.scene.remove(mesh)
  world.scene.add(copy)
  return { mesh, copy }
}

test('a copy whose read fails is refused by name, what it replaces let go at once: no set waits on it', async (t) => {
  const world = engineWorld(t)
  const { mesh, copy } = await replacedByBroken(t, world, false)
  const led = await pageFrames(world, () => [mesh, copy], meshSeen(world), { frames: 50 })
  assert.equal(world.seatOf(mesh), null, 'what it replaced let go')
  assert.ok(
    led.every(({ live }) => !live?.includes(copy)),
    'the copy in no image',
  )
  assert.ok(
    world.said.refused.some((said) => said.startsWith('the geometry of a mesh: its read failed')),
    `refused by name: ${world.said.refused}`,
  )
  assert.deepEqual(world.said.failed, [], 'no failure: the scene resolves on')
  assert.equal(world.runtime.leftBehind(), undefined, 'no set waits: no frame asked for it')
})

test(`a copy whose read neither lands nor fails is waited ${LIVE_MS} ms at most on the world's clock: what it replaces is drawn till then, let go after`, async (t) => {
  const now = new Float64Array(1)
  const world = engineWorld(t, undefined, BACKEND, { clock: now })
  const { mesh, copy } = await replacedByBroken(t, world, true)
  const led = await pageFrames(world, () => [mesh, copy], meshSeen(world), {
    frames: LIVE_MS / STEP_MS + 50,
    between: () => ((now[0] += STEP_MS), task()),
  })
  const left = led.findIndex(({ drawn }) => drawn && !drawn.includes(mesh))
  assert.ok(left >= LIVE_MS / STEP_MS - 1, `drawn till the bound: left at frame ${left}`)
  assert.ok(
    led.slice(0, left).every(({ drawn }) => !drawn || drawn.includes(mesh)),
    'in every image till then',
  )
  assert.equal(world.seatOf(mesh), null, 'let go')
  assert.ok(
    led.every(({ live }) => !live?.includes(copy)),
    'the copy in no image',
  )
  assert.equal(world.runtime.leftBehind(), undefined, 'no set waits: no frame asks for it')
})
