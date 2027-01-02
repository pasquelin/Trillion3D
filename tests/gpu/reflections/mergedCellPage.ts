// The engine side of the merged cell's mirror proof (`merged-cell.gpu.ts`): a mirror on the ground under an eye that looks down at it,
// and a glowing red tower 400 metres away, over the image and past its own files' loading range, so the cut draws the merged cell in its
// place and the mirror alone can show it. Y is up, a unit is a metre.
import { writeFileSync } from 'node:fs'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { slabCut } from '../../../packages/math/src/geometry/slab.ts'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import type { CameraPose } from '../../../packages/sdk-core/src/contracts/base.ts'
import { measurementSdk, proofCanvas } from '../../kit/device/renderHarness.ts'
import { listenToWorldDevices } from '../../kit/device/worldErrors.ts'
import { box, colour, generatedModel, quad, sceneSource } from '../world/generatedShapes.ts'
import { FIXED_EXPOSURE } from '../frame/facingWorld.ts'
import { settle } from '../world/proofWorld.ts'
import { inTurn } from '../../kit/turns.ts'

/** The size of the image. */
const SIZE: [number, number] = [640, 480]
/** The eye looks down by `PITCH`: the image's top edge lies 15° under the horizon, so no pixel sees the tower itself. */
const PITCH = 35 * DEG2RAD,
  FOV = 40
const EYE = [32, 10, 0] as const
const POSE: CameraPose = {
  position: [...EYE],
  target: [EYE[0], EYE[1] - Math.sin(PITCH), EYE[2] - Math.cos(PITCH)],
  fov: FOV,
  near: 0.1,
  far: 4000,
}
/** The mirror and the tower, each within one cell of the grid (64 metres a side): the tower's cells load within 128 metres. */
const MIRROR = { left: 4, right: 60, near: -4, far: -60 }
const TOWER = { low: [4, 0, -444], high: [60, 200, -388], storeys: 4 } as const

/** One merged level over the grid's cells, drawn as far as the eye sees. */
const manifestOf = (allowDistanceField?: false) =>
  generatedModel(
    `merged-cell-${allowDistanceField ?? 'default'}`,
    (directory) => {
      const floor = quad(
        [
          [MIRROR.left, 0, MIRROR.near],
          [MIRROR.right, 0, MIRROR.near],
          [MIRROR.right, 0, MIRROR.far],
          [MIRROR.left, 0, MIRROR.far],
        ],
        [0, 1, 0],
      )
      const { low, high, storeys } = TOWER,
        storey = (high[1] - low[1]) / storeys
      const blocks = Array.from({ length: storeys }, (_, k) =>
        box([low[0], k * storey, low[2]], [high[0], (k + 1) * storey, high[2]]),
      )
      const polished = {
        pbrMetallicRoughness: {
          ...{ baseColorFactor: [1, 1, 1, 1], metallicFactor: 1, roughnessFactor: 0 },
        },
      }
      const glowing = colour([0.9, 0.05, 0.05], { emissiveFactor: [1, 0, 0] })
      sceneSource(
        directory,
        [floor, ...blocks],
        [floor, ...blocks].map((_, mesh) => ({ name: mesh ? `storey ${mesh}` : 'mirror', mesh })),
        [polished, ...blocks.map(() => glowing)],
      )
    },
    {
      simplification: 'none',
      partitionGrid: { cellSize: 64, loadingRange: 128 },
      hlod: {
        layers: [
          {
            ...{ name: 'far', builder: 'merge', cellSize: 128, loadingRange: 4000 },
            ...{ lodSelection: 'lowest', mergeMaterials: false },
            ...(allowDistanceField === undefined ? {} : { allowDistanceField }),
          },
        ],
        default: 'far',
      },
    },
  )

/** Whether the mirror shows, at the pixel (`x`, `y`) from the top left, the tower grown by `grown` metres: the view's ray meets the tower's
 *  image under the ground. */
function shows(x: number, y: number, grown: number) {
  const reach = Math.tan((FOV * DEG2RAD) / 2),
    right = ((2 * (x + 0.5)) / SIZE[0] - 1) * reach * (SIZE[0] / SIZE[1]),
    up = (1 - (2 * (y + 0.5)) / SIZE[1]) * reach
  const ray = [
    right,
    up * Math.cos(PITCH) - Math.sin(PITCH),
    -up * Math.sin(PITCH) - Math.cos(PITCH),
  ]
  const { low, high } = TOWER
  return slabCut(
    Float64Array.of(0, Infinity),
    ...([[low[0] - grown, -high[1] - grown, low[2] - grown], 0] as const),
    ...([[high[0] + grown, grown - low[1], high[2] + grown], 0] as const),
    ...([EYE, ray] as const),
  )
}

/** What the mirror shows, the merged level at its default field or refusing one: of the pixels well inside the tower's image, how many are its
 *  red (`shown` of `inside`), of those well out of it how many are (`stray` of `outside`). */
export interface MergedCellReading {
  field: 'default' | 'refused'
  inside: number
  shown: number
  outside: number
  stray: number
  held: boolean
  errors: string[]
}

/** How far from the edges of the tower's image a pixel is judged, metres at the tower: two voxels of the scene's field there. */
const MARGIN = 14

async function read(field: MergedCellReading['field']): Promise<MergedCellReading> {
  const sink = await listenToWorldDevices()
  const { openMeasuredWorld } = await measurementSdk()
  const canvas = proofCanvas('merged-cell')
  const world = await openMeasuredWorld(canvas, {
    manifestUrl: manifestOf(field === 'refused' ? false : undefined),
    scope: 'full',
    interactive: false,
    width: SIZE[0],
    height: SIZE[1],
    pixelRatio: 1,
    pixelError: 0,
    maxResidentPages: 100000,
    temporalAntialiasing: false,
    ...FIXED_EXPOSURE,
  })
  try {
    world.addLight(SUN)
    world.setPose(POSE)
    await world.awaitPages()
    const held = (await settle(world, POSE)) !== null
    const pixels = new Uint8Array(await world.capture())
    const [w, h] = SIZE
    if (process.env.TRILLION3D_DUMP)
      writeFileSync(
        `${process.env.TRILLION3D_DUMP}-merged-cell-${field}.png`,
        encodePng(w, h, pixels, true),
      )
    const read = { inside: 0, shown: 0, outside: 0, stray: 0 }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const at = ((h - 1 - y) * w + x) * 4,
          red = pixels[at]! >= 64 && pixels[at]! >= 2 * pixels[at + 2]!
        if (shows(x, y, -MARGIN)) {
          read.inside++
          read.shown += Number(red)
        } else if (!shows(x, y, MARGIN)) {
          read.outside++
          read.stray += Number(red)
        }
      }
    return { field, ...read, held, errors: sink.errors }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

export const run = () => inTurn(['default', 'refused'] as const, read)
