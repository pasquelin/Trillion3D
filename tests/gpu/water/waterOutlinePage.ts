// Page of the proof of what stands in clear water or before it (`water-outline.gpu.ts`): three pale plates that face the eye over a dark bed
// under half a metre of still water, drawn at half the display's side, then at the display's own. The rock comes out of the water, the board
// and the pane stand before it, the pane half transparent. Each leans a few degrees in the image, so its sides cross the pixels at every
// share. The bed is plain, then striped: over the plain one the band along each side shows how far the outline lies from the full-size
// one; over the striped one, how many places alternate beside it.
import { camera } from '../../../packages/sdk-core/src/world/camera/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { inTurn } from '../../kit/turns.ts'
import type { World } from '../world/appendProof.ts'
import { CANVAS, EYE, FOV, LOOK_DOWN, PLATES, type Bed } from './waterOutlineCases.ts'
import { flat, shown, waterMaterial } from './waterTargetSizePage.ts'

const DEPTH = 0.5
/** The images drawn once the first one shows the scene: the plates and the programs land, then the history fills. */
const IMAGES = 240
/** How long a busy machine has to open a world. */
const OPENS_WITHIN_MS = 240_000
/** The stripes of the bed: how many, how far apart and how wide, metres. */
const STRIPES = { count: 90, apart: 0.041, wide: 0.017 } as const

const paint = (shade: number, opacity = 1) =>
  material.meshBasic({
    color: [shade, shade, shade],
    ...(opacity < 1 && { transparent: true, opacity }),
  })

/** Lays the bed, the water and the plates in `world`, and stands the eye. */
function laid(world: World, bed: Bed) {
  world.temporalAntialiasing = true
  world.loadingDisplay = { loadingDither: false }
  world.thinWater = { thinWaterReflection: 'disabled' }
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 0] }))
  world.scene.add(flat(12, 12, [0, 0, 0], paint(0.08)))
  if (bed === 'striped')
    for (let i = 0; i < STRIPES.count; i++) {
      const x = (i - STRIPES.count / 2) * STRIPES.apart
      const stripe = flat(STRIPES.wide, 6, [x, 0.005, 0], paint(0.3))
      stripe.rotation.z = 0.4
      world.scene.add(stripe)
    }
  world.scene.add(flat(10, 10, [0, DEPTH, 0], waterMaterial([0, 0, 0], 1.33)))
  const [down, ahead] = [Math.sin(LOOK_DOWN), Math.cos(LOOK_DOWN)]
  for (const { away, at, side, lean, shade, opacity } of PLATES) {
    const plate = object.mesh(geometry.plane(side, side), paint(shade, opacity))
    plate.position.set(
      at[0],
      EYE[1] - away * down + at[1] * ahead,
      EYE[2] - away * ahead - at[1] * down,
    )
    plate.rotation.set(-LOOK_DOWN, 0, lean)
    world.scene.add(plate)
  }
  world.camera = camera.perspective({ fov: FOV })
  world.camera.position.set(...EYE)
  world.camera.lookAt(0, 0, 0)
}

export async function run() {
  const watch = watchDevices(() => false)
  const worlds = (['plain', 'striped'] as const).flatMap((bed) =>
    [0.5, 1].map((scale) => ({ bed, scale })),
  )
  return {
    images: await inTurn(worlds, async ({ bed, scale }) => {
      const told = await shown(bed, CANVAS, scale, watch, async (world) => {
        laid(world, bed)
        const refused = performance.now() + OPENS_WITHIN_MS
        for (let n = 0; n < IMAGES; n += lastFrameOf(world)?.residentPages ? 1 : 0) {
          if (!n && performance.now() > refused) throw new Error('the world never opened')
          await compiledFrame(lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
          world.render()
        }
      })
      return { ...told, bed, scale }
    }),
  }
}
