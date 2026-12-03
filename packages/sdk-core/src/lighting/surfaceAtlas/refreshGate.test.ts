// The periodic refresh of the oldest captured pages (`refreshOldest`, `captures.ts`) is held by the
// surfaces' last change (`SurfaceAtlas.surfacesChangedAt`): pages captured since hold what they show.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { meshImprintsFromBounds } from './boundsImprints.ts'
import { processRequests } from './captures.ts'
import { maxTileCapturesPerFrame } from './requests.ts'
import { setPlacement } from './placements.ts'
import { createSurfaceAtlas, isMapped } from './state.ts'
import { advanceFrame, updateSurfaceAtlas, type UpdateView } from './update.ts'
import { confirmPages } from './virtualSurface.ts'

const settings = {} as SettingValues<typeof SURFACE_ATLAS_RULES>
resolveSettingsInto(SURFACE_ATLAS_RULES, {}, settings)

const view: UpdateView = { origins: [[0, 0, 0]], orthographic: false, reach: 100000 }

/** A cache holding a box of four metres around the eye, whose real imprints were captured and confirmed
 *  at the first image: the pages queued then, and the frame they were captured at. */
function captured() {
  const cache = createSurfaceAtlas(settings)
  const identity = new Float64Array(16)
  for (let k = 0; k < 4; k++) identity[k * 5] = 1
  setPlacement(cache, 0, {
    world: identity,
    imprints: meshImprintsFromBounds(0, [-2, -2, -2, 2, 2, 2]),
  })
  const first = updateSurfaceAtlas(cache, settings, view)
  const pages = first.pages.map((page) => page.page)
  assert.ok(pages.length > 0, 'the first image captures the pages of the box’s imprints')
  assert.ok(pages.every((index) => cache.pages.at(index).pending))
  confirmPages(cache, pages)
  const at = cache.frame
  for (const index of pages) {
    assert.ok(isMapped(cache.pages.at(index)) && !cache.pages.at(index).pending)
    assert.equal(cache.captured.keyOf(index), at)
  }
  return { cache, pages, at, budget: maxTileCapturesPerFrame(settings) }
}

/** The pages an image queues again, with nothing requested. */
const refreshed = (cache: ReturnType<typeof captured>['cache'], budget: number) =>
  processRequests(cache, [], budget).pages

test('captured pages older than the frame are not queued again while the surfaces did not change', () => {
  const { cache, pages, budget } = captured()
  for (let image = 0; image < 3; image++) {
    advanceFrame(cache)
    assert.deepEqual(refreshed(cache, budget), [])
    assert.deepEqual(updateSurfaceAtlas(cache, settings, view).pages, [])
  }
  assert.ok(pages.every((index) => cache.captured.keyOf(index) < cache.frame))
})

test('the same pages are queued again once the surfaces changed at or after their capture', () => {
  const { cache, pages, at, budget } = captured()
  advanceFrame(cache)
  // A change at the frame of the capture counts: the capture may have drawn the surfaces before it.
  cache.surfacesChangedAt = at
  const queued = refreshed(cache, budget)
  assert.ok(queued.length > 0)
  assert.ok(queued.every((page) => page.refresh && pages.includes(page.page)))
  // Through the update, the view's flag stamps the frame of the image.
  const second = captured()
  advanceFrame(second.cache)
  const work = updateSurfaceAtlas(second.cache, settings, { ...view, surfacesChanged: true })
  assert.equal(second.cache.surfacesChangedAt, second.cache.frame)
  assert.ok(work.pages.length > 0)
  assert.ok(work.pages.every((page) => page.refresh && second.pages.includes(page.page)))
})

test('pages recaptured at a later frame are not queued again until the next change', () => {
  const { cache, pages, at, budget } = captured()
  advanceFrame(cache)
  cache.surfacesChangedAt = at
  const again = refreshed(cache, budget)
  assert.ok(again.length > 0)
  confirmPages(
    cache,
    again.map((page) => page.page),
  )
  const recapturedAt = cache.frame
  for (const page of again) assert.equal(cache.captured.keyOf(page.page), recapturedAt)
  // The recaptured pages are younger than the change; the rest of the pages, if any, are refreshed first.
  let guard = 0
  while (guard++ < pages.length + 1) {
    advanceFrame(cache)
    const next = refreshed(cache, budget)
    if (next.length === 0) break
    confirmPages(
      cache,
      next.map((page) => page.page),
    )
  }
  assert.deepEqual(refreshed(cache, budget), [], 'nothing holds a capture older than the change')
  assert.ok(pages.every((index) => cache.captured.keyOf(index) > at))
  // The next change makes them due again.
  advanceFrame(cache)
  cache.surfacesChangedAt = cache.frame
  advanceFrame(cache)
  assert.ok(refreshed(cache, budget).length > 0)
})
