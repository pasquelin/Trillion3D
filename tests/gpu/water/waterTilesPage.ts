// Page of the proof of the water's tiles (`water-tiles.gpu.ts`): each case's water over a bed of stripes that a read out of place
// would move, drawn with its passes over the tiles alone, then over whole copies of the scene, by turns.
import { camera } from '../../../packages/sdk-core/src/world/camera/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { recordPassLabels } from '../../kit/device/deviceProof.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { onGrantedDevices } from '../../kit/device/grantedDevices.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { inTurn } from '../../kit/turns.ts'
import { HELD_LIGHT, type World } from '../world/appendProof.ts'
import {
  WATER_COPY_PASS,
  WATER_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import {
  CANVAS,
  CASES,
  DEPTH,
  FIELD,
  SKIES,
  type Block,
  type TilesCase,
} from './waterTilesCases.ts'
import { rested } from './thinWaterCostPage.ts'
import { flat, shown } from './waterTargetSizePage.ts'

const block = ({ size, at, color }: Block) => {
  const mesh = object.mesh(geometry.box(...size), material.meshBasic({ color }))
  mesh.position.set(...at)
  return mesh
}

/** Water of index 1.33 that scatters and absorbs a little of every colour. */
function water(rough = 0.05) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0, 0, 0))
  g.output('opacity', g.constant(0))
  g.output('scatteringCoefficients', g.constant(0.0005, 0.001, 0.0015))
  g.output('absorptionCoefficients', g.constant(0.004, 0.002, 0.001))
  g.output('roughness', g.constant(rough))
  g.output('refraction', g.constant(1.33))
  return material.meshStandard({ graph: g })
}

/** How far the stripes go down into the bed. Slabs of their visible 2 to 3 cm alone leave the surface atlas asking for captures that never come. */
const SUNK = 0.6

/** Stripes of the bed, across one way then the other. */
const stripes = () =>
  Array.from({ length: 48 }, (_, i) => {
    const at = (i % 24) * 0.5 - 6,
      shade = 0.15 + 0.7 * ((i * 7) % 11) * 0.09
    return i < 24
      ? block({
          size: [0.16, 0.04 + SUNK, 14],
          at: [at, -DEPTH - SUNK / 2, 0],
          color: [shade, 0.5, 0.2],
        })
      : block({
          size: [14, 0.06 + SUNK, 0.16],
          at: [0, -DEPTH - SUNK / 2, at],
          color: [0.2, shade, 0.6],
        })
  })

function build(world: World, kase: TilesCase) {
  // Where it looks from first: a camera left at the surface would have the scene copied whole.
  world.camera = camera.perspective({ fov: FIELD })
  world.camera.position.set(...kase.eye)
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 2] }))
  const side = kase.bed ?? 60
  world.scene.add(flat(side, side, [0, -DEPTH, 0], material.meshBasic({ color: [0.3, 0.28, 0.2] })))
  if (kase.bed === undefined) for (const mesh of stripes()) world.scene.add(mesh)
  if (kase.sky) world.scene.sky = { sun: { intensity: 4 }, clouds: false, ...SKIES[kase.sky] }
  for (const standing of kase.blocks ?? []) world.scene.add(block(standing))
  for (const { size, at, rough } of kase.waters) world.scene.add(flat(...size, at, water(rough)))
}

const recorded: ReturnType<typeof recordPassLabels>[] = []
const passesOf = (label: string) =>
  recorded.reduce((sum, { counts }) => sum + (counts.get(`render ${label}`) ?? 0), 0)

/** What a world shows once held, and how many passes copied or laid the water's scene for each that shaded the water. */
export interface Picture {
  pixels: number[]
  copies: number
}

/** The picture `world` shows of `kase` over the tiles alone (`tiled`) or over whole copies. */
async function picture(world: World, kase: TilesCase, tiled: boolean): Promise<Picture> {
  world.thinWater = {
    ...kase.settings,
    thinWaterReflectionTemporal: false,
    thinWaterTiledSceneColorCopy: tiled,
  }
  const [copied, shaded] = [passesOf(WATER_COPY_PASS), passesOf(WATER_PASS)]
  await rested(world, { eye: [...kase.eye], at: [...kase.at] })
  return {
    pixels: [...(await canvasImage(world))],
    copies: (passesOf(WATER_COPY_PASS) - copied) / (passesOf(WATER_PASS) - shaded),
  }
}

/** Each case in a world of its own, its sequences frozen and no light gathered over the images: over its tiles, then
 *  over whole copies, by turns; the first picture lets the world settle. */
export async function run() {
  const watch = watchDevices(() => false)
  onGrantedDevices((device) => void recorded.push(recordPassLabels(device)))
  return {
    cases: await inTurn(Object.entries(CASES), async ([name, kase]) => {
      let pictures: Picture[] = []
      const settings = {
        ...HELD_LIGHT,
        bounce: false,
        ...(kase.reflected && { reflectionQuality: 'ultra' as const }),
      }
      const world = await shown(
        name,
        CANVAS,
        1,
        watch,
        async (world) => {
          build(world, kase)
          pictures = await inTurn([true, false, true, false, true], (tiled) =>
            picture(world, kase, tiled),
          )
        },
        settings,
      )
      return { ...world, pictures }
    }),
  }
}
