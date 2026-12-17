// The regions of height fields a page writes in one frame: kept apart where they lie apart, sent
// once at the frame, their values checked as they are read then.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { BODY_INDEX, HEIGHT_FIELD_WORDS, OP } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics, type PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Bodied } from '../bodies/bodied.ts'
import { createBodySlots } from '../bodies/bodySlots.ts'
import { createPendingFields } from './sessionFields.ts'

/** A static height field body of `side` samples a side, flat, simulated in slot 3. */
function field(side: number) {
  const body = new ObjectPhysics({
    type: 'static',
    shape: {
      type: 'heightField',
      sampleCount: side,
      quad: 1,
      heights: new Float32Array(side * side),
    },
  })
  body._host = {} as PhysicsHost
  body._index = 3
  return body
}

/** Each HEIGHT_FIELD_WRITE of `words`: its slot, kind and region. */
function regions(words: Uint32Array) {
  const out: number[][] = []
  for (let p = 0; p < words.length; p += HEIGHT_FIELD_WORDS + words[p + 5] * words[p + 6]) {
    assert.equal(words[p], OP.heightFieldWrite)
    out.push([...words.subarray(p + 1, p + HEIGHT_FIELD_WORDS)])
  }
  return out
}

test('two writes far apart on a large field send two small regions, not the field between', () => {
  const body = field(1025),
    fields = createPendingFields(),
    writer = new CommandWriter()
  fields.keep(body, 'heights', { x: 10, z: 10, width: 4, depth: 4 })
  fields.keep(body, 'heights', { x: 1000, z: 1000, width: 4, depth: 4 })
  fields.write(writer)
  assert.deepEqual(regions(writer.take()), [
    [3, 0, 10, 10, 4, 4],
    [3, 0, 1000, 1000, 4, 4],
  ])
})

test('writes that touch go as one region, one that joins two of them merges all three', () => {
  const body = field(65),
    fields = createPendingFields(),
    writer = new CommandWriter()
  fields.keep(body, 'heights', { x: 0, z: 0, width: 4, depth: 4 })
  fields.keep(body, 'heights', { x: 8, z: 0, width: 4, depth: 4 })
  fields.keep(body, 'heights', { x: 4, z: 0, width: 4, depth: 4 })
  fields.keep(body, 'heights', { x: 40, z: 40, width: 2, depth: 2 })
  fields.write(writer)
  assert.deepEqual(regions(writer.take()), [
    [3, 0, 0, 0, 12, 4],
    [3, 0, 40, 40, 2, 2],
  ])
  fields.write(writer)
  assert.equal(writer.length, 0, 'sent once')
})

test('a region the arrays no longer hold as a field can, by the frame, is refused naming its node', () => {
  const body = field(9),
    fields = createPendingFields(),
    writer = new CommandWriter(),
    heights = (body.shape as { heights: Float32Array }).heights,
    node = Object.assign(new Mesh(box(1, 1, 1), new Material('meshStandard')), { name: 'ground' }),
    slots = createBodySlots(8),
    refused: EngineError[] = []
  // The node's slot taken as the session takes it: its engine id carries a generation beside it.
  body._index = slots.take({ mesh: node as Bodied, physics: body }) & BODY_INDEX
  fields.keep(body, 'heights', { x: 0, z: 0, width: 2, depth: 2 })
  fields.keep(body, 'heights', { x: 6, z: 6, width: 2, depth: 2 })
  // The page reuses its array before the frame: a value no field holds where it named a region.
  heights[1 * 9 + 1] = NaN
  fields.write(writer, (error) => refused.push(error), slots.meshes)
  assert.deepEqual(
    regions(writer.take()),
    [[body._index, 0, 6, 6, 2, 2]],
    'the sound region alone sent',
  )
  assert.equal(refused.length, 1)
  assert.equal(refused[0].code, 'PHYSICS_FAILED')
  assert.deepEqual(refused[0].details, { name: 'ground' })
  assert.match(refused[0].message, /finite: NaN at \(1, 1\)/)
})
