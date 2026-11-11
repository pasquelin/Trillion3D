import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { plane } from '../../world/geometry/basic.ts'
import { CommandWriter } from '../commands.ts'
import { BUILT_IN_FILTER, OP } from '../layout.ts'
import { PHYSICS_STEP } from '../options.ts'
import { softBodyOf } from './soft.ts'
import { writeSoft } from './softCommands.ts'
import { SOFT_WORDS } from './softLayout.ts'
import { softSettings } from './softSettings.ts'

const one = { x: 1, y: 1, z: 1 }
/** Each SOFT field's word, as `soft.cpp` reads it: the pose, scale, matter and compliances from
 *  `pose`, the pressure, then the vertex, corner and byte counts, the body it carries and its
 *  filter, then its skin's hold (a vertex's mean mass, the skin's area). */
const SOFT_AT = { pose: 2, pressure: 18, counts: 19, hold: 24 }
const counts = (words: Uint32Array) => [...words.subarray(SOFT_AT.counts, SOFT_AT.hold)]
const hold = (words: Uint32Array) => [...new Float32Array(words.buffer, SOFT_AT.hold * 4, 2)]

test('SOFT carries its fixed words at their layout offsets, then the vertices and corners', () => {
  const settings = softSettings({ type: 'volume', stretch: 0.25, bend: 0.5, pressure: 0.5 })
  const record = softBodyOf(plane(1, 1, 1, 1), one, settings, PHYSICS_STEP)
  const writer = new CommandWriter()
  writeSoft(writer, {
    ...{ id: 9, position: [1, 2, 3], quaternion: [0, 0, 0, 1], scale: [2, 3, 4] },
    ...{ friction: 0.125, restitution: 0.375, gravityScale: 0.5, linearDamping: 0.0625 },
    ...{ settings, record },
  })
  const words = writer.take(),
    floats = new Float32Array(words.buffer)
  assert.deepEqual([...words.subarray(0, 2)], [OP.soft, 9])
  assert.deepEqual(
    [...floats.subarray(SOFT_AT.pose, SOFT_AT.counts)],
    [1, 2, 3, 0, 0, 0, 1, 2, 3, 4, 0.125, 0.375, 0.5, 0.0625, 0.25, 0.5, 0.5],
  )
  assert.deepEqual(counts(words), [4, 6, 0, NO_INDEX, BUILT_IN_FILTER.moving])
  assert.deepEqual(hold(words), [record.vertexMass, record.area].map(Math.fround))
  assert.ok(record.area > 0, 'a volume is held by its skin')
  assert.deepEqual([...floats.subarray(SOFT_WORDS, SOFT_WORDS + 16)], [...record.vertices])
  assert.deepEqual([...words.subarray(SOFT_WORDS + 16)], [...record.indices])
})

test('a cooked SOFT carries no vertex nor corner: its settings bytes, padded to whole words', () => {
  const writer = new CommandWriter()
  writeSoft(writer, {
    ...{ id: 9, position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [2, 2, 2] },
    ...{ friction: 0.5, restitution: 0, gravityScale: 1, linearDamping: 0.05 },
    ...{ settings: { stretch: 0, bend: Infinity } },
    record: { cooked: Uint8Array.of(1, 2, 3, 4, 5), pressure: 7 },
  })
  const words = writer.take()
  assert.equal(new Float32Array(words.buffer)[SOFT_AT.pressure], 7, 'the pressure word')
  assert.deepEqual(counts(words), [0, 0, 5, NO_INDEX, BUILT_IN_FILTER.moving])
  assert.deepEqual(hold(words), [0, 0], 'held as cooked')
  assert.equal(words.length, SOFT_WORDS + 2)
  assert.deepEqual([...new Uint8Array(words.buffer, SOFT_WORDS * 4, 8)], [1, 2, 3, 4, 5, 0, 0, 0])
})
