// Page of the proof of what stands in clear water or before it (`water-outline.gpu.ts`): plates that face the eye over a dark bed under
// half a metre of still water, drawn at half the display's side, then at the display's own. The rock comes out of the water, the others
// stand before it: a board, and a layer of each paint (`Paint`). Each leans a few degrees in the image, so its sides cross the pixels at
// every share. The bed is plain, then striped: over the plain one the band along each side shows how far the outline lies from the
// full-size one; over the striped one, how many places alternate beside it and within it.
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
import { CANVAS, EYE, FOV, LOOK_DOWN, PLATES, type Bed, type Paint } from './waterOutlineCases.ts'
import { flat, shown, waterMaterial } from './waterTargetSizePage.ts'

const DEPTH = 0.5
/** The images drawn once the first one shows the scene: the plates and the programs land, then the history fills. */
const IMAGES = 240
/** How long a busy machine has to open a world. */
const OPENS_WITHIN_MS = 240_000
/** The stripes of the bed: how many, how far apart and how wide, metres. */
const STRIPES = { count: 90, apart: 0.041, wide: 0.017 } as const

const paint = (color: readonly [number, number, number], as: Paint = 'opaque') =>
  as === 'glass'
    ? material.meshPhysical({ color, metalness: 0, roughness: 0, transmission: 1, ior: 1 })
    : material.meshBasic({
        color,
        ...(as !== 'opaque' && {
          transparent: true,
          opacity: as === 'normal' ? 0.5 : 1,
          blending: as,
        }),
      })
const grey = (shade: number) => paint([shade, shade, shade])

/** Lays the bed, the water and the plates in `world`, and stands the eye. */
function laid(world: World, bed: Bed) {
  world.temporalAntialiasing = true
  world.loadingDisplay = { loadingDither: false }
  world.thinWater = { thinWaterReflection: 'disabled' }
  world.scene.add(light.directional({ intensity: 2, position: [6, 6, 0] }))
  world.scene.add(flat(12, 12, [0, 0, 0], grey(0.2)))
  if (bed === 'striped')
    for (let i = 0; i < STRIPES.count; i++) {
      const x = (i - STRIPES.count / 2) * STRIPES.apart
      const stripe = flat(STRIPES.wide, 6, [x, 0.005, 0], grey(0.6))
      stripe.rotation.z = 0.4
      world.scene.add(stripe)
    }
  world.scene.add(flat(10, 10, [0, DEPTH, 0], waterMaterial([0, 0, 0], 1.33)))
  const [down, ahead] = [Math.sin(LOOK_DOWN), Math.cos(LOOK_DOWN)]
  for (const { away, at, side, lean, color, paint: as } of PLATES) {
    const plate = object.mesh(geometry.plane(side, side), paint(color, as))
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
  const worlds = [
    { bed: 'plain', scale: 0.5 },
    { bed: 'plain', scale: 1 },
    { bed: 'striped', scale: 0.5 },
  ] as const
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
