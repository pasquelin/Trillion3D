// A whole read of the roots that finds them as they stood — another epoch, the same roots —
// allocates nothing, the poll of every placement it brings included: what the roots want is listed
// and found by numbers in arrays the placements keep (`../distanceField/placedIndex.ts`), each
// placement keeping its list of roots, the ranks written over in place, the placements listed again
// in place, the poll's walk a step made once and an empty journal left as it is: no key is spelled
// and no table or list made, for a root or a placement. The roots wear no surface: what a tell
// reads of one is the tell's. Measured as the optimiser compiles it, escape analysis off, on a
// process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import type { ImprintRoot } from './placements.ts'
import { cacheOf, disposeMade, MESH_SEVEN, placementsOf } from './placements.fixture.ts'

afterEach(disposeMade)

/** The world `x` metres along. */
const at = (x: number) => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1)

test('a whole read of the roots as they stood allocates nothing, the poll after it too', () => {
  // Two primitives of mesh 7 at each place: one placement of two roots.
  const roots: ImprintRoot[] = Array.from({ length: 64 }, (_, k) => ({
    world: { elements: at(10 * (k >> 1)) },
    mesh: 7,
  }))
  const cache = cacheOf()
  const placements = placementsOf([MESH_SEVEN])
  const channels = () => 1
  placements.sync(cache, roots, 0, channels, false, 0)
  const { count, version } = placements
  let epoch = 0
  const read = () => placements.sync(cache, roots, ++epoch, channels, false, 0)
  const bytes = grown(read, [placements.sync])
  assert.equal(count, 32, 'two roots a placement')
  assert.equal(placements.count, count, 'the same placements')
  assert.ok(placements.version > version, 'each one a whole read')
  assert.equal(placements.polled, count, 'each followed by the poll of them all')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} reads`)
})
