import test from 'node:test'
import assert from 'node:assert/strict'
import { createLandingFollow } from './landingFollow.ts'

/** The images `served` gives, in turn, the first one at which the imprints followed, `-1` for none. */
const followedAt = (
  follow: ReturnType<typeof createLandingFollow>,
  served: (image: number) => number,
  images: number,
  moving: (image: number) => boolean = () => false,
) => {
  for (let image = 0; image < images; image++)
    if (follow.settled(served(image), moving(image))) return image
  return -1
}

test('with nothing landed the imprints follow nothing, however long the view holds', () => {
  const follow = createLandingFollow()
  assert.equal(
    followedAt(follow, () => 0, 4000),
    -1,
  )
  assert.equal(follow.waiting, false)
})

test('the imprints follow a burst once, when it has stopped', () => {
  const follow = createLandingFollow()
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

test('an image is owed to what the imprints have not followed', () => {
  const follow = createLandingFollow()
  follow.settled(3, false)
  assert.equal(follow.waiting, true)
})

test('a stream that never stops is followed all the same, seldom', () => {
  const follow = createLandingFollow()
  const first = followedAt(follow, (image) => image, 4000)
  assert.ok(first > 1700 && first < 1900, `followed at ${first}`)
})

test('a view that moves is no quiet: the imprints wait until it stands, or the longest', () => {
  const standing = createLandingFollow()
  assert.equal(
    followedAt(
      standing,
      (image) => Math.min(image, 10),
      400,
      (image) => image < 100,
    ),
    129,
    'thirty images after it stands, the first of them its image 100',
  )
  const walking = createLandingFollow()
  const first = followedAt(
    walking,
    () => 10,
    4000,
    () => true,
  )
  assert.ok(first > 1700 && first < 1900, `followed at ${first}`)
})

test('a still view follows every landing, however many: the hundredth is owed to its readers as the first', () => {
  const follow = createLandingFollow()
  let landed = 0,
    follows = 0
  for (let round = 0; round < 100; round++) {
    landed++
    for (let image = 0; image < 31; image++) if (follow.settled(landed, false)) follows++
    assert.equal(follows, round + 1, `round ${round}: followed once it stopped`)
  }
  assert.equal(follow.waiting, false)
})
