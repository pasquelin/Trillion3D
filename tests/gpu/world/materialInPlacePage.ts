// Page of the in-place material proof (`material-in-place.gpu.ts`): a world draws an unlit red box
// over black; from then on every pipeline its device is asked compiles over `SLOW` frames, as a slow
// browser compiles; then a value of its material is written in place that moves its rows into a
// class the session has not compiled. Each frame is drawn as a page draws it, at its animation
// frame, and read for its verdict and the box's pixels. Once the queue let every compile go, the
// device compiles them for as long as it takes — seconds for a class nothing compiled before, on
// some devices —: a frame is drawn and read after each wait for the compiles in flight on the device
// (`pipelinesSettled`), until a frame leaves none — the frame that takes the landed class among
// them —, then the image is read once the frames after them settled, and compared with a world
// opened on the material as written. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { HELD_EMPTY_VERDICTS } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { pipelinesSettled } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import {
  apartOfImages,
  changed,
  flatWorld,
  imageOf,
  imagesAfter,
  type Image,
  type Look,
  type World,
} from './appendProof.ts'

/** The frames a pipeline asked from the write on compiles over. */
const SLOW = 8
/** The frames drawn and read from the write on: past every compile the queue holds. */
const FRAMES = 6 * SLOW
/** Before and above the box. */
const LOOK: Look = { eye: [0, 2, 4], at: [0, 0, 0] }

type Paint = ReturnType<typeof material.meshBasic>

/** A frame drawn from the write on: its verdict, the answer it was held on, the box's pixels and
 *  the compiles the queue still holds (`slowCompiles`). */
export type Frame = { verdict: string; heldOn: string | null; box: number; compiling: number }

/** The box's pixels: those not black, the background's. */
function boxPixels({ body, w, h }: Image) {
  let lit = 0
  for (let at = 0; at < w * h * 4; at += 4) if (body[at] + body[at + 1] + body[at + 2] > 30) lit++
  return lit
}

/** A box worn with `paint` in `world`. */
const boxed = (world: World, paint: Paint) =>
  world.scene.add(object.mesh(geometry.box(1.2, 1.2, 1.2), paint))

/** Every pipeline `device` is asked from now on compiles over `SLOW` frames, until `release`:
 *  `frame` lets go, at a frame's entry, those asked that many frames before, which the device then
 *  compiles; `pending` counts those the queue still holds. */
function slowCompiles(device: GPUDevice) {
  const waiting: { due: number; land: () => void }[] = []
  const clock = { frame: 0, released: false }
  const target = device as unknown as Record<string, (descriptor: never) => Promise<unknown>>
  for (const name of ['createComputePipelineAsync', 'createRenderPipelineAsync']) {
    const make = target[name].bind(device)
    target[name] = (descriptor: never) =>
      clock.released
        ? make(descriptor)
        : new Promise<void>((land) => void waiting.push({ due: clock.frame + SLOW, land })).then(
            () => make(descriptor),
          )
  }
  return {
    get pending() {
      return waiting.length
    },
    frame(frame: number) {
      clock.frame = frame
      for (let at = waiting.length - 1; at >= 0; at--)
        if (waiting[at].due <= frame) waiting.splice(at, 1)[0].land()
    },
    /** Every compile the queue holds is let go, and those asked from now on go at once. */
    release() {
      clock.released = true
      for (const { land } of waiting.splice(0)) land()
    },
  }
}

/** A frame of `world` drawn at its animation frame, as a page draws it, and read: its verdict, the
 *  answer it was held on, the box's pixels and the compiles `slow` still holds. */
async function drawn(world: World, slow: ReturnType<typeof slowCompiles>): Promise<Frame> {
  await animationFrame()
  world.render()
  const metrics = lastFrameOf(world)
  const verdict = metrics?.frameVerdict ?? 'drawn'
  const box = boxPixels(await imageOf(world))
  return { verdict, heldOn: metrics?.heldOn ?? null, box, compiling: slow.pending }
}

/** The most waits for the device's compiles once the queue let them go, each followed by a frame:
 *  past them, a frame that asks a compile at every frame never lets the ledger empty. */
const LEDGER_ROUNDS = 4 * SLOW

/** Once the queue let every compile go, a frame of `world` drawn into `frames` after each wait for
 *  the compiles in flight on `device` (`pipelinesSettled`, the engine's ledger, which the hold waits
 *  on), until a frame leaves none in flight — a compile a frame asks after a wait is waited for
 *  too —: the frame that takes the landed class among them, each read for its verdict. Throws past
 *  `LEDGER_ROUNDS`. */
async function drawLandings(
  world: World,
  device: GPUDevice,
  slow: ReturnType<typeof slowCompiles>,
  frames: Frame[],
) {
  let rounds = 0
  for (let landing = pipelinesSettled(device); landing; landing = pipelinesSettled(device)) {
    if (++rounds > LEDGER_ROUNDS) throw new Error('the compiles in flight never ended')
    await landing
    frames.push(await drawn(world, slow))
  }
}

/** The settled image of a world opened on a box worn with `paint`, at the flat world's exposure. */
const openedOn = async (paint: Paint) =>
  (await imagesAfter([(world) => void boxed(world, paint)], LOOK, 1))[0]

/**
 * A box worn with `make()`'s material drawn and settled, then `write` made to that material in
 * place on a device whose compiles are slow: the box's pixels before, the frames none asked from
 * the write on lands in (`SLOW`), each frame's verdict, the answer it was held on, the box's pixels
 * and the compiles the queue still held — those drawn as the device's compiles land after the queue
 * let them go too (`drawLandings`) —, the box's pixels once they all landed and the image settled
 * (`after`), the sessions opened, and how far that image lies from a world opened on the material
 * as written.
 */
async function written(make: () => Paint, write: (paint: Paint) => void) {
  const { world, canvas, ready } = flatWorld('#000000')
  try {
    await ready
    const paint = make()
    boxed(world, paint)
    await changed(world, '', LOOK)
    const before = boxPixels(await imageOf(world))
    const device = sessionOf(world).gpuDevice!
    const slow = slowCompiles(device)
    write(paint)
    const frames: Frame[] = []
    for (let frame = 0; frame < FRAMES; frame++) {
      slow.frame(frame)
      frames.push(await drawn(world, slow))
    }
    slow.release()
    // The queue let each compile go: the frames drawn as the device's own land, read for their
    // verdicts, then the image settled over the frames after them.
    await drawLandings(world, device, slow, frames)
    await changed(world, '', LOOK)
    const settled = await imageOf(world)
    const fresh = make()
    write(fresh)
    const apart = apartOfImages(settled, await openedOn(fresh))
    const held = frames.filter(({ verdict }) => HELD_EMPTY_VERDICTS.has(verdict as never))
    const after = boxPixels(settled)
    return { before, slow: SLOW, frames, after, held, apart, sessions: world.diagnostic.sessions }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** Opaque, then a cutoff above its opacity written in place: the masked class, which cuts the box
 *  away, compiles while the opaque one draws it. */
export const runCut = () =>
  written(
    () => material.meshBasic({ color: 0xd02020, opacity: 0.4 }),
    (paint) => void (paint.alphaTest = 0.5),
  )

/** Masked below its opacity, then its cutoff taken off in place: the opaque class compiles while
 *  the masked one draws the box with the cutoff it wore — never the record ahead, whose cutoff of
 *  none would cut the whole box under the masked class. */
export const runUncut = () =>
  written(
    () => material.meshBasic({ color: 0xd02020, opacity: 0.8, alphaTest: 0.5 }),
    (paint) => void (paint.alphaTest = 0),
  )
