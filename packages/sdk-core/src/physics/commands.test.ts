import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from './commands.ts'
import {
  ADD_AT as PAST_COUNTS,
  ADD_WORDS,
  ANGULAR_DAMPING,
  LINEAR_DAMPING,
  MAX_ANGULAR_VELOCITY,
  JOINT_WORDS,
  OP,
  PART_WORDS,
  RESTORE_WORDS,
  SHAPE,
  VIEW_WORDS,
} from './layout.ts'
import { body, read } from './commands.fixture.ts'
import { alignUp } from '../../../math/src/scalar/integers.ts'
import { NO_INDEX } from '../../../math/src/constants.ts'

/** Each ADD field's word, as `commands.cpp` reads it (`w + n`): the counts, then the fields past
 *  them (`layout.ts` ADD_AT). */
const ADD_AT = {
  ...{ position: 6, quaternion: 9, size: 13, matter: 16, damping: 21, counts: 23 },
  ...PAST_COUNTS,
}

test('ADD carries its fixed words at their layout offsets, then the mesh', () => {
  const writer = new CommandWriter()
  writer.add({
    ...{ id: 7, motion: 2, filter: 1, shape: SHAPE.triangles, flags: 4 },
    ...{ position: [1, 2, 3], quaternion: [0, 0, 0, 1], size: [0.5, 0.25, 0.125] },
    ...{ mass: 80, density: 600, friction: 0.25, restitution: 0.75, gravityScale: 0.5 },
    ...{ damping: [0, 0.125], vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] },
  })
  const { words, floats } = read(writer.take())
  assert.equal(words.length, ADD_WORDS + 9 + 3)
  assert.deepEqual([...words.subarray(0, ADD_AT.position)], [OP.add, 7, 2, 1, SHAPE.triangles, 4])
  assert.deepEqual([...floats.subarray(ADD_AT.position, ADD_AT.quaternion)], [1, 2, 3])
  assert.deepEqual(
    [...floats.subarray(ADD_AT.size, ADD_AT.counts)],
    [0.5, 0.25, 0.125, 80, 600, 0.25, 0.75, 0.5, 0, 0.125],
  )
  assert.deepEqual([...words.subarray(ADD_AT.counts, ADD_AT.counts + 2)], [3, 3])
  assert.deepEqual([...floats.subarray(ADD_WORDS, ADD_WORDS + 9)], [0, 0, 0, 1, 0, 0, 0, 1, 0])
  assert.deepEqual([...words.subarray(ADD_WORDS + 9)], [0, 1, 2])
  assert.equal(writer.length, 0)
})

test('ADD of a body that sets no damping carries the simulation’s own', () => {
  const writer = new CommandWriter()
  writer.add(body)
  const { floats } = read(writer.take())
  assert.deepEqual(
    [...floats.subarray(ADD_AT.damping, ADD_AT.counts)],
    [LINEAR_DAMPING, ANGULAR_DAMPING].map(Math.fround),
  )
})

test('ADD carries the fastest spin, the centre of mass offset and the inertia scale, or the module’s own', () => {
  const writer = new CommandWriter()
  writer.add(body)
  const instance = { centerOfMassOffset: [0.5, -0.25, 2], inertiaScale: [2, 0.5, 4] } as const
  writer.add({ ...body, maxAngularVelocity: 3, ...instance })
  const { floats } = read(writer.take())
  const fields = (at: number) => [
    ...floats.subarray(at + ADD_AT.maxAngularVelocity, at + ADD_AT.owner),
  ]
  assert.deepEqual(fields(0), [Math.fround(MAX_ANGULAR_VELOCITY), 0, 0, 0, 1, 1, 1])
  assert.deepEqual(fields(ADD_WORDS), [3, 0.5, -0.25, 2, 2, 0.5, 4])
  assert.equal(ADD_AT.inertiaScale + 3, ADD_AT.owner, 'the owner after them')
})

test('ADD carries the collision group of its owner as a word, none when it has none', () => {
  const writer = new CommandWriter()
  writer.add(body)
  writer.add({ ...body, owner: 7 })
  const { words } = read(writer.take())
  assert.deepEqual([words[ADD_AT.owner], words[ADD_WORDS + ADD_AT.owner]], [NO_INDEX, 7])
  assert.equal(ADD_AT.owner + 1, ADD_WORDS, 'the last fixed word')
})

test('ADD of a compound carries its parts, then its mass frame, then the next command', () => {
  const writer = new CommandWriter()
  const parts = [
    { shape: SHAPE.box, size: [2, 3, 4], position: [5, 6, 7], quaternion: [0, 0, 0, 1] },
    { shape: SHAPE.sphere, size: [8, 0, 0], position: [9, 10, 11], quaternion: [0, 1, 0, 0] },
  ] as const
  writer.add({ ...body, shape: SHAPE.compound, massFrame: [31, 32, 33], parts })
  writer.wake(19)
  const { words, floats } = read(writer.take())
  const data = parts.length * PART_WORDS
  assert.deepEqual([...words.subarray(ADD_AT.counts, ADD_AT.counts + 2)], [0, data + 3])
  parts.forEach((part, i) => {
    const at = ADD_WORDS + i * PART_WORDS
    assert.equal(words[at], part.shape)
    assert.deepEqual(
      [...floats.subarray(at + 1, at + PART_WORDS)],
      [...part.size, ...part.position, ...part.quaternion],
    )
  })
  assert.deepEqual([...floats.subarray(ADD_WORDS + data, ADD_WORDS + data + 3)], [31, 32, 33])
  assert.deepEqual([...words.subarray(ADD_WORDS + data + 3)], [OP.wake, 19])
})

test('ADD of a large mesh carries every vertex and index, then its mass frame', () => {
  const writer = new CommandWriter()
  const vertices = Float32Array.from({ length: 1200 }, (_, i) => i + 0.5)
  const indices = Uint32Array.from({ length: 1800 }, (_, i) => i % 400)
  writer.add({ ...body, shape: SHAPE.triangles, vertices, indices, massFrame: [21, 22, 23] })
  writer.wake(19)
  const { words, floats } = read(writer.take())
  const end = ADD_WORDS + vertices.length + indices.length
  assert.deepEqual([...words.subarray(ADD_AT.counts, ADD_AT.counts + 2)], [400, indices.length + 3])
  assert.deepEqual(floats.slice(ADD_WORDS, ADD_WORDS + vertices.length), vertices)
  assert.deepEqual(words.slice(ADD_WORDS + vertices.length, end), indices)
  assert.deepEqual([...floats.subarray(end, end + 3)], [21, 22, 23])
  assert.deepEqual([...words.subarray(end + 3)], [OP.wake, 19])
})

test('each body command carries its opcode, its body and its numbers, and nothing more', () => {
  const writer = new CommandWriter()
  const cases: [() => void, number[], number[]][] = [
    [() => writer.remove(7), [OP.remove, 7], []],
    [() => writer.wake(8), [OP.wake, 8], []],
    [() => writer.release(9), [OP.release, 9], []],
    [() => writer.unjoint(10), [OP.unjoint, 10], []],
    [() => writer.velocity(11, [1, 2, 3]), [OP.velocity, 11], [1, 2, 3]],
    [() => writer.impulse(12, [-1, 4, 5]), [OP.impulse, 12], [-1, 4, 5]],
    [() => writer.angularVelocity(18, [0, 2, -1]), [OP.angularVelocity, 18], [0, 2, -1]],
    [() => writer.angularImpulse(19, [3, 0, 0.5]), [OP.angularImpulse, 19], [3, 0, 0.5]],
    [() => writer.impulseAt(20, [1, 0, 2], [5, 6, 7]), [OP.impulseAt, 20], [1, 0, 2, 5, 6, 7]],
    [() => writer.gravity([3, -10, 2]), [OP.gravity], [3, -10, 2]],
    [() => writer.gravityScale(13, 0.5), [OP.gravityScale, 13], [0.5]],
    [() => writer.flags(14, 17), [OP.flags, 14, 17], []],
    [() => writer.material(15, 0.25, 0.5), [OP.material, 15], [0.25, 0.5]],
    [
      () => writer.teleport(16, [1, 2, 3], [0, 0.5, 0, 0.5]),
      [OP.teleport, 16],
      [1, 2, 3, 0, 0.5, 0, 0.5],
    ],
    [
      () => writer.moveKinematic(17, [4, 5, 6], [0.5, 0, 0.5, 0]),
      [OP.moveKinematic, 17],
      [4, 5, 6, 0.5, 0, 0.5, 0],
    ],
  ]
  for (const [write, integers, numbers] of cases) {
    write()
    const { words, floats } = read(writer.take())
    assert.equal(words.length, integers.length + numbers.length, `${integers[0]}`)
    assert.deepEqual([...words.subarray(0, integers.length)], integers)
    assert.deepEqual([...floats.subarray(integers.length, words.length)], numbers)
    assert.equal(writer.length, 0)
  }
})

test('RESTORE carries its handle and byte count, then the bytes padded with zeros to whole words', () => {
  const writer = new CommandWriter()
  for (const bytes of [[], [1], [2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12, 13]]) {
    // The writer's buffer still holds the last frame's words: the padding is written, not assumed.
    writer.put(new Uint32Array(8).fill(0xffffffff), [])
    writer.take()
    writer.restore(17, Uint8Array.from(bytes))
    const { words } = read(writer.take())
    assert.deepEqual([...words.subarray(0, RESTORE_WORDS)], [OP.restore, 17, bytes.length])
    const padded = alignUp(bytes.length, 4)
    assert.equal(words.length, RESTORE_WORDS + padded / 4)
    const payload = [...new Uint8Array(words.buffer, RESTORE_WORDS * 4, padded)]
    assert.deepEqual(payload, [...bytes, ...new Array(padded - bytes.length).fill(0)])
  }
})

test('VIEW carries the eye, the facing, the cone and the range', () => {
  const writer = new CommandWriter()
  writer.view([1, 2, 3], [0, 0, -1], 0.5, 400)
  const { words, floats } = read(writer.take())
  assert.equal(words.length, VIEW_WORDS)
  assert.equal(words[0], OP.view)
  assert.deepEqual([...floats.subarray(1, VIEW_WORDS)], [1, 2, 3, 0, 0, -1, 0.5, 400])
})

test('JOINT carries its ids and frames, its motor, then its own words; MOTOR its new motor', () => {
  const writer = new CommandWriter()
  const frameA = [1, 2, 3, 4, 5, 6, 7, 8, 9],
    frameB = [11, 12, 13, 14, 15, 16, 17, 18, 19]
  const limits = [-2, 3, 4, 0.5],
    extra = [21, 22, 23]
  writer.wake(19)
  writer.joint({
    ...{ id: 23, kind: 8, a: 31, b: -1, frameA, frameB, limits },
    ...{
      motor: { mode: 2, axis: 5, target: 6, maxForce: 7 },
      breakForce: 8,
      breakTorque: 10,
      extra,
    },
  })
  writer.motor(23, { mode: 1, axis: 4, target: -3, maxForce: 9 })
  const { words, floats } = read(writer.take())
  const joint = words.subarray(2),
    jointFloats = floats.subarray(2)
  // `op, id, kind, a, b (-1: the world's NO_INDEX), motor mode, motor axis, extra count`.
  assert.deepEqual([...joint.subarray(0, 8)], [OP.joint, 23, 8, 31, 0xffffffff, 2, 5, extra.length])
  assert.deepEqual(
    [...jointFloats.subarray(8, JOINT_WORDS + extra.length)],
    [...frameA, ...frameB, ...limits, 6, 7, 8, 10, ...extra],
  )
  const motor = read(joint.slice(JOINT_WORDS + extra.length))
  assert.deepEqual([...motor.words.subarray(0, 4)], [OP.motor, 23, 1, 4])
  assert.deepEqual([...motor.floats.subarray(4)], [-3, 9])
})
