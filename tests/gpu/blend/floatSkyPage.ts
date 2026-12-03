// Page of the float sky proof: a dome worn with the sky material the editor's image editor makes,
// `material.meshBasic({ sky: true, map: texture.data(floats, w, h, 'rgba32f') })`, its floats past
// white, rewritten in place by rows (`writeRows`) and whole (`needsUpdate`), seen at an exposure of
// an eighth, then under the film curve. Generated scene: no file of the site.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import type { Texture } from '../../../packages/sdk-core/src/world/texture/texture.ts'
import { texture } from '../../../packages/sdk-browser/src/materials/live/index.ts'
import { imagesAfter, type Look, type Steps, type World } from '../world/appendProof.ts'

/** The picture's side, and the rows its first half ends at. */
const W = 32,
  H = 16,
  HALF = H / 2
/** From the dome's centre along +x: half the image sees the picture's first rows, half its last. */
const HORIZON: Look = { eye: [0, 0, 0], at: [1, 0, 0] }
/** The exposure the floats are seen at: light eight times white shows white. */
export const EXPOSURE = 1 / 8
/** Light past white, every channel above one but in the tone curve's run. */
export const LIGHT = { warm: [8, 4, 2], green: [2, 8, 4], blue: [4, 2, 8] } as const

/** Rows `from` to `to` (not included) of `pixels`, four channels a texel, set to `rgb`, opaque. */
function paint(pixels: Float32Array | Uint8Array, rgb: readonly number[], from = 0, to = H) {
  const opaque = pixels instanceof Uint8Array ? 255 : 1
  for (let i = from * W; i < to * W; i++) pixels.set([...rgb, opaque], i * 4)
}

/** A picture of floats of `rgb` all over. */
function floatsOf(rgb: readonly number[]) {
  const pixels = new Float32Array(W * H * 4)
  paint(pixels, rgb)
  return pixels
}

/** A dome around the origin worn with the sky material, of `map` where given: behind every surface. */
function dome(world: World, map?: Texture) {
  const sky = material.meshBasic({ sky: true, side: 'back', ...(map && { map }) })
  const mesh = object.mesh(geometry.sphere(100000, 32, 16), sky)
  mesh.castShadow = false
  world.scene.add(mesh)
  return sky
}

/** `steps` given in turn at the floats' exposure, seen along the horizon: the image after each. */
const heldAfter = (steps: Steps) => imagesAfter(steps, HORIZON, EXPOSURE)

/** The images at each step: the floats as the editor's call gives them, the first rows rewritten
 *  (`writeRows`) twice — the second time beside rows changed and not said —, the whole rewritten
 *  (`needsUpdate`), then under the film curve and without it; and a sky material made without a
 *  map, worn with bytes, then with floats, as the editor's dome wears its picture. */
export async function run() {
  const errors: string[] = []
  try {
    const floats = floatsOf(LIGHT.warm)
    const map = texture.data(floats, W, H, 'rgba32f')
    const [given, rows, region, whole, curved, uncurved] = await heldAfter([
      (world) => void dome(world, map),
      () => {
        paint(floats, LIGHT.green, 0, HALF)
        map.writeRows(0, HALF - 1)
      },
      () => {
        // The rows said go up alone: the last ones, changed in memory, are not said.
        paint(floats, LIGHT.blue, 0, HALF)
        paint(floats, LIGHT.green, HALF, H)
        map.writeRows(0, HALF - 1)
      },
      () => void (map.needsUpdate = true),
      (world) => {
        // Sixteen times white, and white: the curve tells them apart, a clip before it would not.
        paint(floats, [16, 16, 16], 0, HALF)
        paint(floats, [1, 1, 1], HALF, H)
        map.needsUpdate = true
        world.exposure = 1
        world.toneMapping = 'filmic'
      },
      (world) => void (world.toneMapping = 'none'),
    ])
    let worn: ReturnType<typeof dome> | undefined
    const white = new Uint8Array(W * H * 4).fill(255)
    const [wornBytes, wornFloats] = await heldAfter([
      (world) => void ((worn = dome(world)).map = texture.data(white, W, H)),
      () => void (worn!.map = texture.data(floatsOf(LIGHT.warm), W, H, 'rgba32f')),
    ])
    const images = { given, rows, region, whole, curved, uncurved, wornBytes, wornFloats }
    return { images, errors }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  }
}
