// A still world whose sun's shadow maps keep no page from one frame to the next, on a real world
// runtime on Dawn: a floor and a box under a casting sun, drawn in a fresh world a case — the defaults
// (the witness), a box standing for a first-person one (`firstPersonWorldSpaceRepresentation`: the
// sun's first-person clipmap, drawn uncached on every frame), the prefiltered distant shadow, the
// sun's maps invalidated on every frame, the shadow cache off. Each must be held: such a map's draw
// is its own image's, no cause of the maps' settle (`VsmLightCache.keepsNothing`). The page reports,
// a case each, whether the view held within the proofs' settle budget, the images drawn before, why
// the last of them was drawn and the maps the frame planned.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'

/** The most frames a world is given to open its session: a frame drawn before draws nothing. */
const OPENING_FRAMES = 1200

/** The cases, by name: the settings a world opens with, and whether a box stands for a
 *  first-person one. */
export const CASES = {
  witness: { settings: {}, standIn: false },
  firstPerson: { settings: {}, standIn: true },
  prefilteredDistant: { settings: { shadowPrefilteredDistant: true }, standIn: false },
  sunForced: { settings: { shadowForceInvalidateDirectional: true }, standIn: false },
  cacheOff: { settings: { shadowCache: false }, standIn: false },
} as const
export type CaseName = keyof typeof CASES

/** What a case's world did: whether it held, the images it drew before, why the last was drawn,
 *  and the shadow maps of its last frame. */
export interface HoldReading {
  held: boolean
  drawn: number
  lastBecause: string | null
  maps: number | null
}

/** The device of the world's session, once the first frames have opened it. */
async function openedDevice(world: ReturnType<typeof createWorld>) {
  for (let i = 0; i < OPENING_FRAMES; i++) {
    world.render()
    await animationFrame()
    try {
      return sessionOf(world).gpuDevice
    } catch {
      /* not drawing yet */
    }
  }
  throw new Error(`the world drew nothing after ${OPENING_FRAMES} frames`)
}

/** The scene: a floor, a box on it and, with `standIn`, a second box standing for a first-person
 *  one, under a casting sun. */
function furnish(world: ReturnType<typeof createWorld>, standIn: boolean) {
  world.exposure = 1
  world.scene.background = math.color('#15171d')
  const floor = object.mesh(geometry.box(12, 0.2, 8), material.meshStandard({ color: '#c9bba5' }))
  floor.position.set(0, -0.1, 0)
  const block = object.mesh(
    geometry.box(1.2, 1.2, 1.2),
    material.meshStandard({ color: '#a8784c' }),
  )
  block.position.set(-1, 0.6, 0)
  world.scene.add(floor, block)
  if (standIn) {
    const arms = object.mesh(
      geometry.box(0.6, 0.6, 0.6),
      material.meshStandard({ color: '#7d8c6a' }),
    )
    arms.position.set(1.5, 1.2, 1)
    arms.firstPersonWorldSpaceRepresentation = true
    world.scene.add(arms)
  }
  world.scene.add(
    light.directional({ intensity: 3, position: [4, 9, 6], castShadow: true }),
    light.hemisphere({ color: '#8aa4ff', groundColor: '#3b2c22', intensity: 0.5 }),
  )
  world.camera.position.set(1.5, 4.2, 7.5)
  world.camera.lookAt(0, 0.3, 0)
  world.camera.updateMatrixWorld(true)
}

/** One case in a fresh world, drawn until its view holds or the proofs' settle budget is spent. */
async function holdOf(name: CaseName): Promise<HoldReading> {
  const { settings, standIn } = CASES[name]
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'width:320px;height:180px;display:block'
  document.body.append(canvas)
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
    exposureMethod: 'manual',
    exposureApplyPhysicalCamera: false,
    freezeTemporalSequences: true,
    ...settings,
  } as Parameters<typeof createWorld>[1])
  try {
    await world.ready
    furnish(world, standIn)
    let drawn = 0,
      lastBecause: string | null = null,
      maps: number | null = null
    const holding = await settleBy(await openedDevice(world), () => {
      world.render()
      const metrics = lastFrameOf(world)
      // A held frame plans no map: the maps are the last drawn image's.
      if (metrics && !metrics.frameHeld) {
        drawn++
        lastBecause = metrics.drawnBecause ?? null
        maps = metrics.shadowVsmMaps ?? maps
      }
      return metrics
    })
    return { held: holding !== null, drawn, lastBecause, maps }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** Every case, one world after the other. */
export async function run() {
  const readings = {} as Record<CaseName, HoldReading>
  for (const name of Object.keys(CASES) as CaseName[]) readings[name] = await holdOf(name)
  return readings
}
