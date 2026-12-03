// A physics query written as before the engine renamed its names — its collision under `channel`,
// the channels it seeks under `objectTypes` (`RENAMED.queryField`), the fields, channels and
// answers of its collision (`RENAMED.collisionField`, `collisionChannel`, `collisionResponse`), an
// overlap's `blocking` mode (`RENAMED.overlapMode`) — asks the module the very words its twin
// written under the new names asks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../math/src/constants.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { HIT_WORDS } from '../../../sdk-core/src/physics/layout.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import { physicsOverlap, type OverlapOptions } from './overlap.ts'
import { physicsRaycast, type PhysicsRaycastOptions } from './raycast.ts'
import type { PhysicsSession } from './session/session.ts'

/** A session that keeps the words of each query it is asked and meets nothing. */
function asking() {
  const asked: number[][] = []
  const session = {
    cast: async (query: Uint32Array) => {
      asked.push(Array.from(query))
      return new Uint32Array(HIT_WORDS).fill(NO_INDEX)
    },
    overlap: async (query: Uint32Array) => {
      asked.push(Array.from(query))
      return new Uint32Array(0)
    },
    engineIdOf: () => -1,
  } as unknown as PhysicsSession
  return { session, asked }
}

const RAY = new Ray(new Vector3(0, 1, 0), new Vector3(0, 0, -1))

/** The words `options`, as a page's untyped code writes them, ask of a raycast. */
async function castWords(options: Record<string, unknown>) {
  const { session, asked } = asking()
  const given = { exact: true, ...options } as unknown as PhysicsRaycastOptions
  await physicsRaycast(session, RAY, given, 10)
  return asked[0]
}

/** The words `options`, as a page's untyped code writes them, ask of an overlap. */
async function overlapWords(options: Record<string, unknown>) {
  const { session, asked } = asking()
  const at = { x: 1, y: 2, z: 3 }
  await physicsOverlap(session, { type: 'sphere', radius: 1 }, {
    at,
    ...options,
  } as unknown as OverlapOptions)
  return asked[0]
}

test('a raycast written as before the rename asks the words of its twin written now', async (t) => {
  t.mock.method(console, 'warn', () => {})
  assert.deepEqual(
    await castWords({ channel: { objectType: 'camera', responses: { visibility: 'overlap' } } }),
    await castWords({ collision: { channel: 'camera', responses: { sight: 'sense' } } }),
    'its collision',
  )
  assert.deepEqual(
    await castWords({ channel: { responses: { worldDynamic: 'block' } } }),
    await castWords({ collision: { responses: { mover: 'stop' } } }),
    'its collision, on the sight channel it names none',
  )
  assert.deepEqual(
    await castWords({ objectTypes: ['physicsBody', 'gameTrace2'] }),
    await castWords({ channels: ['prop', 'custom2'] }),
    'the channels it seeks',
  )
  assert.notDeepEqual(await castWords({ channels: ['prop'] }), await castWords({}))
})

test('an overlap written as before the rename asks the words of its twin written now', async (t) => {
  t.mock.method(console, 'warn', () => {})
  assert.deepEqual(
    await overlapWords({ channel: { objectType: 'avatar' }, mode: 'blocking' }),
    await overlapWords({ collision: { channel: 'avatar' }, mode: 'stopping' }),
    'its collision and its mode',
  )
  assert.deepEqual(
    await overlapWords({ objectTypes: ['worldDynamic'], mode: 'any' }),
    await overlapWords({ channels: ['mover'], mode: 'any' }),
    'the channels it seeks',
  )
  assert.notDeepEqual(
    await overlapWords({ mode: 'stopping' }),
    await overlapWords({ mode: 'any' }),
    'stopping is a mode of its own',
  )
})

test('an overlap mode a page does not name is refused, never written as the word of another mode', async () => {
  // The layout's table holds the module's own modes of channels sought, and every object's words:
  // a typo was written 0, all bodies listed, and `multiSought` with no channels found none.
  for (const mode of ['stoping', 'toString', 'multiSought', 'anySought', '__proto__', 2])
    await assert.rejects(overlapWords({ mode }), (error: unknown) => {
      assert.ok(error instanceof EngineError, String(mode))
      assert.equal(error.code, 'OVERLAP_MODE')
      assert.match(error.message, /does not exist: multi, any, stopping\./)
      assert.deepEqual(error.details, { mode })
      return true
    })
  assert.deepEqual(await overlapWords({}), await overlapWords({ mode: 'multi' }), 'multi for none')
})

test("a query's collision written as a channel alone is the collision on that channel, by name or number", async (t) => {
  t.mock.method(console, 'warn', () => {})
  const onCamera = await castWords({ collision: { channel: 'camera' } })
  assert.notDeepEqual(onCamera, await castWords({}), 'the camera channel is not the fallback')
  // A body's syntax written on a query: the earlier `channel` field read as `collision`.
  assert.deepEqual(await castWords({ channel: 'camera' }), onCamera, 'the earlier channel field')
  assert.deepEqual(await castWords({ collision: 'camera' }), onCamera, 'by name')
  assert.deepEqual(await castWords({ collision: 4 }), onCamera, 'by number')
  assert.deepEqual(
    await castWords({ collision: 'pawn' }),
    await castWords({ collision: { channel: 'avatar' } }),
    'an earlier channel name',
  )
  const onAvatar = await overlapWords({ collision: { channel: 'avatar' } })
  assert.notDeepEqual(onAvatar, await overlapWords({}))
  assert.deepEqual(await overlapWords({ channel: 'avatar' }), onAvatar, "an overlap's too")
  assert.deepEqual(await overlapWords({ collision: 'avatar' }), onAvatar)
})

test("a query's collision that is neither a channel nor an object is refused, never read as its fallback", async () => {
  for (const collision of [true, ['camera'], () => 'camera'])
    for (const words of [castWords, overlapWords])
      await assert.rejects(words({ collision }), (error: unknown) => {
        assert.ok(error instanceof EngineError)
        assert.equal(error.code, 'COLLISION_CHANNEL')
        assert.match(error.message, /is a channel, by name or by number, or a collision/)
        assert.equal((error.details as { collision: unknown }).collision, collision)
        return true
      })
  // A name of no channel is refused by the channel's own refusal.
  await assert.rejects(castWords({ collision: 'nowhere' }), { code: 'COLLISION_CHANNEL' })
})
