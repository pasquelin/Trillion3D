// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameFamilies, type Held } from './frameFamilies.ts'

// The families a frame draws with are read allocating nothing: they are written over the last
// frame's list in place, where it was emptied by `length = 0`, which gave its store back, and the
// frame's first family made one at each frame.

test('the families a frame draws with are read allocating nothing', () => {
  const held = { particles: [{}] } as unknown as Held
  assert.deepEqual(frameFamilies(held), ['particles'])
  let other = 0
  const bytes = grown(() => {
    if (frameFamilies(held).length !== 1) other++
  }, [frameFamilies])
  assert.equal(other, 0, 'the particles alone at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
