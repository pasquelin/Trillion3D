import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileFollow } from './tileFollow.ts'

/** The images `served` gives, in turn, the first one at which the cards followed, `-1` for none. */
const followedAt = (
  follow: ReturnType<typeof createTileFollow>,
  served: (image: number) => number,
  images: number,
) => {
  for (let image = 0; image < images; image++) if (follow.settled(served(image))) return image
  return -1
}

test('with no tile landed the cards follow nothing, however long the view holds', () => {
  const follow = createTileFollow()
  assert.equal(
    followedAt(follow, () => 0, 2000),
    -1,
  )
  assert.equal(follow.waiting, false)
})

test('the cards follow a burst of tiles once, when it has stopped', () => {
  const follow = createTileFollow()
  assert.equal(
    followedAt(follow, (image) => Math.min(image, 10), 200),
    40,
  )
  assert.equal(follow.waiting, false)
  assert.equal(
    followedAt(follow, () => 10, 500),
    -1,
  )
})

test('an image is owed to tiles the cards have not followed', () => {
  const follow = createTileFollow()
  follow.settled(3)
  assert.equal(follow.waiting, true)
})

test('a stream that never stops is followed all the same, seldom', () => {
  const follow = createTileFollow()
  const first = followedAt(follow, (image) => image, 2000)
  assert.ok(first > 500 && first < 700, `followed at ${first}`)
})
