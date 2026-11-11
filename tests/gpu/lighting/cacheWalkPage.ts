// The page of the surface cache's held answers (`cache-walk.gpu.ts`): a field of boxes of two sizes under a sun, the
// cards' captures cut to a few an image so that placements wait for them, drawn frame after frame along one script —
// the eye crossing the field far enough for verdicts and card levels to turn, a box moved, the sun changed, then a
// still eye — once as the cache runs, holding its answers while the eyes travel within them (`eyeTravel.ts`), and once
// walking every placement and asking about every card at each image (`everyAnswerAgain`). The images of each run
// are read at the checked frames, as digests.
import { createHash } from 'node:crypto'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { everyAnswerAgain } from '../../../packages/sdk-core/src/lighting/surfaceCache/eyeTravel.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { open } from '../world/appendProof.ts'

/** The frames of the script: the eye crosses the field over `CROSS` frames, a box moves at `MOVE`, the sun changes
 *  at `SUN`, and the eye stays still to `END`; every `EVERY`-th frame is read. */
const CROSS = 150,
  MOVE = 150,
  SUN = 175,
  END = 240,
  EVERY = 5

/** The eye at frame `frame`: from (-30, 2.5, 3) to (30, 2.5, 3) over `CROSS` frames, looking ahead and down. */
function eyeAt(frame: number): [number, number, number] {
  const x = -30 + (60 * Math.min(frame, CROSS)) / CROSS
  return [x, 2.5, 3]
}

/** The digests of the images of the checked frames of one run of the script, `full` walking everything at each
 *  image; and the frames held. */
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
    world.surfaceCache = { surfaceCacheCardCapturesPerFrame: 3 }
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
    const digests: string[] = []
    let held = 0
    for (let frame = 0; frame < END; frame++) {
      if (frame === MOVE) boxes[40].position.x += 1.5
      if (frame === SUN) {
        sun.intensity = 5
        sun.position.set(-4, 8, 6)
      }
      const [x, y, z] = eyeAt(frame)
      world.camera.position.set(x, y, z)
      world.camera.lookAt(x + 8, 0.5, 0)
      world.camera.updateMatrixWorld(true)
      await compiledFrame(lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
      world.render()
      if (lastFrameOf(world)?.frameHeld) held++
      if (frame % EVERY === EVERY - 1) {
        const pixels = new Uint8Array(await sessionOf(world).capture())
        digests.push(createHash('sha256').update(pixels).digest('hex').slice(0, 16))
      }
    }
    return { digests, held }
  } finally {
    everyAnswerAgain.on = false
    close()
  }
}

/** The script run as the cache runs, again as it runs (the witness that the script draws one history), and walking
 *  everything at each image. */
export async function run() {
  const held = await script(false)
  const again = await script(false)
  const full = await script(true)
  return { held, again, full }
}
