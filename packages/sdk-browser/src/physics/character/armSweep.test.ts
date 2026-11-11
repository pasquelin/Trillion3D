// The arm's sweep as the worker is asked it: in the channel each sweep names, its words written
// only when the channel changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  channelWords,
  resolveCollision,
  type CollisionChannel,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { CAST_AT, HIT_AT } from '../../../../sdk-core/src/physics/layout.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { createArmProbe } from './armSweep.ts'

/** The words a sweep in `channel` stops by: that channel, every channel blocked. */
const wordsOf = (channel: CollisionChannel) =>
  Array.from(channelWords(resolveCollision({ objectType: channel }, 'BlockAll')))

test('each sweep is asked in the channel it names, whichever came before', () => {
  const asked: number[][] = []
  const probe = createArmProbe(
    (query) => void asked.push(Array.from(query.subarray(CAST_AT.channel, CAST_AT.channel + 5))),
    () => 0,
  )
  for (const channel of ['camera', 'camera', 'visibility', 'camera'] as const)
    probe([0, 0, 0], [0, 0, 1], 0.1, channel, () => {})
  assert.deepEqual(asked, [
    wordsOf('camera'),
    wordsOf('camera'),
    wordsOf('visibility'),
    wordsOf('camera'),
  ])
  assert.notDeepEqual(wordsOf('camera'), wordsOf('visibility'))
})

test('a sweep passes through the body it names, or the ignore set it names, read at each sweep', () => {
  const asked: number[][] = []
  let set = 4
  const probe = createArmProbe(
    (query) => void asked.push([query[CAST_AT.ignored], query[CAST_AT.ignoredSet]]),
    () => 9,
    () => set,
  )
  probe([0, 0, 0], [0, 0, 1], 0.1, 'camera', () => {})
  set = 0
  probe([0, 0, 0], [0, 0, 1], 0.1, 'camera', () => {})
  assert.deepEqual(asked, [
    [9, 4],
    [9, 0],
  ])
})

test('each answer reaches the sweep it answers, in the order asked: one at a time, or several waiting', () => {
  const answers: ((hit: Uint32Array) => void)[] = []
  const probe = createArmProbe(
    (_query, answer) => void answers.push(answer),
    () => 0,
  )
  const miss = new Uint32Array(HIT_AT.body + 1)
  miss[HIT_AT.body] = NO_INDEX
  const heard: string[] = []
  const sweep = (name: string) =>
    probe([0, 0, 0], [0, 0, 1], 0.1, 'camera', (clear) => void heard.push(`${name} ${clear}`))
  sweep('a')
  answers.shift()!(miss)
  for (const name of ['b', 'c', 'd']) sweep(name)
  while (answers.length) answers.shift()!(miss)
  sweep('e')
  answers.shift()!(miss)
  assert.deepEqual(heard, ['a 1', 'b 1', 'c 1', 'd 1', 'e 1'])
})
