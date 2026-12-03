// What the animated caster page reads out of a world once its view held (`animatedCasterPage.ts`): the lamp's pose and its
// meshes' world matrices as the engine last composed them, the pixels the lamp itself covers, its local lights' shadow mask,
// its roots as its GPU holds them against its CPU (`animatedCasterRoots.ts`), and how an image differs from the fresh
// lamp's — on the lamp, where a pose or the lamp's own drawing differs, and off it, where its shadow or its light does.
import type { Camera } from '../../../packages/sdk-core/src/world/camera/camera.ts'
import type { Box3 } from '../../../packages/sdk-core/src/world/math/box3.ts'
import type { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import { Ray } from '../../../packages/sdk-core/src/world/math/volumes.ts'
import { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { channelDifference } from '../../kit/device/differingPixels.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { masksOf } from '../shadows/shadowMasks.ts'
import { poseOf, type Pose } from './animatedCasterLamp.ts'
import { against, TOLERANCE } from './animatedCasterReading.ts'
import { rootsOf, type RootsRead } from './animatedCasterRoots.ts'

/** The runtime of the world opened last: its shadow masks and its roots are read as its view held. */
const runtime = keepWorldRuntime()

/** The local lights' shadow mask a world's last frame left (`../shadows/shadowMasks.ts`): `channels` words a texel, `width`
 *  texels a row, the top row first. */
export type MaskRead = {
  readonly width: number
  readonly locals: readonly number[]
  readonly channels: number
}

/** What the last frame of a world left on its GPU: its local lights' shadow mask and its roots (`RootsRead`). */
export type WorldState = { masks: MaskRead; roots: RootsRead | null }

/** A world read once its view held: its image (bottom row first, as `capture` gives it) of `width` pixels a row, the lamp's
 *  pose, its meshes' world matrices in the order its tree walks them, a byte a pixel set where a mesh's box meets the pixel's
 *  ray, the calls of `render` the hold took, and what its last frame left on its GPU (`WorldState`). */
export type WorldRead = WorldState & {
  image: Uint8Array
  width: number
  pose: Pose
  matrices: number[][]
  cover: Uint8Array
  settleCalls: number
}

/** What the last frame of the world opened last left on `device` (`WorldState`): its local lights' shadow mask
 *  (`masksOf`), none, of no size, where no lamp draws a local shadow (`shadowed` false: a cut of the room spot's shadow,
 *  `SceneCut.roomShadow`), and its roots. */
export async function stateOf(device: GPUDevice, shadowed: boolean): Promise<WorldState> {
  const masks = shadowed ? await masksOf(device, runtime()) : { width: 0, locals: [], channels: 0 }
  return { masks, roots: await rootsOf(device, runtime()) }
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
  state: WorldState,
): WorldRead {
  const meshes: { inverse: Matrix4; box: Box3 }[] = []
  const matrices: number[][] = []
  hero.traverse((node) => {
    if (!(node instanceof Mesh)) return
    matrices.push(Array.from(node.matrixWorld.elements))
    meshes.push({
      inverse: node.matrixWorld.clone().invert(),
      box: node.geometry.computeBoundingBox(),
    })
  })
  const cover = coverOf(meshes, camera, width, image.length / 4 / width)
  return { image, width, pose: poseOf(hero), matrices, cover, settleCalls, ...state }
}

/** `box` (min column, min row, max column, max row), none at first, grown to hold the pixel at column `x`, row `row`. */
function boxWith(box: number[] | null, x: number, row: number) {
  if (!box) return [x, row, x, row]
  box[0] = Math.min(box[0], x)
  box[1] = Math.min(box[1], row)
  box[2] = Math.max(box[2], x)
  box[3] = Math.max(box[3], row)
  return box
}

/** The texels whose words `read`'s local lights' mask holds apart from `reference`'s, and their box (column, row from the
 *  top): a shadow page that held the lamp where it was darkens or lights texels the fresh lamp's does not. None apart, an
 *  image that differs differs by what no shadow map holds. Masks of other sizes are all apart (`sized` false). */
export function masksApart(read: MaskRead, reference: MaskRead) {
  const { width, channels, locals } = read
  const sized =
    locals.length === reference.locals.length && channels === reference.channels && width > 0
  const found = { sized, texels: 0, box: null as number[] | null }
  if (!sized) return found
  for (let t = 0; t * channels < locals.length; t++) {
    let apart = false
    for (let c = 0; c < channels; c++)
      apart ||= locals[t * channels + c] !== reference.locals[t * channels + c]
    if (!apart) continue
    found.texels++
    found.box = boxWith(found.box, t % width, Math.floor(t / width))
  }
  return found
}

/** The words of the lamp's world matrices two reads hold apart, bit for bit. */
function matricesApart(a: WorldRead, b: WorldRead) {
  let apart = Math.abs(a.matrices.length - b.matrices.length) * 16
  a.matrices.forEach((m, k) =>
    m.forEach((v, j) => {
      if (k < b.matrices.length && !Object.is(v, b.matrices[k][j])) apart++
    }),
  )
  return apart
}

/** The pixels of `read`'s image more than `TOLERANCE` levels from `reference`'s in a channel (`against`): all of them,
 *  those either lamp covers, the others with their box (column, row from the bottom), and the greatest channel difference
 *  of the images. */
export function apartOnLamp(read: WorldRead, reference: WorldRead) {
  const { image, width } = read
  const found = {
    ...against(image, reference.image),
    onLamp: 0,
    offLamp: 0,
    offBox: null as number[] | null,
  }
  for (let i = 0; i < image.length; i += 4) {
    if (channelDifference(image, reference.image, i) <= TOLERANCE) continue
    const p = i / 4
    if (read.cover[p] || reference.cover[p]) {
      found.onLamp++
      continue
    }
    found.offLamp++
    found.offBox = boxWith(found.offBox, p % width, Math.floor(p / width))
  }
  return found
}

/** What a world's read prints of itself against the fresh one's, its roots as its GPU holds them included. */
export const atReadOf = (read: WorldRead, fresh: WorldRead) => ({
  pose: read.pose,
  matricesApart: matricesApart(read, fresh),
  covered: read.cover.reduce((n, c) => n + c, 0),
  settleCalls: read.settleCalls,
  roots: read.roots,
})
