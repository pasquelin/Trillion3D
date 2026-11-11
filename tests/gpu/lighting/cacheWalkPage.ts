// The page of the surface cache's held answers (`cache-walk.gpu.ts`): a field of boxes of two sizes under a sun, the
// cards' captures cut to a few an image so that placements wait for them, drawn frame after frame along one script —
// the eye crossing the field far enough for verdicts and card levels to turn, a box moved, the sun changed, then a
// still eye — once as the cache runs, holding its answers while the eyes travel within them (`eyeTravel.ts`), once
// again as a witness, and once walking every placement and asking about every card at each image
// (`everyAnswerAgain`). The world settles before the script, each frame waits for the device's work and the answers
// it sends back, and the rays' feedback is off: what the cache decides is then one history whatever the wall clock.
// Each frame keeps what the cache decided — the placements, their mesh cards, those waiting, the cards waiting for
// room, the pages captured, copied and refreshed, the texels wanted —, every fifth its image.
import { createHash } from 'node:crypto'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { everyAnswerAgain } from '../../../packages/sdk-core/src/lighting/surfaceCache/eyeTravel.ts'
import type { SurfaceCacheFrameMetrics } from '../../../packages/sdk-core/src/contracts/surfaceCacheMetrics.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'
import { open } from '../world/appendProof.ts'

/** The frames of the script: the eye crosses the field over `CROSS` frames, a box moves at `MOVE`, the sun changes
 *  at `SUN`, and the eye stays still to `END`; every `EVERY`-th frame's image is read. */
const CROSS = 150,
  MOVE = 150,
  SUN = 175,
  END = 240,
  EVERY = 5

/** What the cache decided in an image, as its metrics tell it: what it walked to decide it (`placementsCulled`,
 *  `cardsAsked`) left out, the full walk walking everything. */
const DECIDED = [
  'placements',
  'meshCards',
  'meshCardsToAdd',
  'lockedCardsToUpdate',
  'hiResPagesToAdd',
  'captured',
  'copied',
  'refreshed',
  'waiting',
  'desiredTexels',
] as const satisfies readonly (keyof SurfaceCacheFrameMetrics)[]

/** The eye at frame `frame`: from (-30, 2.5, 3) to (30, 2.5, 3) over `CROSS` frames. */
function eyeAt(frame: number): [number, number, number] {
  const x = -30 + (60 * Math.min(frame, CROSS)) / CROSS
  return [x, 2.5, 3]
}

/** The script run once, `full` walking everything at each image: what the cache decided at each frame, and the
 *  images of the checked frames, their digests apart. */
async function script(full: boolean) {
  everyAnswerAgain.on = full
  const { world, close } = open(false)
  try {
    await world.ready
    world.scene.sky = {
      sun: false,
      atmosphere: false,
      heightFog: false,
      clouds: false,
      skyLight: false,
    }
    // A few captures an image: the placements that want cards wait for them, nearest first.
    world.surfaceCache = { surfaceCacheCardCapturesPerFrame: 3, surfaceCacheFeedback: false }
    const sun = light.directional({ intensity: 3, position: [6, 10, 4] })
    world.scene.add(light.ambient({ intensity: 0.2 }), sun)
    const floor = object.mesh(
      geometry.box(80, 0.2, 80),
      material.meshStandard({ color: 0x8a8a8a, roughness: 0.9 }),
    )
    floor.position.set(0, -0.1, 0)
    world.scene.add(floor)
    const paints = [0xd04030, 0x30b050, 0x3050d0, 0xe0e0e0].map((color) =>
      material.meshStandard({ color, roughness: 0.7 }),
    )
    const small = geometry.box(0.5, 0.5, 0.5),
      large = geometry.box(1.4, 1.4, 1.4)
    const boxes = []
    for (let i = 0; i < 12; i++)
      for (let j = 0; j < 6; j++) {
        const big = (i + j) % 3 === 0
        const box = object.mesh(big ? large : small, paints[(i * 7 + j) % 4])
        box.position.set(-33 + i * 6, big ? 0.7 : 0.25, -6 + j * 3)
        boxes.push(box)
        world.scene.add(box)
      }
    await world.awaitPages()
    const pose = (frame: number) => {
      const [x, y, z] = eyeAt(frame)
      world.camera.position.set(x, y, z)
      world.camera.lookAt(x + 8, 0.5, 0)
      world.camera.updateMatrixWorld(true)
    }
    const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    pose(0)
    const settled = !!(await settleBy(device, () => (world.render(), lastFrameOf(world)), 8))
    const decided: string[] = []
    const images: Uint8Array[] = []
    for (let frame = 0; frame < END; frame++) {
      if (frame === MOVE) boxes[40].position.x += 1.5
      if (frame === SUN) {
        sun.intensity = 5
        sun.position.set(-4, 8, 6)
      }
      pose(frame)
      await compiledFrame(device())
      world.render()
      // The device's work done and its answers heard before the next frame, whatever the wall clock.
      await device()?.queue.onSubmittedWorkDone()
      await new Promise((done) => setTimeout(done, 0))
      await new Promise((done) => setTimeout(done, 0))
      const metrics = lastFrameOf(world)?.surfaceCache
      decided.push(JSON.stringify(DECIDED.map((name) => metrics?.[name] ?? null)))
      if (frame % EVERY === EVERY - 1) images.push(new Uint8Array(await sessionOf(world).capture()))
    }
    return { decided, images, settled }
  } finally {
    everyAnswerAgain.on = false
    close()
  }
}

type Run = Awaited<ReturnType<typeof script>>

/** Where `b` parts from `a`: the first frame whose decisions differ (-1 for none), and at each checked frame the
 *  pixels apart and the largest step of a channel. */
function apart(a: Run, b: Run) {
  return {
    decided: a.decided.findIndex((line, at) => line !== b.decided[at]),
    pixels: a.images.map((image, at) => {
      let count = 0,
        most = 0
      for (let k = 0; k < image.length; k += 4) {
        const step = Math.max(
          Math.abs(image[k] - b.images[at][k]),
          Math.abs(image[k + 1] - b.images[at][k + 1]),
          Math.abs(image[k + 2] - b.images[at][k + 2]),
        )
        if (step > 0) count++
        most = Math.max(most, step)
      }
      return [count, most]
    }),
  }
}

/** The script as the cache runs, again (the witness that it decides one history), and walking everything at each
 *  image: how far the second and the third lie from the first, the frames' decisions, and the distinct images. */
export async function run() {
  const held = await script(false)
  const again = await script(false)
  const full = await script(true)
  const digest = (image: Uint8Array) => createHash('sha256').update(image).digest('hex')
  return {
    settled: [held.settled, again.settled, full.settled],
    frames: held.decided.length,
    checked: held.images.length,
    distinct: new Set(held.images.map(digest)).size,
    distinctDecisions: new Set(held.decided).size,
    again: apart(held, again),
    full: apart(held, full),
    witness: held.decided[held.decided.length - 1],
  }
}
