// A frame that writes a few roots of a forest polls the surface cache's placements those roots
// stand for alone — a placement of a mesh of two primitives when either is written —, as the
// reference's scene updates the primitives an update marked; what the cache holds is what a poll of
// them all leaves. Too many writes, or one that names no root, poll them all.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import type { MeshCards } from '../../../../sdk-core/src/lighting/meshCardsFile.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import type { CardRoot } from './placements.ts'
import { cacheOf, disposeMade, placementsOf, root } from './placements.fixture.ts'

/** Placements of the mesh, two primitives each: twice as many roots. */
const PLACED = 2048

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

/** A primitive of mesh 7 standing at `x` metres. */
const primitive = (x: number): CardRoot => ({
  world: { elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1) },
  mesh: 7,
  worldAt: 0,
  worn: { surface: { version: 0, transparent: false, emissive: [0, 0, 0] } },
})

afterEach(disposeMade)

/** `PLACED` placements, each the two primitives of rank `2i` and `2i + 1` at `10 i` metres — or
 *  those of `roots` —; `sync()` polls them and says how many it brought level. `whole`: every sync
 *  polls them all, its channels' count moved, their masks as they were. */
function forest(
  roots = Array.from({ length: PLACED * 2 }, (_, rank) => primitive(10 * (rank >> 1))),
  whole = false,
) {
  const cache = cacheOf()
  const placements = placementsOf([cards])
  let polled = 0,
    channels = 0
  const sync = () => {
    polled = 0
    placements.sync(cache, roots, 0, () => (polled++, 1), false, whole ? ++channels : 0)
    return polled
  }
  return { roots, cache, sync }
}

/** What `cache` holds of each placement, by number: its world, share and how it emits. */
const held = (cache: ReturnType<typeof forest>['cache']) =>
  [...cache.placements]
    .sort(([a], [b]) => a - b)
    .map(([id, at]) => [id, Array.from(at.world), at.shareId, at.emissive])

/** Moves placement `placement` of `roots` — both its primitives — along x by `by` metres, as
 *  their owner writes them. */
function move(roots: CardRoot[], placement: number, by: number) {
  for (const rank of [2 * placement, 2 * placement + 1]) {
    ;(roots[rank].world.elements as Float64Array)[12] += by
    worldMoved(roots[rank] as { worldAt?: number }, rank)
  }
}

test('a few roots written poll the placements they stand for alone, as a poll of all leaves them', () => {
  const { roots, cache, sync } = forest()
  // The same roots, every sync polling every placement.
  const all = forest(roots, true)
  const both = () => [sync(), all.sync()]
  assert.deepEqual(both(), [PLACED, PLACED], 'the first read polls every placement')
  assert.deepEqual(both(), [0, PLACED], 'a still frame polls none')
  move(roots, 3, 0.5)
  move(roots, 100, -0.25)
  // The second primitive of placement 7 parked: its placement is told what it shows now.
  Object.assign(roots[15], { parked: true })
  rootWritten(15)
  assert.deepEqual(both(), [3, PLACED], 'the three placements written')
  assert.deepEqual(held(cache), held(all.cache))
  Object.assign(roots[15], { parked: false })
  rootWritten(15)
  move(roots, 3, 0.5)
  assert.deepEqual(both(), [2, PLACED])
  assert.deepEqual(held(cache), held(all.cache))
})

test('more writes than half the placements, or one naming no root, poll them all', () => {
  const { roots, sync } = forest()
  sync()
  for (let placement = 0; placement <= PLACED / 4; placement++) move(roots, placement, 1)
  assert.equal(sync(), PLACED)
  rootWritten()
  assert.equal(sync(), PLACED)
  move(roots, 1, 1)
  assert.equal(sync(), 1, 'a few again: those alone')
})

test('the placements the writes name are told in the order a poll of them all tells them', () => {
  /** The ids of the cache's placements in their order, once ranks 3 then 1 are shown again by writes that name
   *  them, `whole` adding a write of no rank. */
  const told = (whole: boolean) => {
    const cache = cacheOf()
    const placements = placementsOf([])
    const roots: (CardRoot & { hidden?: boolean })[] = [0, 5, 10, 15].map((x) => root(x, true))
    placements.sync(cache, roots, 0, () => 1, true, 0)
    for (const at of [0, 1, 2, 3]) roots[at].hidden = true
    rootWritten()
    placements.sync(cache, roots, 0, () => 1, true, 0)
    for (const at of [3, 1]) {
      roots[at].hidden = false
      rootWritten(at)
    }
    if (whole) rootWritten()
    placements.sync(cache, roots, 0, () => 1, true, 0)
    return { ids: [...cache.placements.keys()], polled: placements.polled }
  }
  const [named, all] = [told(false), told(true)]
  assert.deepEqual(named.ids, all.ids)
  assert.deepEqual([named.polled, all.polled], [2, 4])
})
