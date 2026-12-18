// The fold of a capture's distances on the GPU (`foldSeenBlock`, `seenWgsl.ts`), run in JavaScript:
// each block of `SEEN_SIDE` × `SEEN_SIDE` a face keeps the farthest distance its texels saw, a texel
// with no depth (0) as far as can be, on the layer of its face.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { SEEN_FOLD_CODE } from './seenWgsl.ts'
import { SEEN_UNKNOWN } from './seen.ts'

const SIDE = 64

/** The fold of block `x`, `y` of face `face` over distances `at` gives for each texel. */
function folded(
  face: number,
  x: number,
  y: number,
  at: (x: number, y: number, face: number) => number,
) {
  const run = shaderRun<Record<string, (id: number[]) => number>>(
    SEEN_FOLD_CODE,
    ['foldSeenBlock'],
    {
      distances: 'distances',
      folded: 'folded',
      textureDimensions: () => [SIDE, SIDE],
      textureLoad: (_texture: unknown, texel: number[], layer: number) => [
        at(texel[0], texel[1], layer),
        0,
        0,
        1,
      ],
    },
  )
  return run.foldSeenBlock([x, y, face])
}

test('a block keeps the farthest distance of its texels, on its own face', () => {
  const at = (x: number, y: number, face: number) =>
    face === 3 && x === 13 && y === 9 ? 40 : face + 1
  // Block 3, 2 of face 3 holds texels 12 to 15 across and 8 to 11 down.
  assert.equal(folded(3, 3, 2, at), 40)
  assert.equal(folded(3, 2, 2, at), 4)
  assert.equal(folded(5, 3, 2, at), 6)
})

test('a texel with no depth is as far as can be', () => {
  const at = (x: number) => (x === 0 ? 0 : 2)
  assert.equal(folded(0, 0, 0, at), SEEN_UNKNOWN)
  assert.equal(folded(0, 1, 0, at), 2)
})
