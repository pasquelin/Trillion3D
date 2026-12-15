// What pushes a world's blades beside its page pushers, read at each image: the physics' session
// running now — a session stopped and started again is the new one —, else the character in hand,
// standing where it was put; nothing for a controller that is no character.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { GrassPusherReads } from '../../modules/terrain/grass/engine.ts'
import { grassPushersOf } from './grassPushers.ts'

const near = (label: number) => () => label

test('the physics running now lists the bodies: one stopped then started again is the new one', () => {
  let session: { bodiesNear: ReturnType<typeof near> } | null = { bodiesNear: near(1) }
  const hand = { feet: [1, 2, 3], velocity: [0, 0, 1], capsuleRadius: 0.3 }
  const read = grassPushersOf({ session: () => session }, () => hand)
  const into: GrassPusherReads = { bodiesNear: null, character: null }
  read(into)
  assert.equal(into.bodiesNear, session.bodiesNear)
  assert.equal(into.character, null, 'the physics lists its own character')
  session = null
  read(into)
  assert.equal(into.bodiesNear, null, 'stopped: none of its bodies push')
  assert.deepEqual(
    [Array.from(into.character!.feet), into.character!.settings.capsuleRadius],
    [[1, 2, 3], 0.3],
    'the character in hand stands where it was put',
  )
  const again = { bodiesNear: near(2) }
  session = again
  read(into)
  assert.equal(into.bodiesNear, again.bodiesNear, 'started again: the new session')
})

test('no character in hand — an orbit, nothing —: nothing pushes, and a read allocates nothing', () => {
  let hand: Record<string, unknown> | null = { target: [0, 0, 0] }
  const read = grassPushersOf({ session: () => null }, () => hand)
  const into: GrassPusherReads = { bodiesNear: null, character: null }
  read(into)
  assert.equal(into.character, null)
  hand = null
  read(into)
  assert.equal(into.character, null)
  hand = { feet: [0, 0, 0], velocity: [0, 0, 0], capsuleRadius: 0.34 }
  read(into)
  const first = into.character
  read(into)
  assert.equal(into.character, first, 'one record, written in place')
})
