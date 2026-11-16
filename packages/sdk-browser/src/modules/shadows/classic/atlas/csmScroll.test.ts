import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_CASCADE_CACHE,
  cascadeCacheMode,
  overlapAreaRatio,
  writeScrollOverlap,
  type CascadeBounds,
  type CascadeCacheState,
} from './csmScroll.ts'

const ON = { ...DEFAULT_CASCADE_CACHE, enabled: true }
const at = (x: number, y = 0): CascadeBounds => ({ centre: [x, y, 0], radius: 100 })
/** The part of the current map a scroll keeps, into a rectangle of its own. */
const kept = (current: CascadeBounds, cached: CascadeBounds) =>
  writeScrollOverlap(current, cached, [0, 0, 0, 0])
const STILL: CascadeCacheState = {
  valid: true,
  sameProjection: true,
  sameCentre: false,
  extraStaticSubjects: 0,
}

test('the cache is off by default, as the reference has it', () => {
  assert.equal(DEFAULT_CASCADE_CACHE.enabled, false)
  assert.equal(cascadeCacheMode(DEFAULT_CASCADE_CACHE, STILL, at(0), at(10)), 'uncached')
})

test('a cascade with no cache yet draws its static casters, a turned projection draws all', () => {
  assert.equal(cascadeCacheMode(ON, undefined, at(0), undefined), 'refresh')
  assert.equal(cascadeCacheMode(ON, { ...STILL, sameProjection: false }, at(0), at(0)), 'uncached')
})

test('a cache that moved little is scrolled, one that moved much is drawn again, one that did not move is copied as it is', () => {
  assert.equal(cascadeCacheMode(ON, { ...STILL, sameCentre: true }, at(0), at(0)), 'movable')
  assert.equal(cascadeCacheMode(ON, STILL, at(0), at(10)), 'scrolling')
  assert.equal(cascadeCacheMode(ON, STILL, at(0), at(150)), 'refresh')
})

test('a cache left with too many static casters, or of another size, is drawn again', () => {
  assert.equal(cascadeCacheMode(ON, { ...STILL, extraStaticSubjects: 6 }, at(0), at(10)), 'refresh')
  assert.equal(
    cascadeCacheMode(ON, { ...STILL, extraStaticSubjects: 5 }, at(0), at(10)),
    'scrolling',
  )
  assert.equal(cascadeCacheMode(ON, { ...STILL, valid: false }, at(0), at(10)), 'refresh')
})

test('the overlap ratio is the cached square less what the slide leaves out', () => {
  assert.equal(overlapAreaRatio(at(0), at(0)), 1)
  assert.equal(overlapAreaRatio(at(0), at(100)), 0.5)
  assert.equal(overlapAreaRatio(at(0), at(200)), 0)
  assert.equal(overlapAreaRatio(at(0), at(300)), 0)
})

test('a cache half a side to the right keeps the current map past its middle', () => {
  assert.deepEqual(kept(at(0), at(100)), [0.5, 0, 1, 1])
})

test('a cache half a side up keeps the current map’s top half, v running down', () => {
  assert.deepEqual(kept(at(0), at(0, 100)), [0, 0, 1, 0.5])
})

test('a cache a quarter of a side down and to the left keeps the current map’s lower left', () => {
  assert.deepEqual(kept(at(0), at(-50, -50)), [0, 0.25, 0.75, 1])
  assert.deepEqual(kept(at(0), at(0)), [0, 0, 1, 1], 'a cache that did not move keeps it whole')
})
