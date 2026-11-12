// A frame's `follow` over records a write in place holds allocates nothing (`materialHold.ts`): the
// held records are a list walked by index, each asked only whether its classes landed, and a
// journal that heard no write is not walked. Measured as the optimiser compiles it, escape analysis
// off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an iterator or a list
// made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaterialTable } from './materialTable.ts'
import { landWhenTold, layers } from './materialTable.fixture.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'

test('a frame that tries the held records again makes no iterator and no list', () => {
  const table = createMaterialTable()
  const told = landWhenTold(table)
  const l = layers()
  const worn = Array.from({ length: 8 }, () => surfaceOf(G.basicSurface()))
  for (const surface of worn) table.surface(surface, l)
  // Its journal opened: the writes from now on are heard.
  table.follow(l)
  // A cutoff written in place on each: their rows move into the masked class, which compiles.
  for (const surface of worn) {
    surface.alphaTest = 0.5
    surfaceWritten(surface)
  }
  assert.equal(table.follow(l), false, 'held: no row to write')
  assert.equal(told.asked.length, worn.length, 'every record held')
  const asked = told.landedAsked
  const frame = () => void table.follow(l)
  const bytes = grown(frame, [table.follow])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
  assert.ok(told.landedAsked > asked, 'each frame asked whether the classes landed')
  assert.equal(told.asked.length, worn.length, 'and read no row ahead: still held')
})
