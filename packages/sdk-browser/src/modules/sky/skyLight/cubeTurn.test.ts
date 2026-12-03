// A cube the page gives is looked up by the scene's own direction, +y up; the engine reads its cubes in a frame whose third axis is up,
// and read the page's as they came: a normal up read the +z face. Each texel moved must say the direction it said on the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FACES, cubeToScene } from './layout.ts'
import { SCENE_CUBE_TURN, sceneCubeFace } from './cubeTurn.ts'

const SIZE = 4

/** The direction of a texel's centre on face `face`: a cube texture's, rows down. */
function texelDirection(face: number, x: number, y: number) {
  const { forward, right, up } = FACES[face]
  const u = ((x + 0.5) / SIZE) * 2 - 1,
    v = ((y + 0.5) / SIZE) * 2 - 1
  return forward.map((f, k) => f + u * right[k] - v * up[k])
}

test('each texel of the cube looks where it looked on the page, the scene’s direction', () => {
  // Each of the page's texels holds its face and place.
  const texels = new Float32Array(6 * SIZE * SIZE * 3)
  for (let i = 0; i < 6 * SIZE * SIZE; i++) {
    const face = Math.floor(i / (SIZE * SIZE)),
      at = i % (SIZE * SIZE)
    texels.set([face, at % SIZE, Math.floor(at / SIZE)], i * 3)
  }
  const into = new Float32Array(SIZE * SIZE * 3)
  for (let face = 0; face < 6; face++) {
    sceneCubeFace(into, texels, SIZE, face)
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const [from, px, py] = into.subarray((y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3)
        assert.deepEqual(
          texelDirection(from, px, py),
          [...cubeToScene(texelDirection(face, x, y))],
          `face ${face}, texel ${x},${y}`,
        )
      }
  }
})

test('the scene’s up reads the page’s +y face, the sky’s side its own', () => {
  // Faces in the order +x, -x, +y, -y, +z, -z: the cube's third axis is the scene's up.
  assert.deepEqual(
    SCENE_CUBE_TURN.map(({ face }) => face),
    [0, 1, 5, 4, 2, 3],
  )
})
