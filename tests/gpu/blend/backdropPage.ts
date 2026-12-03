// Page of the backdrop proof: the sky module's backdrop (`scene.sky = { backdrop: { map } }`), a
// picture of floats in four quarters drawn at infinity behind a box beside the eye and one a
// thousand kilometres away, turned, rewritten in place by rows, and lighting a matte box through the
// sky light. Generated scene: no file of the site.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { texture } from '../../../packages/sdk-browser/src/materials/live/index.ts'
import type { ModuleOption } from '../../../packages/sdk-core/src/modules/descriptor.ts'
import { imagesAfter, type Look, type Steps, type World } from '../world/appendProof.ts'

/** The picture's side: its first rows below the horizon, its first columns toward -x. */
const W = 32,
  H = 16
/** From the origin along -z: the picture's centre ahead, +x to the right, up above. */
const HORIZON: Look = { eye: [0, 0, 0], at: [0, 0, -1] }
/** The exposure the floats are seen at: light eight times white shows white. */
export const EXPOSURE = 1 / 8
/** The quarters' light, past white: below then above the horizon, toward -x then +x. */
export const QUARTERS = {
  lowLeft: [8, 4, 2],
  lowRight: [2, 8, 4],
  highLeft: [4, 2, 8],
  highRight: [8, 8, 2],
} as const
/** The light the upper rows are written with in place. */
export const REWRITTEN = [2, 4, 8] as const
/** The dome's picture where the backdrop's is refused: green bytes. */
export const BYTES_GREEN = new Uint8Array([40, 200, 60, 255])
/** The even pictures that light the matte box, seen at an exposure of one. */
export const GREEN = [0.1, 0.8, 0.2],
  MAGENTA = [0.8, 0.1, 0.7]

/** `pixels`' texels of rows `rows` and columns `columns` set to `rgb`, opaque. */
function paint(
  pixels: Float32Array,
  rgb: readonly number[],
  rows: [number, number],
  columns: [number, number],
) {
  for (let y = rows[0]; y < rows[1]; y++)
    for (let x = columns[0]; x < columns[1]; x++) pixels.set([...rgb, 1], (y * W + x) * 4)
}

/** The picture of the four quarters. */
function quarters() {
  const pixels = new Float32Array(W * H * 4)
  paint(pixels, QUARTERS.lowLeft, [0, H / 2], [0, W / 2])
  paint(pixels, QUARTERS.lowRight, [0, H / 2], [W / 2, W])
  paint(pixels, QUARTERS.highLeft, [H / 2, H], [0, W / 2])
  paint(pixels, QUARTERS.highRight, [H / 2, H], [W / 2, W])
  return pixels
}

/** Every other part of the sky off: the backdrop alone, or with the sky light `skyLight`. */
const alone = (backdrop: object, skyLight: ModuleOption | false = false): ModuleOption =>
  ({ atmosphere: false, sun: false, heightFog: false, clouds: false, skyLight, backdrop }) as never

/** An unlit box of `colour`, `size` a side, at `at`. */
function box(world: World, colour: number, size: number, at: readonly [number, number, number]) {
  const mesh = object.mesh(geometry.box(size, size, size), material.meshBasic({ color: colour }))
  mesh.position.set(...at)
  world.scene.add(mesh)
}

/** `steps` given in turn at the floats' exposure, seen along the horizon: the image after each. */
const heldAfter = (steps: Steps) => imagesAfter(steps, HORIZON, EXPOSURE)

/** The images: the backdrop behind a red box beside the eye and a blue one a thousand kilometres
 *  off, turned half a turn, its upper rows rewritten (`writeRows`), at half its light; then a grey matte box lit by
 *  the sky light of a green backdrop, of the same picture made magenta (`needsUpdate`), with no sky
 *  light, and of a green dome where the backdrop's picture is refused. */
export async function run() {
  const errors: string[] = []
  try {
    const pixels = quarters()
    const map = texture.data(pixels, W, H, 'rgba32f')
    const [plain, turned, rows, dimmed] = await heldAfter([
      (world) => {
        box(world, 0xff0000, 1, [2, 0, -5])
        box(world, 0x0000ff, 2e5, [-4e5, 0, -1e6])
        world.scene.sky = alone({ map })
      },
      (world) => void (world.scene.sky = alone({ map, rotation: 180 })),
      (world) => {
        paint(pixels, REWRITTEN, [H / 2, H], [0, W])
        map.writeRows(H / 2, H - 1)
        world.scene.sky = alone({ map })
      },
      (world) => void (world.scene.sky = alone({ map, intensity: 0.5 })),
    ])
    const even = new Float32Array(W * H * 4)
    const fill = (rgb: readonly number[]) => paint(even, rgb, [0, H], [0, W])
    fill(GREEN)
    const light = texture.data(even, W, H, 'rgba32f')
    const [green, magenta, dark, refused] = await heldAfter([
      (world) => {
        const matte = material.meshStandard({ color: 0x808080, roughness: 1, metalness: 0 })
        const lit = object.mesh(geometry.box(2, 2, 2), matte)
        lit.position.set(0, 0, -6)
        world.scene.add(lit)
        world.exposure = 1
        world.scene.sky = alone({ map: light }, { realTimeCapture: true })
      },
      () => {
        fill(MAGENTA)
        light.needsUpdate = true
      },
      (world) => void (world.scene.sky = alone({ map: light })),
      (world) => {
        // A picture of texels of another storage, refused: the light captures the sky it has, a
        // green dome of the sky material.
        const dome = object.mesh(
          geometry.sphere(1000, 32, 16),
          material.meshBasic({ sky: true, side: 'back', map: texture.data(BYTES_GREEN, 1, 1) }),
        )
        dome.castShadow = false
        world.scene.add(dome)
        const wrong = texture.data(new Uint8Array(W * H * 4), W, H, 'rgba32f')
        world.scene.sky = alone({ map: wrong }, { realTimeCapture: true })
      },
    ])
    return { images: { plain, turned, rows, dimmed, green, magenta, dark, refused }, errors }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  }
}
