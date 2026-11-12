// Where in its tile an image writes the feedback (`feedbackTileJitter`, `feedback.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_CACHE_RULES } from '../../contracts/surfaceCacheOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import {
  feedbackAllocated,
  feedbackRequests,
  feedbackTileJitter,
  type Feedback,
} from './feedback.ts'
import { meshCardsFromBounds } from './boundsCards.ts'
import { mipDesc, pagesAlong } from './cardResolution.ts'
import { processRequests } from './captures.ts'
import { setPlacement } from './placements.ts'
import { createSurfaceCache, type HeldRequest, type SurfaceCache } from './state.ts'
import { updateSurfaceCache } from './update.ts'
import { confirmPages } from './virtualSurface.ts'

test('the images of a tile cover its every place once, the first four its four quadrants', () => {
  const places = new Set<string>()
  for (let frame = 0; frame < 256; frame++) places.add(feedbackTileJitter(frame, 16).join(','))
  assert.equal(places.size, 256)
  assert.deepEqual(
    [0, 1, 2, 3].map((frame) => feedbackTileJitter(frame, 16)),
    [
      [0, 0],
      [0, 8],
      [8, 0],
      [8, 8],
    ],
  )
})

test('the sequence repeats with the tile’s square, and a tile of a pixel has one place', () => {
  assert.deepEqual(feedbackTileJitter(256 + 5, 16), feedbackTileJitter(5, 16))
  assert.deepEqual(feedbackTileJitter(5, 1), [0, 0])
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((frame) => feedbackTileJitter(frame, 2)),
    [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  )
})

test('a reported page is placed in the pages its mip has along each axis: one up to the level of a page, twice as many each level past it', () => {
  assert.deepEqual(
    [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((level) => pagesAlong(level, 0)),
    [1, 1, 1, 1, 1, 2, 4, 8, 16, 16],
  )
  assert.deepEqual(
    [0, 1, 3, 9].map((bias) => pagesAlong(11, bias)),
    [16, 8, 2, 1],
  )
  for (let level = 3; level <= 11; level++)
    for (let biasX = 0; biasX < 9; biasX++)
      for (let biasY = 0; biasY < 9; biasY++) {
        const { sizeInPagesX, sizeInPagesY } = mipDesc(level, biasX, biasY)
        assert.deepEqual(
          [pagesAlong(level, biasX), pagesAlong(level, biasY)],
          [sizeInPagesX, sizeInPagesY],
        )
      }
})

test('the feedback’s buffer is made while the setting is on, and not while the cache is frozen', () => {
  const settings = {} as SettingValues<typeof SURFACE_CACHE_RULES>
  resolveSettingsInto(SURFACE_CACHE_RULES, {}, settings)
  assert.equal(feedbackAllocated(settings), true)
  assert.equal(feedbackAllocated({ ...settings, surfaceCacheFeedback: false }), false)
  assert.equal(feedbackAllocated({ ...settings, surfaceCacheFreeze: true }), false)
  assert.equal(feedbackAllocated({ ...settings, surfaceCacheFreezeUpdateFrame: 1 }), true)
})

/** A cache holding a box whose coarse pages were captured, one finer page of its first card mapped too: the page's index, and the level it stands at. */
function finerPage() {
  const settings = {} as SettingValues<typeof SURFACE_CACHE_RULES>
  resolveSettingsInto(SURFACE_CACHE_RULES, {}, settings)
  const cache = createSurfaceCache(settings)
  const identity = new Float64Array(16)
  for (let k = 0; k < 4; k++) identity[k * 5] = 1
  setPlacement(cache, 0, { world: identity, cards: meshCardsFromBounds(0, [-2, -2, -2, 2, 2, 2]) })
  const first = updateSurfaceCache(cache, settings, {
    origins: [[0, 0, 0]],
    orthographic: false,
    reach: 100000,
  })
  confirmPages(
    cache,
    first.pages.map((page) => page.page),
  )
  const cardIndex = cache.meshCards.at(cache.placements.get(0)!.meshCards).firstCard
  const resLevel = cache.cards.at(cardIndex).maxResLevel + 1
  const work = processRequests(cache, [{ card: cardIndex, resLevel, localPage: 0, bin: 0 }], 8)
  assert.equal(work.pages.length, 1, 'the finer page is mapped')
  confirmPages(cache, [work.pages[0]!.page])
  return { cache, cardIndex, resLevel, page: work.pages[0]!.page }
}

/** What an image's feedback makes of one report of `hits` of a page of the card, at the level. */
function report(
  cache: SurfaceCache,
  cardIndex: number,
  resLevel: number,
  column: number,
  hits: number,
) {
  const words = new Uint32Array(8)
  words[0] = 1
  words[2] = (cardIndex | (resLevel << 24)) >>> 0
  words[3] = (column | (hits << 16)) >>> 0
  const requests: HeldRequest[] = []
  const count = feedbackRequests(
    cache,
    { words, capacity: 3, bufferSize: 1024 } satisfies Feedback,
    [[0, 0, 0]],
    requests,
    new Int32Array(64),
  )
  return requests.slice(0, count)
}

test('a single report keeps a mapped page, though it takes more to ask for one: a page read by few rays does not leave and come back for ever', () => {
  const { cache, cardIndex, resLevel, page } = finerPage()
  const before = cache.unlocked.keyOf(page)
  cache.feedbackFrame += 10
  assert.deepEqual(report(cache, cardIndex, resLevel, 0, 1), [], 'mapped: nothing to ask')
  assert.equal(cache.unlocked.keyOf(page), before + 10, 'read now')
  assert.deepEqual(report(cache, cardIndex, resLevel + 1, 0, 1), [], 'one report asks for nothing')
  assert.equal(report(cache, cardIndex, resLevel + 1, 0, 2).length, 1, 'two do')
})

test('a page the update would not serve is no work left: a card the view does not keep, or a level under its coarsest, asks every image and keeps no still view drawing', () => {
  const { cache, cardIndex, resLevel } = finerPage()
  const card = cache.cards.at(cardIndex)
  const asked = (level: number) => {
    const requests = report(cache, cardIndex, level, 0, 2)
    const work = processRequests(cache, requests, 8)
    return { asked: cache.stats.hiResPagesToAdd, served: work.pages.length }
  }
  assert.deepEqual(
    asked(resLevel + 1),
    { asked: 1, served: 1 },
    'a finer page of a kept card: asked, served',
  )
  assert.deepEqual(
    asked(card.minResLevel - 1),
    { asked: 0, served: 0 },
    'under its coarsest: dropped, no work left',
  )
  card.visible = false
  assert.deepEqual(
    asked(resLevel + 2),
    { asked: 0, served: 0 },
    'a card the view does not keep: dropped, no work left',
  )
})
