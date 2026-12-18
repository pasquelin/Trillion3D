// What the blades' image under a wake tests share (`bladesFramePush.test.ts`,
// `bladesFramePushGround.test.ts`): a held session of the blades, a node treading them.
import { encodeBlades } from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'

/** A still session of the blades of `store`, no wind, the camera standing, and its next image
 *  `seconds` of the world's clock on (a sixtieth by default). */
export async function held(store: ReturnType<typeof grassOn>['store']) {
  const kit = session(store)
  await ready(kit.device)
  windSpeed(kit.rt, 0)
  const cam = camera()
  const image = (seconds = 1 / 60) => {
    kit.clock[0] += seconds
    nextImage(kit.rt)
    encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  }
  return { ...kit, cam, image }
}
