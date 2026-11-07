import { dotVector3 } from '../../../../../math/src/vector/vector.ts'
import { CUBE_FACES, FACES, cubeToScene } from './layout.ts'

/**
 * A CUBE THE PAGE GIVES, IN THE SKY LIGHT'S FRAME. A page gives a cube as a cube texture looked up by the scene's own direction, +y up
 * (`SkyLightCubemap`); the sky light holds and reads its cube in the frame whose third axis is up (`cubeToScene`), as its capture draws
 * it. The two differ by a quarter turn about the first axis: a face of one is a whole face of the other, turned on itself, so the texels
 * are moved as they go up, no read pays for it and none resamples them. `SCENE_CUBE_TURN[f]` says where face `f` of the light's frame
 * finds its texels in the page's: which face, its axes exchanged or not, and each of the page's axes reversed or not. The float cube
 * its peak is found over stays the page's, which the ambient cubemap may take, and the fog's own cube is read by the scene's direction.
 */
export type CubeTurn = { face: number; swap: boolean; flipX: boolean; flipY: boolean }

/** The turn of face `face`: its own axes, down the rows for the second, in the scene's, read on the face of the page that looks the same way. */
function turnOf(face: number): CubeTurn {
  const { forward, right, up } = FACES[face]
  const look = cubeToScene(forward),
    across = cubeToScene(right),
    down = cubeToScene(up).map((v) => -v)
  const from = FACES.findIndex((other) => dotVector3(other.forward, look) === 1)
  const pageAcross = FACES[from].right,
    pageDown = FACES[from].up.map((v) => -v)
  const swap = dotVector3(across, pageAcross) === 0
  return {
    face: from,
    swap,
    flipX: dotVector3(swap ? down : across, pageAcross) < 0,
    flipY: dotVector3(swap ? across : down, pageDown) < 0,
  }
}

export const SCENE_CUBE_TURN = Array.from({ length: CUBE_FACES }, (_, face) => turnOf(face))

/** Face `face` of the cube's frame, its RGB texels written into `into` from the page's `texels` of `size` a side. */
export function sceneCubeFace(
  into: Float32Array<ArrayBuffer>,
  texels: ArrayLike<number>,
  size: number,
  face: number,
) {
  const { face: from, swap, flipX, flipY } = SCENE_CUBE_TURN[face]
  const last = size - 1,
    pageX = flipX ? -1 : 1,
    pageY = flipY ? -size : size
  const origin = from * size * size + (flipX ? last : 0) + (flipY ? last * size : 0),
    stepX = swap ? pageY : pageX,
    stepY = swap ? pageX : pageY
  let out = 0
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (origin + x * stepX + y * stepY) * 3
      into[out++] = texels[at]
      into[out++] = texels[at + 1]
      into[out++] = texels[at + 2]
    }
  return into
}
