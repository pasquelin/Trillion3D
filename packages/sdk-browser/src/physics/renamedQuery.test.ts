// A physics query written as before the engine renamed its names — its collision under `channel`,
// the channels it seeks under `objectTypes` (`RENAMED.queryField`), the fields, channels and
// answers of its collision (`RENAMED.collisionField`, `collisionChannel`, `collisionResponse`), an
// overlap's `blocking` mode (`RENAMED.overlapMode`) — asks the module the very words its twin
// written under the new names asks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../math/src/constants.ts'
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
