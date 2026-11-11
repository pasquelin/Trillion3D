// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { TILES, tiledGround } from './coplanar.fixture.ts'

test('once warm, a placement, a move and a lift into a plane of its own among ten thousand tiles on one ground allocate nothing', () => {
  const world = tiledGround(TILES)
  let i = 0
  const bytes = grown(() => {
    const k = i++ % 3
    if (k === 0) world.place()
    else if (k === 1) world.move()
    else world.lift()
  })
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} runs`)
})
