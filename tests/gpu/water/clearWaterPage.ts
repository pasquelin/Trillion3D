// Page of the proof of clear water (`clear-water.gpu.ts`): an unlit bed seen dry, then through 50 cm of still water that
// neither absorbs nor scatters, for each downsample of the copy of the scene the water reads: a bar's straight edges seen
// straight down, and pebbles seen from 45° above, where the water's normal leans in the view and its refraction bends.
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { inTurn } from '../../kit/turns.ts'
import { frame, type World } from '../world/appendProof.ts'
import {
  BAR,
  BED,
  CANVAS,
  CASES,
  DEPTH,
  DRY,
  PALE,
  PEBBLE,
  PEBBLES,
  type ClearWaterCase,
  type Scene,
} from './clearWaterCases.ts'
import { flat, shown, waterMaterial } from './waterTargetSizePage.ts'

/** An unlit paint of the linear light `color`. */
const paint = (color: readonly [number, number, number]) => material.meshBasic({ color })

/** The bed of each scene, and what lies on it. */
const BEDS: Record<Scene, () => ReturnType<typeof flat>[]> = {
  edges: () => {
    const middle = BAR.at + BAR.thick / 2
    return [
      flat(80, 80, [0, 0, 0], paint(PALE)),
      flat(BAR.thick, 80, [middle, 0.01, 0], paint(BAR.color)),
      flat(80, BAR.thick, [0, 0.01, middle], paint(BAR.color)),
    ]
  },
  pebbles: () => [
    flat(80, 80, [0, 0, 0], paint(BED)),
    ...PEBBLES.map(({ color, at }) => flat(PEBBLE, PEBBLE, at, paint(color))),
  ],
}

/** Draws `scene` until its image is held, under water copied at 1/`factor` where one is given. */
async function draw(world: World, scene: Scene, factor?: number) {
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 0] }))
  for (const laid of BEDS[scene]()) world.scene.add(laid)
  if (factor) {
    world.thinWater = { thinWaterReflection: 'disabled', thinWaterRefractionDownsample: factor }
    world.scene.add(flat(40, 40, [0, DEPTH, 0], waterMaterial([0, 0, 0])))
  }
  if (scene === 'edges') world.camera.up.set(0, 0, -1)
  await frame(world, { eye: scene === 'edges' ? [0, 4, 0] : [0, 4, 4], at: [0, 0, 0] })
}

/** The dry scenes, then the cases, one world each. */
export async function run() {
  const watch = watchDevices(() => false)
  const show = ({ scene, scale, factor }: Omit<ClearWaterCase, 'factor'> & { factor?: 1 | 2 }) =>
    shown(
      `${scene} at ${scale}${factor ? `, copied at 1/${factor}` : ', dry'}`,
      CANVAS,
      scale,
      watch,
      (world) => draw(world, scene, factor),
    )
  return { dry: await inTurn(DRY, show), wet: await inTurn(CASES, show) }
}
