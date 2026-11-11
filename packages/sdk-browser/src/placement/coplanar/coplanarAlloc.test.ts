// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { TILES, tiledGround } from './coplanar.fixture.ts'

test('once warm, a placement and a move among ten thousand tiles on one ground allocate nothing', () => {
  const world = tiledGround(TILES)
  let i = 0
  const bytes = grown(() => (i++ % 2 ? world.move() : world.place()))
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} runs`)
})
