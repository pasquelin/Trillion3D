// A still image over HLOD actors placed by their stand-ins: their cards captured, the surface atlas
// looks at none of them again, waits for none and asks none whether it can be drawn.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { updateSurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/update.ts'
import { createHlodObjects } from '../distanceField/hlodObjects.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'
import { cacheOf, disposeMade, MESH_SEVEN, placementsOf } from './placements.fixture.ts'
import { fieldOf } from './rereadWorld.fixture.ts'

after(disposeMade)

const CELLS = 40

/** The atlas of a world of `CELLS` actors, all drawn, and what an image of it reads; `drawable`, whether a
 *  card can be captured yet. */
function actors(drawable: () => boolean) {
  const cells = Array.from({ length: CELLS }, (_, cell) => cell)
  const roots = cells.map((cell) => ({
    world: { elements: translationList(cell) },
    worldAt: 0,
    hlod: { cell, layer: 1 },
  })) as unknown as TrackedRoot[]
  const hlod = createHlodObjects(cells.map((cell) => fieldOf(cell, undefined, true)))
  const placements = placementsOf(cells.map((mesh) => ({ ...MESH_SEVEN, mesh, hlodCell: true })))
  const cache = cacheOf()
  const cut = { draws: () => true, drawRevision: 0 }
  return () => {
    const list = hlod.join(roots, cut)
    placements.sync(cache, list, 0, () => 1, true, 0)
    let asked = 0
    const work = updateSurfaceAtlas(cache, cache.settings, {
      origins: [[0, 0, 300]],
      orthographic: false,
      reach: 1e6,
      ready: (placement) => {
        asked++
        return drawable() && placements.ranksOf(placement, list).length > 0
      },
    })
    const { lockedImprintsToUpdate, hiResPagesToAdd, imprintsAsked, placementsCulled } = cache.stats
    return {
      captured: work.pages.length,
      still: [asked, lockedImprintsToUpdate, hiResPagesToAdd, imprintsAsked, placementsCulled],
    }
  }
}

test('once the cards of the actors are captured, a still image asks none of them again', () => {
  const image = actors(() => true)
  let captured = 0
  for (let k = 0; k < 12; k++) captured += image().captured
  assert.ok(captured >= CELLS, `${captured} pages captured`)
  for (let k = 0; k < 5; k++) assert.deepEqual(image(), { captured: 0, still: [0, 0, 0, 0, 0] })
})

test('cards that cannot be drawn yet are waited for, then leave the list', () => {
  let drawable = false
  const image = actors(() => drawable)
  for (let k = 0; k < 12; k++) image()
  const waiting = image()
  assert.equal(waiting.captured, 0)
  assert.ok(waiting.still[0] > 0 && waiting.still[1] > 0, 'they are asked at each image')
  drawable = true
  for (let k = 0; k < 12; k++) image()
  assert.deepEqual(image(), { captured: 0, still: [0, 0, 0, 0, 0] })
})
