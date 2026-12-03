import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_ATLAS_RULES } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { createSurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import { closeImage } from './closeImage.ts'
import type { SurfaceAtlasFrameState } from './frame.ts'

/** A cache state that holds nothing and asks for nothing: what `closeImage` reads of it, as a fake. */
function quietState() {
  const settings = resolveSettings(SURFACE_ATLAS_RULES, {})
  return {
    cache: createSurfaceAtlas(settings),
    settings,
    raster: { failure: undefined, asking: () => false },
    imprintsOwedAt: -1,
    placements: { count: 0 },
    tables: { bytes: 0 },
    landings: { waiting: false },
    busy: true,
    updated: false,
    metrics: null,
  } as unknown as SurfaceAtlasFrameState
}
const NOTHING = { captured: 0, copied: 0, refreshed: 0, waiting: 0 }

test('a cache with no request left, no page asked again and no object held back is not busy after the image', () => {
  const state = quietState()
  for (let image = 0; image < 8; image++) {
    closeImage(state, NOTHING, 0)
    assert.equal(state.busy, false, `image ${image}`)
  }
})

test('each term that keeps the cache busy does so while it holds, and no longer', () => {
  const state = quietState()
  const { stats } = state.cache
  for (const [what, hold, release] of [
    [
      'mesh imprints to add',
      () => (stats.meshImprintsToAdd = 1),
      () => (stats.meshImprintsToAdd = 0),
    ],
    [
      'locked imprints to update',
      () => (stats.lockedImprintsToUpdate = 1),
      () => (stats.lockedImprintsToUpdate = 0),
    ],
    [
      'high-resolution pages to add',
      () => (stats.hiResPagesToAdd = 1),
      () => (stats.hiResPagesToAdd = 0),
    ],
  ] as const) {
    hold()
    closeImage(state, NOTHING, 0)
    assert.equal(state.busy, true, what)
    release()
    closeImage(state, NOTHING, 0)
    assert.equal(state.busy, false, `${what} released`)
  }
  closeImage(state, { ...NOTHING, waiting: 1 }, 0)
  assert.equal(state.busy, true, 'pages asked again')
  closeImage(state, NOTHING, 2)
  assert.equal(state.busy, true, 'objects held back for their textures')
  closeImage(state, { ...NOTHING, captured: 3, copied: 1, refreshed: 2 }, 0)
  assert.equal(state.busy, false, 'a capture alone, and a refresh, keep nothing')
  ;(state as { landings: { waiting: boolean } }).landings = { waiting: true }
  closeImage(state, NOTHING, 0)
  assert.equal(state.busy, true, 'what landed that the imprints have not followed')
})

test('the frame is not held while the imprints ask, nor while a page is older than what they drew last changed', () => {
  const state = quietState()
  ;(state as { raster: { asking(): boolean } }).raster.asking = () => true
  closeImage(state, NOTHING, 0)
  assert.equal(state.busy, true, 'the imprints ask')
  ;(state as { raster: { asking(): boolean } }).raster.asking = () => false
  closeImage(state, NOTHING, 0)
  assert.equal(state.busy, false, 'they ask no more')
  const { captured } = state.cache
  captured.add(5, 0)
  state.cache.pages.at = () => ({ pending: false }) as never
  state.imprintsOwedAt = 5
  closeImage(state, NOTHING, 0)
  assert.equal(state.busy, true, 'a page owes its capture')
  state.imprintsOwedAt = 4
  closeImage(state, NOTHING, 0)
  assert.equal(state.busy, false, 'one captured since owes none')
  state.cache.recapture.add(state.cache.frame, 0)
  closeImage(state, NOTHING, 0)
  assert.equal(state.busy, true, 'a page asked to be captured again')
  state.cache.recapture.clear()
  closeImage(state, NOTHING, 0)
  assert.equal(state.busy, false, 'captured again')
})
