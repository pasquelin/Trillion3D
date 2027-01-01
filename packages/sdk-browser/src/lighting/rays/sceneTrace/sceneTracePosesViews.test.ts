// What the writer of the poses tells each of the views that share its table (`sceneTracePoses.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { POSE_MOVED } from './sceneTracePoseLayout.ts'
import { crowd } from './sceneTracePoses.fixture.ts'

// #1867: the views share the scene trace's table. The first one drawn at a step wrote the pose that moved; the second wrote the same pose, was told that it
// stands, and kept the last light of the reflections near the body. Red before: false for the second view.
test('a pose that moved is told to each view, once, whichever one wrote it first', () => {
  const { poses, words, image, writer } = crowd(2)
  const views = [{}, {}]
  /** What an image of the view `v` is told: whether each placement moved, and whether any did. */
  const told = (v: number, ranks?: number[]) => {
    image(ranks, views[v])
    return [words()[0] >= POSE_MOVED, words()[1] >= POSE_MOVED, writer.moving()]
  }
  assert.deepEqual(
    [told(0), told(1)],
    [
      [false, false, false],
      [false, false, false],
    ],
  )
  poses[1].x = 2
  assert.deepEqual(told(0), [false, true, true])
  assert.deepEqual(told(1), [false, true, true], 'the second view of the step')
  assert.deepEqual(
    [told(0), told(1)],
    [
      [false, false, false],
      [false, false, false],
    ],
  )
  // A view that skips images is told at its next one; a pose lost is told the same way, with the reach it had.
  poses[0].x = 3
  told(0)
  told(0, [0])
  assert.deepEqual(told(1, [0]), [true, true, true])
  assert.equal(words()[1], POSE_MOVED, 'no pose there')
  assert.equal(new Float32Array(words().buffer)[2 + 1], 10, 'the reach it had')
  assert.deepEqual(told(1, [0]), [false, false, false])
})

// Review of #1879, 4. Red before: 2, the last move's reach alone.
test('a view that skipped images is told the farthest a pose reached in them', () => {
  const { poses, roots, words, image } = crowd(1)
  const views = [{}, {}]
  const move = (reach: number) => {
    poses[0].x++
    roots[0].reach = reach
    image(undefined, views[0])
  }
  const reached = () => new Float32Array(words().buffer)[1]
  for (const view of views) image(undefined, view)
  move(10)
  move(2)
  move(2)
  assert.equal(reached(), 2, 'the view that drew them all')
  image(undefined, views[1])
  assert.equal(reached(), 10)
  assert.ok(words()[0] >= POSE_MOVED)
})

// Second review of #1879: the moves a view waits for are held by rank, and a compaction gives the rank to another placement. Red before: the new bearer of the rank told
// moved, the placement that moved told still.
test('after a compaction, a view still to be told is told that every posed placement moved', () => {
  const { poses, roots, words, image, writer } = crowd(3)
  const views = [{}, {}]
  for (const view of views) image(undefined, view, 0)
  roots[2].reach = 30
  poses[2].x = 5
  image(undefined, views[0], 0)
  // The first one leaves: the others go down a rank.
  for (const list of [poses, roots] as unknown[][]) list.splice(0, 1)
  image([0, 1], views[1], 1)
  const reaches = () => [...new Float32Array(words().buffer).slice(3, 5)]
  assert.deepEqual(
    [0, 1].map((rank) => words()[rank] >= POSE_MOVED),
    [true, true],
  )
  assert.deepEqual(reaches(), [30, 30], 'as far as any had reached')
  image([0, 1], views[1], 1)
  assert.equal(writer.moving(), false, 'once')
})

// Third review of #1879: the placements with no pose left were dropped from what a view waits for, those lost in the very image too. Red before: told still.
test('after a compaction, a view that waited for a lost pose is told that every placement moved, and so is a pose lost in that image', () => {
  const moved = (words: Uint32Array, count: number) =>
    Array.from({ length: count }, (_, rank) => words[rank] >= POSE_MOVED)
  const { poses, roots, words, image } = crowd(3)
  const views = [{}, {}]
  for (const view of views) image(undefined, view, 0)
  image([0, 1], views[0], 0)
  for (const list of [poses, roots] as unknown[][]) list.splice(0, 1)
  image([0], views[1], 1)
  assert.deepEqual(moved(words(), 2), [true, true], 'the one at rest, now a rank below')
  image([0], views[1], 1)
  assert.deepEqual(moved(words(), 2), [false, false], 'once')
  const other = crowd(3)
  for (const view of views) other.image(undefined, view, 0)
  other.poses[0].x = 5
  other.image(undefined, views[0], 0)
  other.image([0, 1], views[1], 1)
  assert.deepEqual(
    moved(other.words(), 3),
    [true, true, true],
    'lost in the image of the compaction',
  )
})
