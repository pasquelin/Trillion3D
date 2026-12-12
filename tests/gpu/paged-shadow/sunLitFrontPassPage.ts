// Page of the sun lit during a session proof (`sun-lit-front-pass.gpu.ts`): a polished blended pane lying flat, a glowing wall
// standing behind it which the pane mirrors on the screen, under a sun from above whose shadow falls behind the wall, the front
// layer traced (`reflectionFrontLayer`). The session opens with the sun casting no shadow and draws a fixed number of images; the sun then casts, and each
// image from that one on is read, the first that projects the sun's shadow onto the layer among them; then the session rests again.
// Apart, the same scene with no pane, held: where the pane shows.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { batisseur } from '../../kit/device/sharedSceneProof.ts'
import { image, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { frontEngine, sunOf } from './frontLayerProof.ts'
import type { SceneLight } from '../../../packages/sdk-core/src/scene/light/contracts.ts'

/** The images after the sun casts, one each, and the held images of the session at rest after them and of the scene with no pane. */
export type Shots = { after: number[][]; held: number[]; bare: number[] }

/** The images read after the sun casts: past the frames its shadow's programs, pages and the shaded front stage take. */
const IMAGES_AFTER = 24
/** The images drawn before the sun casts: a fixed number, whatever the session's rest — the reflections settle well within them. */
const IMAGES_BEFORE = 48

/** The traced front layer: the pane's reflection is the trace's (`reflectionFrontLayer`). */
const TRACED = { reflectionQuality: 'ultra', reflectionFrontLayer: true } as const

/** The floor, the glowing wall and, with `pane`, the pane lying on the floor in front of it. */
function scene(pane: boolean) {
  const builder = batisseur()
  builder.place(G.basicSurface({ color: 0x404850, side: G.DOUBLE_SIDE }), 'exact-clusters', 6)
  const wall = G.basicSurface({ color: 0x000000, emissive: 0xff8000, side: G.DOUBLE_SIDE })
  builder.place(wall, 'exact-clusters', 1.5, [0, 1.2, 1.5], { x: HALF_PI })
  if (pane) {
    const glass = G.standardSurface({
      ...{ color: 0xffffff, roughness: 0.04, metalness: 1 },
      ...{ transparent: true, opacity: 0.5, side: G.DOUBLE_SIDE, litFrom: 'lights' },
    })
    builder.place(glass, 'clustered-blend', 1, [0, -0.6, 0.2])
  }
  return builder.fini()
}

/** The camera, low in front of the pane, looking at it and the wall behind. */
const cameraOf = () => G.aimed(G.perspectiveCamera(55, 1, 0.05, 50), [0, -3.2, 1.6], [0, 0, 0.6])

/** The sun, from above and a little in front: the wall's shadow falls behind it, out of view. */
const sun = (casts: boolean): SceneLight => ({ ...sunOf(false, casts), direction: [0, 0.3, -1] })

/** The held image of the scene with no pane. */
async function bareOf(device: GPUDevice, events: unknown[]) {
  const { backend, done } = frontEngine(device, events, scene(false), sun(true), TRACED)
  try {
    await backend.prepare()
    return (await untilHeld(backend, cameraOf())).settled
  } finally {
    await done()
  }
}

export const run = () =>
  runOnDevice<Shots>(async (device, events, result) => {
    result.bare = await bareOf(device, events)
    const { backend, sceneLights, done } = frontEngine(
      device,
      events,
      scene(true),
      sun(false),
      TRACED,
    )
    try {
      await backend.prepare()
      const camera = cameraOf()
      for (let k = 0; k < IMAGES_BEFORE; k++) await image(backend, camera)
      sceneLights.set('front-sun', { castsShadow: true })
      result.after = []
      for (let k = 0; k < IMAGES_AFTER; k++)
        result.after.push(Array.from((await image(backend, camera)).pixels))
      result.held = (await untilHeld(backend, camera)).settled
    } finally {
      await done()
    }
  })
