// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { TILES, tiledGround } from './coplanar.fixture.ts'

test('once warm, a placement, a move, a lift into a plane of its own and a move under a sheet among ten thousand tiles on one ground allocate nothing', () => {
  const world = tiledGround(TILES)
  let i = 0
  const bytes = grown(() => {
    const k = i++ % 4
    if (k === 0) world.place()
    else if (k === 1) world.move()
    else if (k === 2) world.lift()
    else world.cover()
  })
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} runs`)
})
