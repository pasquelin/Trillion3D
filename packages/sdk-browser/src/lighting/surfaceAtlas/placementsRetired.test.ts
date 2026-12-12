// A class move leaves two roots of one mesh at one world: the generation drawn now and the one it
// replaced, parked for good (`ClusterRoot.retired`), whose world version no follow moves any more.
// The surface atlas's placement stands for the drawn one alone: it follows its moves, and the move
// back hands it to the generation drawn again, its number and imprints kept.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import type { ImprintRoot } from './placements.ts'
import { cacheOf, disposeMade, MESH_SEVEN, placementsOf } from './placements.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

type Root = { -readonly [K in keyof ImprintRoot]: ImprintRoot[K] }

/** A primitive of mesh 7 at the origin, on the very row view `elements`, drawn or retired. */
const primitive = (elements: Float64Array, retired = false): Root => ({
  world: { elements },
  mesh: 7,
  worldAt: 0,
  parked: retired,
  retired,
  worn: { surface: { version: 0, transparent: false, emissive: [0, 0, 0] } },
})

afterEach(disposeMade)

/** The placements over `roots`, synced by `sync`. */
function placed(roots: readonly Root[]) {
  const cache = cacheOf()
  const placements = placementsOf([MESH_SEVEN])
  const sync = () => placements.sync(cache, roots, 0, () => 1, false, 0)
  sync()
  const [id] = cache.placements.keys()
  return { cache, placements, sync, id }
}

test('the placement follows the drawn generation where it moves, not the retired one before it', () => {
  const row = Float64Array.from(IDENTITY_MATRIX4)
  const live = primitive(row)
  const { cache, placements, sync, id } = placed([primitive(row, true), live])
  assert.equal(cache.placements.size, 1)
  assert.deepEqual(placements.rootsOf(id), [live], 'it stands for the drawn one alone')
  row[12] = 3
  worldMoved(live, 1)
  sync()
  assert.equal(cache.placements.get(id)?.world[12], 3, 'told where it moved')
})

test('the move back hands the placement to the generation drawn again, its number kept', () => {
  const row = Float64Array.from(IDENTITY_MATRIX4)
  const first = primitive(row),
    second = primitive(row, true)
  const { cache, placements, sync, id } = placed([first, second])
  assert.deepEqual(placements.rootsOf(id), [first])
  Object.assign(first, { parked: true, retired: true })
  Object.assign(second, { parked: false, retired: false })
  rootWritten(0)
  rootWritten(1)
  sync()
  sync()
  assert.deepEqual([...cache.placements.keys()], [id], 'the same placement')
  assert.deepEqual(placements.rootsOf(id), [second], 'standing for the generation drawn again')
})
