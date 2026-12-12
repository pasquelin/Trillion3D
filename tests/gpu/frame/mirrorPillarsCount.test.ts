// What the mirror adds beside the twin world (`mirrorPillarsCount.ts`), on images made by hand: a reflection of a sunk
// part seen through a transparent shape of its own colour is counted — the shape's own pixels included —, light only
// the twin holds behind a see-through shape (a trail of its own reflections) is not, a standing part's reflection in
// front of the foot is, and the same image twice adds nothing. Mutants, each red: a pixel the twin shows in the shape's
// colour left out (the leak through the transparent shape missed); each image classified apart (the twin's trail
// counted as the mirror's).
import test from 'node:test'
import assert from 'node:assert/strict'
import { added, FOOT_Z, HALF, SHAPES } from './mirrorPillarsCount.ts'
import { pixelOf } from './referenceWorld.ts'
import { H, W } from './referenceReads.ts'

/** An image of `W × H` black pixels, `paint` setting some. */
function image(
  paint: (set: (row: number, column: number, rgb: number[]) => void) => void = () => {},
) {
  const rgba = new Uint8Array(W * H * 4)
  paint((row, column, rgb) => rgba.set([...rgb, 255], (row * W + column) * 4))
  return rgba
}

// The green pillar's column and a row of the floor behind its foot, then one in front, the camera at x = 0.
const [left] = pixelOf(SHAPES.green - HALF, -1, FOOT_Z),
  [right, foot] = pixelOf(SHAPES.green + HALF, -1, FOOT_Z)
const column = Math.round((left + right) / 2),
  behind = Math.floor(foot) - 4,
  front = Math.ceil(foot) + 3

test('a sunk part’s reflection seen through a transparent shape of its colour is counted, its own pixels included', () => {
  // The twin: the transparent green pillar over a dark floor. The mirror: the same, its sunk part reflected behind it.
  const twin = image((set) => set(behind, column, [0, 153, 0]))
  const mirrored = image((set) => set(behind, column, [0, 230, 0]))
  assert.equal(added(mirrored, twin, 0).green.sunk, 1, 'the leak counted')
  assert.deepEqual(added(mirrored, twin, 0).green.sunkAt, [[behind, column]])
})

test('light only the twin holds behind a see-through shape is no light the mirror adds, its place read out', () => {
  // The twin's floor behind the pillar holds a trail of its own reflections; the mirror's, its exact one: dark.
  const twin = image((set) => set(behind, column, [120, 153, 120]))
  const mirrored = image((set) => set(behind, column, [0, 153, 0]))
  assert.equal(added(mirrored, twin, 0).green.sunk, 0)
  assert.deepEqual(added(mirrored, twin, 0).green.apartAt, [[behind, column]], 'the place read out')
})

test('a standing part’s reflection in front of the foot is counted, and the same image twice adds nothing', () => {
  const twin = image()
  const mirrored = image((set) => set(front, column, [0, 150, 0]))
  assert.equal(added(mirrored, twin, 0).green.standing, 1)
  const same = image((set) => set(behind, column, [0, 153, 0]))
  const none = added(same, same, 0)
  assert.deepEqual([none.red.sunk, none.green.sunk, none.blue.sunk], [0, 0, 0])
})
