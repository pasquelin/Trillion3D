// A body's collision named as before the engine renamed its names — a profile
// (`RENAMED.collisionProfile`), a channel (`RENAMED.collisionChannel`) as the body's own, in its
// responses or a query's types — settles as its twin named under the new names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RENAMED } from '../contracts/renamedNames.ts'
import {
  channelIndex,
  objectTypeWords,
  resolveCollision,
  type CollisionOptions,
} from './collisionChannels.ts'

test('a collision profile named as before the rename settles as its new name', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [old, name] of Object.entries(RENAMED.collisionProfile))
    assert.deepEqual(
      resolveCollision({ profile: old } as CollisionOptions, 'BlockAll'),
      resolveCollision({ profile: name } as CollisionOptions, 'BlockAll'),
      `${old} as ${name}`,
    )
})

test('a collision channel named as before the rename is its new one: a body’s, in its responses, in a query', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [old, name] of Object.entries(RENAMED.collisionChannel)) {
    const as = (channel: string) =>
      ({ objectType: channel, responses: { [channel]: 'ignore' } }) as CollisionOptions
    assert.equal(channelIndex(old as never), channelIndex(name as never), `${old} as ${name}`)
    assert.deepEqual(resolveCollision(as(old), 'BlockAll'), resolveCollision(as(name), 'BlockAll'))
    assert.deepEqual(objectTypeWords([old as never]), objectTypeWords([name as never]))
  }
})
