// The mesh trace's four programs, asked at each image, are asked with nothing allocated
// (`meshGridProgramsReady`), each whatever the one before answers — where each image made a list of
// them, its map and two closures. Measured as the optimiser compiles it, escape analysis off, on a
// process of its own (`heapGrowth.fixture.ts`, imported first): an object made an image weighs
// sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { meshGridProgramsReady } from './gridPasses.ts'

/** A program that counts its asks and answers `ready`. */
function program(ready: boolean) {
  const stage = { asks: 0, ready, ask: () => (stage.asks++, stage) }
  return stage
}

test('the mesh trace’s programs are each asked at each image, with nothing allocated', () => {
  const programs = {
    cull: program(true),
    startOffsets: program(false),
    compact: program(true),
    scatter: program(true),
  }
  const asked = programs as unknown as Parameters<typeof meshGridProgramsReady>[0]
  assert.equal(meshGridProgramsReady(asked), false, 'one compiling: not ready')
  assert.deepEqual(
    [programs.cull.asks, programs.startOffsets.asks, programs.compact.asks, programs.scatter.asks],
    [1, 1, 1, 1],
    'each asked, the one past a compiling one too',
  )
  programs.startOffsets.ready = true
  assert.equal(meshGridProgramsReady(asked), true)
  let other = 0
  const bytes = grown(() => {
    if (!meshGridProgramsReady(asked)) other++
  }, [meshGridProgramsReady])
  assert.equal(other, 0, 'ready at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
