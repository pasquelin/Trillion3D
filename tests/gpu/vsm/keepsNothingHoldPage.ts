// A still world whose shadow maps draw on without anything moving, on a real world runtime on Dawn,
// drawn in a fresh world a case. Under a casting sun, a floor and a box: the defaults (the witness), a
// box standing for a first-person one (`firstPersonWorldSpaceRepresentation`: the sun's first-person
// clipmap, drawn uncached on every frame), the prefiltered distant shadow, the sun's maps invalidated
// on every frame, the shadow cache off — such a map's draw is its own image's, no cause of the maps'
// settle (`VsmLightCache.keepsNothing`). Under a distant spot (`shadowDistantLightMode` 2: its map one
// page, drawn again on its turn in a schedule): a still world's turn draws nothing (`distantWorld.ts`),
// and so it does where a second view is drawn in turn with the main one, each read against its own
// last plan. Each must be held. The page reports, a case each, whether the view held within the proofs' settle
// budget, the images drawn before, why the last of them was drawn and the maps the frame planned;
// then the spot's world once its box moved, against a fresh world of the box where it moved to.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'

/** The most frames a world is given to open its session: a frame drawn before draws nothing. */
const OPENING_FRAMES = 1200

/** The settings of the distant spot's worlds: its map one page, its shadow hard — one ray from one
 *  point, its mask not denoised — and nothing that keeps a history of its own beside the shadow (the
 *  bounce, the occlusion, the screen probes, the reflections, the contact shadows), so that two
 *  worlds of one pose draw one image. */
const DISTANT = {
  shadowDistantLightMode: 2,
  shadowDenoise: false,
  shadowSmrtTexelDitherScaleLocal: 0,
  shadowRayCountLocal: 1,
  bounce: false,
  ambientOcclusionIntensity: 0,
  screenProbes: false,
  reflectionQuality: 'off',
  contactShadowLength: 0,
}

/** The cases, by name: the settings a world opens with, its light (`sun`, `spot`), and whether a box
 *  stands for a first-person one. */
export const CASES = {
  witness: { settings: {}, lamp: 'sun', standIn: false },
  firstPerson: { settings: {}, lamp: 'sun', standIn: true },
  prefilteredDistant: { settings: { shadowPrefilteredDistant: true }, lamp: 'sun', standIn: false },
  sunForced: { settings: { shadowForceInvalidateDirectional: true }, lamp: 'sun', standIn: false },
  cacheOff: { settings: { shadowCache: false }, lamp: 'sun', standIn: false },
  distantSpot: { settings: DISTANT, lamp: 'spot', standIn: false },
  distantTwoViews: { settings: DISTANT, lamp: 'spot', standIn: false },
} as const
export type CaseName = keyof typeof CASES
type World = ReturnType<typeof createWorld>

/** What a case's world did: whether it held, the images it drew before, why the last was drawn,
 *  the shadow maps of its last frame, and, with a view beside, the images that view drew. */
export interface HoldReading {
  held: boolean
  drawn: number
  lastBecause: string | null
  maps: number | null
  sideImages?: number
}

/** The device of the world's session, once the first frames have opened it. */
async function openedDevice(world: World) {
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

/** The scene: a floor, a box on it at `x` and, with `standIn`, a second box standing for a
 *  first-person one, under a casting sun or a casting spot above the box. */
function furnish(world: World, lamp: 'sun' | 'spot', standIn: boolean, x = -1) {
  world.exposure = 1
  world.scene.background = math.color('#15171d')
  const floor = object.mesh(geometry.box(12, 0.2, 8), material.meshStandard({ color: '#c9bba5' }))
  floor.position.set(0, -0.1, 0)
  const block = object.mesh(
    geometry.box(1.2, 1.2, 1.2),
    material.meshStandard({ color: '#a8784c' }),
  )
  block.position.set(x, 0.6, 0)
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
    lamp === 'sun'
      ? light.directional({ intensity: 3, position: [4, 9, 6], castShadow: true })
      : light.spot({
          color: '#ffd4a3',
          intensity: 900,
          intensityUnits: 'candelas',
          distance: 30,
          outerConeAngle: 0.7,
          innerConeAngle: 0.3,
          position: [-3, 6, 3],
          castShadow: true,
        }),
    light.hemisphere({ color: '#8aa4ff', groundColor: '#3b2c22', intensity: 0.5 }),
  )
  world.camera.position.set(1.5, 4.2, 7.5)
  world.camera.lookAt(0, 0.3, 0)
  world.camera.updateMatrixWorld(true)
  return block
}

/** A fresh world of `settings` in a canvas of its own, and what closes it. */
function openWorld(settings: object) {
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
  const close = () => {
    world.dispose()
    canvas.remove()
  }
  return { world, close }
}

/** `world` drawn on `device` until its view holds or the proofs' settle budget is spent. */
async function holding(world: World, device: GPUDevice): Promise<HoldReading> {
  let drawn = 0,
    lastBecause: string | null = null,
    maps: number | null = null
  const held = await settleBy(device, () => {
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
  return { held: held !== null, drawn, lastBecause, maps }
}

/** A second view of the scene beside the main one (`world.addView`), in a canvas of its own and
 *  through a camera of its own, from the other side: drawn in turn with the main view, each with its
 *  own view revision. The images it drew so far (its `onFrame`), and what takes its canvas away. */
function addSideView(world: World) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'width:160px;height:90px;display:block'
  document.body.append(canvas)
  const camera = world.camera.clone()
  camera.position.set(-4, 3.5, 6)
  camera.lookAt(0, 0.3, 0)
  camera.updateMatrixWorld(true)
  const view = world.addView({ canvas, camera, renderScale: 1, temporalAntialiasing: false })
  let images = 0
  view.onFrame(() => images++)
  return { images: () => images, remove: () => canvas.remove() }
}

/** One case in a fresh world, drawn until its view holds or the proofs' settle budget is spent;
 *  `distantTwoViews` draws a second view beside (`addSideView`), the images it drew before the hold
 *  was read in its reading (`sideImages`). */
async function holdOf(name: CaseName): Promise<HoldReading> {
  const { settings, lamp, standIn } = CASES[name]
  const { world, close } = openWorld(settings)
  let side: ReturnType<typeof addSideView> | undefined
  try {
    await world.ready
    furnish(world, lamp, standIn)
    if (name === 'distantTwoViews') side = addSideView(world)
    const reading = await holding(world, await openedDevice(world))
    return side ? { ...reading, sideImages: side.images() } : reading
  } finally {
    close()
    side?.remove()
  }
}

/** The distant spot's world held, its box then moved by `BOX_MOVE` and the world held again: its
 *  image against the one before the move and against a fresh world of the box where it moved to. */
const BOX_MOVE = 1.6
async function distantMoved() {
  const { world, close } = openWorld(DISTANT)
  try {
    await world.ready
    const block = furnish(world, 'spot', false)
    const device = await openedDevice(world)
    const still = await holding(world, device)
    const before = Uint8Array.from(await sessionOf(world).capture())
    block.position.set(-1 + BOX_MOVE, 0.6, 0)
    const moved = await holding(world, device)
    const after = Uint8Array.from(await sessionOf(world).capture())
    const fresh = openWorld(DISTANT)
    try {
      await fresh.world.ready
      furnish(fresh.world, 'spot', false, -1 + BOX_MOVE)
      const freshHeld = await holding(fresh.world, await openedDevice(fresh.world))
      const pixels = Uint8Array.from(await sessionOf(fresh.world).capture())
      const against = (other: Uint8Array) => {
        const { differentPixels, maxChannelError } = compareImages(after, other, { alpha: false })
        return { differing: differentPixels, maxChannelError }
      }
      return {
        still,
        moved,
        freshHeld,
        againstBefore: against(before),
        againstFresh: against(pixels),
      }
    } finally {
      fresh.close()
    }
  } finally {
    close()
  }
}

/** Every case, one world after the other, then the distant spot's box moved. */
export async function run() {
  const readings = {} as Record<CaseName, HoldReading>
  for (const name of Object.keys(CASES) as CaseName[]) readings[name] = await holdOf(name)
  return { readings, distantMoved: await distantMoved() }
}
