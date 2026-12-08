// A frame's walk of the index (`CellIndex.near`, `cellIndex.ts`) creates no object: its arguments
// named, never a rest; its pages walked on a stack and counted in a record the index keeps; the
// pages past its reach that it keeps, held, tested by loops. Measured as the optimiser compiles
// it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { grid } from './cellGrid.fixture.ts'
import { walked } from './paged.fixture.ts'

test("a frame's walk of the index creates no object", () => {
  // The camera 25 m from the corner cell of a world of 8 × 8 cells, in region pages of four, its
  // pages within reach opened. Every page past its reach is tested whether it holds a held cell —
  // each does, none is closed.
  const eye = [45, 0.5, 45]
  const { index, found } = walked(grid(8).cells, eye, 25)
  assert.ok(found.length > 0, 'cells within reach')
  const held = { has: () => true }
  let met = 0
  const visit = () => void met++
  const unread = () => {}
  const walk = () => void index.near(eye, 25, 0, held, visit, unread)
  const bytes = grown(walk, [walk])
  assert.ok(bytes < SAMPLES, `${bytes} bytes, ${SAMPLES} walks`)
  assert.ok(met > 0, 'the walk met its cells')
})
