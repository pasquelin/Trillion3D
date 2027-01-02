// The imprints of a primitive its deformation carries out of its box at rest.
import '../../materials/graph/compilerHeld.fixture.ts'
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createGrownImprints, type GrownRoot } from './grownImprints.ts'
import { cacheOf, disposeMade, placementsOf, root } from './placements.fixture.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'

afterEach(disposeMade)

// #1867: a wave carries a tile out of the box it has at rest, where no imprint lit a hit. Mutants, each red: the box at rest kept whatever the
// reach; the imprints made again when the reach falls back; a root that grew never read again.
test('the imprints of a primitive its deformation moves hold the box it reaches, kept as the reach falls back', () => {
  const cache = cacheOf(),
    placements = placementsOf([])
  const waved = { ...root(0, true), deformReach: 0 },
    still = root(5, true),
    roots = [waved, still]
  const boxes = () => {
    placements.sync(cache, roots, 0, () => 1, true, 0)
    return [...cache.placements.values()].map(({ mesh }) => mesh)
  }
  const [rest] = boxes()
  waved.deformReach = 0.5
  rootWritten(0)
  // The poll finds it outgrown, the next read of the roots takes it.
  boxes()
  const [first, second] = boxes().sort((a, b) => a.min[0] - b.min[0])
  assert.deepEqual(
    [first.min, first.max],
    [rest.min.map((v) => v - 0.5), rest.max.map((v) => v + 0.5)],
  )
  assert.equal(second, rest, 'the other placement of the box at rest')
  waved.deformReach = 0.1
  rootWritten(0)
  boxes()
  assert.ok(boxes().includes(first), 'nothing captured again')
  waved.deformReach = Infinity
  rootWritten(0)
  boxes()
  assert.ok(boxes().includes(first), 'an unbounded reach asks for no box')
})

// Imprints made anew are dark until captured and lit. Mutants, each red: steps of a quarter of a doubling from the least reach, 18 changes;
// a body that may deform left in its box at rest until it moves; one that may not given the first step.
test('a deformation that starts little by little makes its imprints anew no more than it must', () => {
  const box = Float64Array.of(-0.5, 0, -0.5, 0.5, 2, 0.5)
  /** The imprints made anew as the reach goes to `most` in 48 images, and the last box's least corner. */
  const changes = (most: number, deformation?: object) => {
    const imprintsOf = createGrownImprints(),
      grown = { localBox: box, deformReach: 0, rayTracing: { deformation } } as GrownRoot & {
        deformReach: number
      }
    let held = imprintsOf(grown),
      anew = 0
    for (let k = 1; k <= 48; k++) {
      grown.deformReach = (most * k) / 48
      const now = imprintsOf(grown)
      if (now !== held) anew++
      held = now
    }
    return [anew, held!.min[1]]
  }
  assert.deepEqual(changes(0.4, {}), [0, -0.5], 'a body that may deform, within the first step')
  assert.deepEqual(changes(0.4), [1, -0.5], 'one the waves alone carry')
  assert.deepEqual(changes(4, {}), [3, -4], 'as far as the box grows')
  assert.deepEqual(changes(0), [0, 0], 'one that deforms by nothing keeps its box at rest')
})
