// What the animated caster page reads out of a world once its view held (`animatedCasterPage.ts`): the lamp's pose and its
// meshes' world matrices as the engine last composed them, the pixels the lamp itself covers, and how an image differs from
// the fresh lamp's — on the lamp, where a pose or the lamp's own drawing differs, and off it, where its shadow or its light does.
import type { Camera } from '../../../packages/sdk-core/src/world/camera/camera.ts'
import type { Box3 } from '../../../packages/sdk-core/src/world/math/box3.ts'
import type { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import { Ray } from '../../../packages/sdk-core/src/world/math/volumes.ts'
import type { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { poseOf, type Pose } from './animatedCasterLamp.ts'

/** A channel difference of up to this many levels is no difference: the images are 8-bit. */
export const TOLERANCE = 3

/** A world read once its view held: its image (bottom row first, as `capture` gives it) of `width` pixels a row, the lamp's
 *  pose, its meshes' world matrices in the order its tree walks them, a byte a pixel set where a mesh's box meets the pixel's
 *  ray, and the calls of `render` the hold took. */
export type WorldRead = {
  image: Uint8Array
  width: number
  pose: Pose
  matrices: number[][]
  cover: Uint8Array
  settleCalls: number
}

const local = new Ray()

/** Whether the world ray `ray` meets `box`, the box of a mesh's geometry, the mesh placed by `inverse`, its world matrix inverted. */
function meets(ray: Ray, inverse: Matrix4, box: Box3) {
  local.origin.copy(ray.origin).applyMatrix4(inverse)
  local.direction.copy(ray.direction).transformDirection(inverse)
  return local.intersectBox(box) !== null
}

/** The pixels of a `width` × `height` image of `camera`, bottom row first, whose ray meets one of `meshes`' boxes. */
function coverOf(
  meshes: readonly { inverse: Matrix4; box: Box3 }[],
  camera: Camera,
  width: number,
  height: number,
) {
  const cover = new Uint8Array(width * height)
  const ray = new Ray()
  for (let row = 0; row < height; row++)
    for (let x = 0; x < width; x++) {
      camera.rayThrough(
        ((x + 0.5) / width) * 2 - 1,
        ((row + 0.5) / height) * 2 - 1,
        width / height,
        ray,
      )
      for (const { inverse, box } of meshes)
        if (meets(ray, inverse, box)) {
          cover[row * width + x] = 1
          break
        }
    }
  return cover
}

/** What a world shows of `hero` through `camera` in `image`, `width` pixels a row, read before the world is disposed: the
 *  matrices are its tree's, which the world drops. */
export function readWorld(
  image: Uint8Array,
  width: number,
  hero: Object3D,
  camera: Camera,
  settleCalls: number,
): WorldRead {
  const meshes: { inverse: Matrix4; box: Box3 }[] = []
  const matrices: number[][] = []
  hero.traverse((node) => {
    const mesh = node as Partial<Mesh>
    if (!mesh.isMesh || !mesh.geometry) return
    matrices.push(Array.from(node.matrixWorld.elements))
    meshes.push({
      inverse: node.matrixWorld.clone().invert(),
      box: mesh.geometry.computeBoundingBox(),
    })
  })
  const cover = coverOf(meshes, camera, width, image.length / 4 / width)
  return { image, width, pose: poseOf(hero), matrices, cover, settleCalls }
}

/** The words of the lamp's world matrices two reads hold apart, bit for bit. */
export function matricesApart(a: WorldRead, b: WorldRead) {
  let apart = Math.abs(a.matrices.length - b.matrices.length) * 16
  a.matrices.forEach((m, k) =>
    m.forEach((v, j) => {
      if (k < b.matrices.length && !Object.is(v, b.matrices[k][j])) apart++
    }),
  )
  return apart
}

/** The pixels of `read`'s image more than `TOLERANCE` levels from `reference`'s in a channel: all of them, those either lamp
 *  covers, the others with their box (column, row from the bottom), and the greatest channel difference of the images. */
export function against(read: WorldRead, reference: WorldRead) {
  const { image, width } = read
  const { maxChannelError } = compareImages(image, reference.image, { alpha: false })
  const found = {
    differing: 0,
    onLamp: 0,
    offLamp: 0,
    offBox: null as number[] | null,
    maxChannelError,
  }
  for (let i = 0; i < image.length; i += 4) {
    const most = Math.max(
      Math.abs(image[i] - reference.image[i]),
      Math.abs(image[i + 1] - reference.image[i + 1]),
      Math.abs(image[i + 2] - reference.image[i + 2]),
    )
    if (most <= TOLERANCE) continue
    found.differing++
    const p = i / 4
    if (read.cover[p] || reference.cover[p]) {
      found.onLamp++
      continue
    }
    found.offLamp++
    const [x, row] = [p % width, Math.floor(p / width)]
    const box = (found.offBox ??= [x, row, x, row])
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], row)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], row)
  }
  return found
}
