// Page of the proof of water before the sky (`water-before-sky.gpu.ts`): an empty scene with a sky, then one water in it, under each
// air (`skyWaterCases.ts`), and the same water over a floor as the witness.
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { inTurn } from '../../kit/turns.ts'
import { flatWorld, imageOf, type World } from '../world/appendProof.ts'
import { settleBy } from '../world/proofWorld.ts'
import { AIRS, CANVAS, LAYER, LOOK, WATERS } from './skyWaterCases.ts'
import { flat, waterMaterial } from './waterTargetSizePage.ts'

type Air = keyof typeof AIRS
type Water = (typeof WATERS)[number] | 'upright'

/** Water that absorbs, under the layer of `skyWaterCases.ts` where `layered`. */
function absorbing(layered: boolean) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(...LAYER))
  g.output('opacity', g.constant(layered ? 0.5 : 0))
  g.output('scatteringCoefficients', g.constant(0.002, 0.004, 0.004))
  g.output('absorptionCoefficients', g.constant(0.01, 0.003, 0.002))
  g.output('roughness', g.constant(0.05))
  return material.meshStandard({ graph: g })
}

function build(world: World, air: Air, water: Water, floor: boolean) {
  world.exposure = 1
  world.scene.sky = { sun: { intensity: 4 }, ...AIRS[air] }
  if (air === 'marchedHaze') world.skyQuality = { aerialFastOnOpaque: false }
  const grey = () => material.meshBasic({ color: 0x808080 })
  if (floor) world.scene.add(flat(60, 60, [0, -1, 0], grey()))
  // An image with no opaque surface at all draws no cloud: one tile, beside the patches read.
  else if (air === 'clouds') world.scene.add(flat(1, 1, [-4, 1, 6], grey()))
  if (water === 'none') return
  const clear = water === 'clear' || water === 'upright'
  if (clear) world.thinWater = { thinWaterReflection: 'disabled' }
  const paint = clear ? waterMaterial([0, 0, 0], 1) : absorbing(water === 'layer')
  const mesh = flat(20, 20, [0, water === 'upright' ? 12 : 0, 0], paint)
  if (water === 'upright') mesh.rotation.x = 0
  world.scene.add(mesh)
}

/** The image of the world, held or — the clouds go on gathering — once enough of its images are drawn. */
async function show([air, water, floor = false]: readonly [Air, Water, boolean?]) {
  const { world, canvas, ready } = flatWorld('#000000', { freezeTemporalSequences: true }, CANVAS)
  try {
    await ready
    build(world, air, water, floor)
    await world.awaitPages()
    world.camera.position.set(LOOK.eye[0]!, LOOK.eye[1]!, LOOK.eye[2]!)
    world.camera.lookAt(LOOK.at[0]!, LOOK.at[1]!, LOOK.at[2]!)
    world.camera.updateMatrixWorld(true)
    const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    // Over again: the sky's code and programs land between two images, the clouds' last (`landSky`).
    for (let round = 0; round < (air === 'clouds' ? 20 : 3); round++) {
      await settleBy(device, () => {
        world.render()
        return lastFrameOf(world)
      })
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return { name: `${air}-${water}${floor ? '-floor' : ''}`, image: await imageOf(world) }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

export async function run() {
  const watch = watchDevices(() => false)
  const airs = Object.keys(AIRS) as Air[]
  const cases = airs.flatMap((air) => WATERS.map((water) => [air, water] as const))
  const shown = await inTurn(
    [
      ...cases,
      ['sky', 'upright'] as const,
      ...WATERS.map((water) => ['sky', water, true] as const),
      ['marchedHaze', 'none', true] as const,
      ['marchedHaze', 'pure', true] as const,
    ],
    show,
  )
  return { shown, errors: watch.take().errors }
}
