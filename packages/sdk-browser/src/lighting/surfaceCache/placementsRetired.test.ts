// A class move leaves two roots of one mesh at one world: the generation drawn now and the one it
// replaced, parked for good (`ClusterRoot.retired`), whose world version no follow moves any more.
// The surface cache's placement stands for the drawn one alone: it follows its moves, and the move
// back hands it to the generation drawn again, its number and cards kept.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_CACHE_RULES } from '../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import { createSurfaceCache } from '../../../../sdk-core/src/lighting/surfaceCache/state.ts'
import type { MeshCards } from '../../../../sdk-core/src/lighting/meshCardsFile.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { createCardPlacements, type CardRoot } from './placements.ts'

const cards = {
  mesh: 7,
  hlodCell: false,
  mostlyTwoSided: false,
  min: [-1, -1, -1],
  max: [1, 1, 1],
  cards: [
    {
      origin: [0, 0, 0],
      extent: [1, 1, 0.1],
      axisX: [1, 0, 0],
      axisY: [0, 1, 0],
      axisZ: [0, 0, 1],
      direction: 5,
    },
  ],
} satisfies MeshCards

type Root = { -readonly [K in keyof CardRoot]: CardRoot[K] }

/** A primitive of mesh 7 at the origin, on the very row view `elements`, drawn or retired. */
const primitive = (elements: Float64Array, retired = false): Root => ({
  world: { elements },
  mesh: 7,
  worldAt: 0,
  parked: retired,
  retired,
  worn: { surface: { version: 0, transparent: false, emissive: [0, 0, 0] } },
})

const made: ReturnType<typeof createCardPlacements>[] = []
afterEach(() => {
  for (const placements of made.splice(0)) placements.dispose()
})

/** The placements over `roots`, synced by `sync`. */
function placed(roots: readonly Root[]) {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = createCardPlacements([cards])
  made.push(placements)
  const sync = () => placements.sync(cache, roots, 0, () => 1, false, 0)
  sync()
  const [id] = cache.placements.keys()
  return { cache, placements, sync, id }
}

test('the placement follows the drawn generation where it moves, not the retired one before it', () => {
  const row = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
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
  const row = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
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
