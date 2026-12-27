// The engine side of the panes' meshes proof (`pane-meshes.gpu.ts`): a clear pane twelve metres down the view, a dark wall `gap` metres
// behind it, and a row of glowing slats hung above the image, 0.7 m in front of the pane, which alone shows them. Each case is drawn
// with the slats and without, held, and read; the pixels they change are their reflection. Y is up, a unit is a metre.
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import type { CameraPose } from '../../../packages/sdk-core/src/contracts/base.ts'
import { measurementSdk, proofCanvas } from '../../kit/device/renderHarness.ts'
import { listenToWorldDevices } from '../../kit/device/worldErrors.ts'
import {
  box,
  colour,
  generatedModel,
  quad,
  sceneSource,
  type Vec,
} from '../world/generatedShapes.ts'
import { settle } from '../world/proofWorld.ts'
import { inTurn } from '../../kit/turns.ts'

/** The size of the image. */
const SIZE: [number, number] = [960, 720]
/** The eye looks level down the view: the image's top edge passes 6.77 m high over the slats, under them. */
const POSE: CameraPose = {
  position: [0, 1.5, 0],
  target: [0, 1.5, -12],
  fov: 50,
  near: 0.1,
  far: 200,
}
const PANE_Z = -12
/** The slats: 10 cm wide and deep and 70 cm tall, 20 cm between two, the size of a voxel of the scene's field, which holds the row as one wall. */
const SLAT = { count: 13, side: 0.1, height: 0.7, pitch: 0.3, low: 6.9, near: -11.25 }
/** The left side of the slat `k`. */
const leftOf = (k: number) => (k - (SLAT.count - 1) / 2) * SLAT.pitch - SLAT.side / 2

/** An upright rectangle facing the eye at depth `z`, `half` metres to each side, from `low` to `high`. */
const upright = (half: number, low: number, high: number, z: number) =>
  quad(
    [
      [-half, low, z],
      [half, low, z],
      [half, high, z],
      [-half, high, z],
    ],
    [0, 0, 1],
  )

function manifestOf(gap: number, slats: boolean) {
  const row = Array.from({ length: SLAT.count }, (_, k) => {
    const low: Vec = [leftOf(k), SLAT.low, SLAT.near - SLAT.side]
    return box(low, [low[0] + SLAT.side, low[1] + SLAT.height, SLAT.near])
  })
  const shapes = [upright(8, 0, 9, PANE_Z - gap), upright(3, 5, 8, PANE_Z), ...(slats ? row : [])]
  const glass = {
    pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0 },
    extensions: { KHR_materials_transmission: { transmissionFactor: 1 } },
  }
  const glowing = colour([0.9, 0.9, 0.9], { emissiveFactor: [1, 1, 1] })
  return generatedModel(
    `pane-meshes-${gap}${slats ? '' : '-bare'}`,
    (directory) =>
      sceneSource(
        directory,
        shapes,
        shapes.map((_, mesh) => ({ name: ['wall', 'pane'][mesh] ?? `slat ${mesh}`, mesh })),
        shapes.map((_, mesh) => [colour([0.01, 0.01, 0.01]), glass][mesh] ?? glowing),
      ),
    { simplification: 'none', meshBuild: { distanceField: true } },
  )
}

/** What a case read: the green of each pixel, the top row first, whether the image held and the devices' errors. */
interface Drawn {
  green: Uint8Array
  held: boolean
  errors: string[]
}

async function draw(gap: number, slats: boolean): Promise<Drawn> {
  const sink = await listenToWorldDevices()
  const { openMeasuredWorld } = await measurementSdk()
  const canvas = proofCanvas('pane-meshes')
  const world = await openMeasuredWorld(canvas, {
    manifestUrl: manifestOf(gap, slats),
    scope: 'full',
    interactive: false,
    width: SIZE[0],
    height: SIZE[1],
    pixelRatio: 1,
    pixelError: 0,
    maxResidentPages: 100000,
    temporalAntialiasing: false,
    reflectionQuality: 'ultra',
    reflectionFrontLayer: true,
  })
  try {
    world.addLight(SUN)
    world.setPose(POSE)
    await world.awaitPages()
    const held = (await settle(world, POSE)) !== null
    const pixels = new Uint8Array(await world.capture())
    const [w, h] = SIZE
    const green = new Uint8Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) green[y * w + x] = pixels[((h - 1 - y) * w + x) * 4 + 1]!
    return { green, held, errors: sink.errors }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The mirror image of a point: it is turned about the pane's plane, seen from the eye, pixels from the top left. */
function mirrored(x: number, y: number, z: number): [number, number] {
  const depth = -(2 * PANE_Z - z),
    focal = SIZE[1] / 2 / Math.tan((POSE.fov! * DEG2RAD) / 2)
  return [SIZE[0] / 2 + (x / depth) * focal, SIZE[1] / 2 - ((y - POSE.position[1]) / depth) * focal]
}

/** What the pane of a case shows of the row: of the pixels the slats' near faces cover whole in the mirror, how many they light (`shown` of
 *  `covered`), and of those between two slats, two pixels off either at least, how many (`filled` of `between`). */
export interface PaneReading {
  gap: number
  covered: number
  shown: number
  between: number
  filled: number
  held: boolean
  errors: string[]
}

async function read(gap: number): Promise<PaneReading> {
  const [lit, bare] = await inTurn([true, false], (slats) => draw(gap, slats))
  const count = (left: number, right: number, top: number, bottom: number) => {
    let all = 0,
      changed = 0
    for (let y = Math.max(0, Math.ceil(top)); y + 1 <= bottom; y++)
      for (let x = Math.ceil(left); x + 1 <= right; x++) {
        const at = y * SIZE[0] + x
        all++
        if (lit!.green[at]! - bare!.green[at]! >= 16) changed++
      }
    return [all, changed] as const
  }
  let covered = 0,
    shown = 0,
    between = 0,
    filled = 0
  for (let k = 0; k < SLAT.count; k++) {
    const [left, top] = mirrored(leftOf(k), SLAT.low + SLAT.height, SLAT.near),
      [right, bottom] = mirrored(leftOf(k) + SLAT.side, SLAT.low, SLAT.near)
    const face = count(left, right, top, bottom)
    covered += face[0]
    shown += face[1]
    if (k + 1 === SLAT.count) continue
    // The slat's far side, seen from the eye, stands nearer the middle: the space is bounded by both faces.
    const [next] = mirrored(leftOf(k + 1), SLAT.low, SLAT.near),
      [nextFar] = mirrored(leftOf(k + 1), SLAT.low, SLAT.near - SLAT.side),
      [far] = mirrored(leftOf(k) + SLAT.side, SLAT.low, SLAT.near - SLAT.side)
    const space = count(Math.max(right, far) + 2, Math.min(next, nextFar) - 2, top, bottom)
    between += space[0]
    filled += space[1]
  }
  return {
    gap,
    covered,
    shown,
    between,
    filled,
    held: lit!.held && bare!.held,
    errors: [...lit!.errors, ...bare!.errors],
  }
}

/** The pane near its wall, then the one before a deep room. */
export const run = () => inTurn([0.4, 18], read)
