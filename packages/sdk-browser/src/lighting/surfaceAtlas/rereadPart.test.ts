// One root that changes among many has the surface atlas read that root again, not the others: a class
// move that hands a placement to another generation and back, a root that arrives, alone or where a
// placement stands. `rereadOracle.test.ts` holds what is left to what a whole read leaves.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { translation } from '../../../../math/src/matrix/matrix4.fixture.ts'
import type { ImprintRoot } from './placements.ts'
import { cacheOf, disposeMade, MESH_SEVEN, placementsOf } from './placements.fixture.ts'

type Root = { -readonly [K in keyof ImprintRoot]: ImprintRoot[K] }

afterEach(disposeMade)

/** `count` roots of mesh 7, a metre apart, placed; `read` syncs them and says how many were read for what they place. */
function standing(count: number) {
  const seen = new Set<Root>()
  const rootAt = (x: number): Root => {
    const root: Root = { world: { elements: translation(x) }, worldAt: 0 }
    return Object.defineProperty(root, 'mesh', { get: () => (seen.add(root), 7), enumerable: true })
  }
  const roots = Array.from({ length: count }, (_, x) => rootAt(x))
  const cache = cacheOf()
  const placements = placementsOf([MESH_SEVEN])
  const read = () => {
    seen.clear()
    placements.sync(cache, roots, 0, () => 1, false, 0)
    return seen.size
  }
  assert.equal(read(), count, 'the first read is of them all')
  return { roots, rootAt, placements, cache, read }
}

test('a root that arrives is read alone, and joins the placement that stands where it does', () => {
  const { roots, rootAt, placements, read } = standing(2000)
  roots.push(rootAt(5000))
  assert.equal(read(), 1)
  assert.equal(placements.count, 2001)
  roots.push(rootAt(12))
  assert.equal(read(), 2, 'itself and the one it meets')
  assert.equal(placements.count, 2001)
  assert.deepEqual(placements.rootsOf(12), [roots[12], roots[2001]])
  assert.equal(read(), 0, 'nothing changed')
})

test('a class move and the move back read the generations of the one object', () => {
  const { roots, rootAt, placements, cache, read } = standing(2000)
  const retire = (rank: number, retired: boolean) => {
    Object.assign(roots[rank], { retired, parked: retired })
    rootWritten(rank)
  }
  roots.push(rootAt(7))
  retire(7, true)
  assert.ok(read() <= 2)
  assert.ok(read() <= 2, 'the poll met the retired one: read at the next image')
  assert.deepEqual(placements.rootsOf(7), [roots[2000]])
  // The generation drawn now moves, then the first is drawn again where it went.
  for (const rank of [2000, 7]) {
    ;(roots[rank].world.elements as Float64Array)[13] = 3
    worldMoved(roots[rank], rank)
  }
  read()
  retire(2000, true)
  retire(7, false)
  const count = read() + read()
  assert.ok(count > 0 && count <= 4, `${count} roots read`)
  assert.deepEqual(placements.rootsOf(7), [roots[7]])
  assert.equal(cache.placements.size, 2000)
  assert.equal(cache.placements.get(7)!.world[13], 3)
})

test('imprints set anew have every root read again', () => {
  const { roots, rootAt, placements, read } = standing(100)
  placements.setImprints([MESH_SEVEN])
  roots.push(rootAt(200))
  assert.equal(read(), 101)
})

test('the slots of the placements let go do not add up: a whole read now and then lists them again', () => {
  const { roots, rootAt, placements, read } = standing(100)
  roots.push(Object.assign(rootAt(300), { retired: true }))
  let whole = 0
  for (let turn = 0; turn < 5000; turn++) {
    // Two generations at two places take turns: each time one is let go and another held.
    for (const [at, rank] of [7, 100].entries()) {
      Object.assign(roots[rank], { retired: turn % 2 === at })
      rootWritten(rank)
    }
    if (read() + read() > 50) whole++
  }
  assert.equal(placements.count, 100)
  assert.ok(whole > 0 && whole < 10, `${whole} whole reads`)
})
