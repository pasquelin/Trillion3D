// Page of the proof of an opening on thin water (`water-opening.gpu.ts`): a world made in code whose bed is pebbles that
// touch, one instanced mesh of more clusters in view than a cut's list first holds, under a sheet of water that tints them.
// Every image its canvas shows from the first is read: the texels of its middle where the bed is seen through the water, where
// it is seen bare, and where no bed is seen.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { inTurn } from '../../kit/turns.ts'
import { flatWorld, type World } from '../world/appendProof.ts'
import { families } from '../../../packages/sdk-browser/src/session/host/families.ts'
import { onDemand } from '../../../packages/sdk-browser/src/session/host/onDemand.ts'
import { flat, waterMaterial } from './waterTargetSizePage.ts'

/** What joins the world last, once its session is made, no image shown yet: the water, whose code nothing asked before, or
 *  the bed, whose clusters no readback counted. */
export const OPENINGS = ['water last', 'bed last'] as const
export type Opening = (typeof OPENINGS)[number]

/** An image shown: its texels by what they show. */
export interface Seen {
  whole: number
  bare: number
  hollow: number
}
export interface Opened {
  opening: Opening
  images: Seen[]
  /** The records the list of visible clusters ended with. */
  room: number
  errors: string[]
  failed?: string
}

/** The display, and the pebbles over it: a pebble covers close to two texels a side. */
const CANVAS = [768, 512] as const,
  PEBBLES = [384, 256] as const,
  SIDE = 0.05
/** The frames of the page the water's code takes to arrive, once asked. */
const CODE_FRAMES = 30
/** Images read from the first one shown, and the milliseconds an opening may take to show them. */
const IMAGES = 12,
  OPENING_MS = 150_000

/** The bed: pebbles that touch, a cluster each, unlit and white. */
function bed() {
  const [across, down] = PEBBLES
  const pebbles = object.instanced(
      geometry.box(SIDE, SIDE, SIDE),
      material.meshBasic({ color: '#ffffff' }),
      across * down,
    ),
    place = math.matrix4()
  for (let k = 0; k < across * down; k++) {
    const x = (k % across) - (across - 1) / 2,
      z = Math.floor(k / across) - (down - 1) / 2
    pebbles.setMatrixAt(k, place.makeTranslation(x * SIDE, 0, z * SIDE))
  }
  pebbles.instanceMatrix.needsUpdate = true
  return pebbles
}

/** The water over the bed, which takes the red of the light alone. */
const water = () => flat(40, 40, [0, 0.5, 0], waterMaterial([0.05, 0, 0], 1.33))

/** The water's code served as over a network: `CODE_FRAMES` frames of the page after it is asked, each told by `frame`, until
 *  it is restored. */
function slowWaterCode() {
  const kept = families.water
  let left = CODE_FRAMES,
    asked: (() => void) | undefined
  families.water = onDemand(
    'water',
    () => new Promise<void>((served) => (asked = served)).then(kept.load),
    (error) => console.error(error),
  )
  return {
    frame: () => void (asked && left-- === 0 && asked()),
    restore: () => void (families.water = kept),
  }
}

/** The middle texels of the canvas by what they show; none while the canvas shows no image. */
async function seen(world: World): Promise<Seen | undefined> {
  const context = world.canvas.getContext('webgpu') as unknown as { current: GPUTexture | null }
  if (!context?.current) return undefined
  const pixels = await canvasImage(world),
    { width, height } = world.canvas,
    counts = { whole: 0, bare: 0, hollow: 0 }
  if (!pixels.some((byte) => byte > 0)) return undefined
  for (let y = height >> 2; y < (3 * height) >> 2; y++)
    for (let x = width >> 2; x < (3 * width) >> 2; x++) {
      const at = (y * width + x) * 4,
        [red, green] = [pixels[at]!, pixels[at + 1]!]
      counts[green < 128 ? 'hollow' : red > 0.75 * green ? 'bare' : 'whole']++
    }
  return counts
}

/** A world opened as `opening` says, each image it shows read, `IMAGES` of them. */
async function open(opening: Opening, watch: ReturnType<typeof watchDevices>): Promise<Opened> {
  const runtime = keepWorldRuntime(),
    served = slowWaterCode()
  const { world, canvas, ready } = flatWorld('#000000', {}, CANVAS)
  ;(canvas as unknown as { readable: boolean }).readable = true
  const images: Seen[] = []
  let room = 0
  try {
    await ready
    world.thinWater = { thinWaterReflection: 'disabled' }
    world.camera.up.set(0, 0, -1)
    world.camera.position.set(0, 15, 0)
    world.camera.lookAt(0, 0, 0)
    world.camera.updateMatrixWorld(true)
    const order = opening === 'water last' ? [bed, water] : [water, bed]
    world.scene.add(order[0]!())
    let joined = false
    const until = performance.now() + OPENING_MS
    while (images.length < IMAGES && performance.now() < until) {
      await animationFrame()
      served.frame()
      world.render()
      if (!joined && runtime()) {
        joined = true
        world.scene.add(order[1]!())
      }
      const image = await seen(world)
      if (image) images.push(image)
    }
    room = runtime()?.run.gpuSelection?.visibleCap ?? 0
    return { opening, images, room, errors: watch.take().errors }
  } catch (error) {
    return { opening, images, room, errors: watch.take().errors, failed: String(error) }
  } finally {
    world.dispose()
    canvas.remove()
    runtime.release()
    served.restore()
  }
}

/** Each opening, one world after another. */
export async function run() {
  const watch = watchDevices(() => false)
  return { opened: await inTurn(OPENINGS, (opening) => open(opening, watch)) }
}
