// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { vsmViewPasses } from './renderViewPasses.ts'
import type { VsmViewLight } from '../mapViews.ts'

// The raster's view passes of a frame (`vsmViewPasses`) take the frame's lights in the order of
// their ids through a list held from frame to frame, written by index and sorted in place through a
// kept scratch (`sortStable`) — where each frame that drew emptied it by `length = 0`, which gives its
// store back, refilled it by `push`, a store made again, sorted it by the built-in sort, which makes
// its work arrays at each call, and walked both lists by an iterator. Measured as the optimiser
// compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported
// first): an object made a frame weighs sixteen bytes at least.

// A sun of five levels, a full cube-mapped local light, then a distant one, out of the order of their
// ids; and the held list of a frame that drew two of them, its third entry let go.
const sun: VsmViewLight = { kind: 'directional', count: 5, firstId: 1 }
const full: VsmViewLight = { kind: 'point', count: 6, firstId: 6 }
const distant: VsmViewLight = { kind: 'point', count: 1, firstId: 0 }
const lights = [sun, full, distant]

test('the view passes of the same lights again, then of fewer, allocate nothing', () => {
  vsmViewPasses(lights, 7)
  let other = 0
  const bytes = grown(
    (i) => {
      const count = i % 2 === 0 ? 3 : 2
      const passes = vsmViewPasses(lights, 7, count)
      if (passes.maps !== (count === 3 ? 12 : 11)) other++
    },
    [vsmViewPasses],
  )
  assert.equal(other, 0, 'the maps of the lights counted')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
