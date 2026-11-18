// A body's collision named as before the engine renamed its names — a profile
// (`RENAMED.collisionProfile`), a channel (`RENAMED.collisionChannel`) as the body's own, in its
// responses or a query's channels, an `enabled` (`RENAMED.collisionEnabled`), a response
// (`RENAMED.collisionResponse`), a field (`RENAMED.collisionField`) — settles as its twin named
// under the new names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RENAMED } from '../contracts/renamedNames.ts'
import {
  channelIndex,
  channelMaskWords,
  COLLISION_CHANNELS,
  COLLISION_ENABLED,
  COLLISION_PROFILES,
  RESPONSE,
  resolveCollision,
  type CollisionOptions,
} from './collisionChannels.ts'

/** `resolveCollision` of `options` as a page's untyped code writes them, old names too. */
const settled = (options: Record<string, unknown>, fallback = 'solid') =>
  resolveCollision(options as CollisionOptions, fallback as never)

test('every collision profile named as before the rename settles as its new name, given or fallen back on', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [old, name] of Object.entries(RENAMED.collisionProfile)) {
    assert.ok(Object.hasOwn(COLLISION_PROFILES, name), `${name} is a profile`)
    assert.deepEqual(settled({ profile: old }), settled({ profile: name }), `${old} as ${name}`)
    assert.deepEqual(settled({}, old), settled({}, name), `${old} as ${name}, fallen back on`)
  }
})

test('every collision channel named as before the rename is its new one: a body’s, in its responses, in a query', (t) => {
  t.mock.method(console, 'warn', () => {})
  const olds = Object.entries(RENAMED.collisionChannel)
  assert.equal(olds.filter(([old]) => /^(engine|game)Trace\d+$/.test(old)).length, 56)
  for (const [old, name] of olds) {
    assert.ok(COLLISION_CHANNELS.includes(name as never), `${name} is a channel`)
    const as = (channel: string) => ({ channel, responses: { [channel]: 'ignore' } })
    assert.equal(channelIndex(old as never), channelIndex(name as never), `${old} as ${name}`)
    assert.deepEqual(settled(as(old)), settled(as(name)), `${old} as ${name}, a body's`)
    assert.deepEqual(channelMaskWords([old as never]), channelMaskWords([name as never]))
  }
})

test('every enabled and every response named as before the rename is its new one', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [old, name] of Object.entries(RENAMED.collisionEnabled)) {
    assert.ok(Object.hasOwn(COLLISION_ENABLED, name), `${name} is an enabled`)
    assert.deepEqual(settled({ enabled: old }), settled({ enabled: name }), `${old} as ${name}`)
  }
  for (const [old, name] of Object.entries(RENAMED.collisionResponse)) {
    assert.ok(Object.hasOwn(RESPONSE, name), `${name} is a response`)
    const answers = (response: string) => ({ responses: { avatar: response, 30: response } })
    assert.deepEqual(settled(answers(old)), settled(answers(name)), `${old} as ${name}`)
  }
})

test('every field of a collision named as before the rename is its new one, the new one holding where both are given', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [old, name] of Object.entries(RENAMED.collisionField)) {
    assert.deepEqual(settled({ [old]: 'mover' }), settled({ [name]: 'mover' }), `${old} as ${name}`)
    assert.deepEqual(
      settled({ [old]: 'mover', [name]: 'vehicle' }),
      settled({ [name]: 'vehicle' }),
      `${name} holds over ${old}`,
    )
  }
})

test('a collision written wholly as before the rename settles as its twin written now', (t) => {
  t.mock.method(console, 'warn', () => {})
  const before = {
    profile: 'PhysicsActor',
    objectType: 'gameTrace3',
    responses: { visibility: 'overlap', worldStatic: 'block', engineTrace2: 'ignore' },
    enabled: 'queryOnly',
  }
  const now = {
    profile: 'prop',
    channel: 'custom3',
    responses: { sight: 'sense', scenery: 'stop', reserved2: 'ignore' },
    enabled: 'queries',
  }
  assert.deepEqual(settled(before, 'BlockAll'), settled(now))
})
