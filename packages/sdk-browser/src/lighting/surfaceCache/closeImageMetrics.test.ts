// The surface cache's account of an image (`metricsOf`): the record last published while no value
// moved, so an image at rest makes none; a new one where one did, the one a caller holds never
// rewritten.
import test from 'node:test'
import assert from 'node:assert/strict'
import { metricsOf } from './closeImage.ts'
import type { SurfaceCacheFrameState } from './frame.ts'

/** The smallest state `metricsOf` reads: no atlas made, nothing placed. */
const stateOf = () => {
  const stats = {
    meshCardsToAdd: 0,
    lockedCardsToUpdate: 0,
    hiResPagesToAdd: 0,
    desiredTexels: 0,
    placementsCulled: 0,
    cardsAsked: 0,
    answersRead: 0,
  }
  return {
    cache: {
      allocator: { pagesX: 4, pagesY: 4, freePages: () => 16 },
      meshCards: [],
      cards: [],
      stats,
    },
    atlases: undefined,
    shading: undefined,
    tables: { bytes: 0 },
    placements: { count: 0, polled: 0 },
    raster: { failure: undefined },
    why: null,
    compressionWhy: null,
    metrics: null,
  } as unknown as SurfaceCacheFrameState
}

const NOTHING = { captured: 0, copied: 0, refreshed: 0, waiting: 0 }

test("an image at rest publishes the record before it, and a result held is the caller's own", () => {
  const state = stateOf()
  const first = (state.metrics = metricsOf(state, NOTHING))
  assert.equal(metricsOf(state, NOTHING), first, 'nothing moved: the same record, none made')
  const moved = metricsOf(state, { ...NOTHING, captured: 3 })
  assert.equal(moved.captured, 3, 'a value moved: read')
  assert.equal(first.captured, 0, 'the result held before is not rewritten')
})
