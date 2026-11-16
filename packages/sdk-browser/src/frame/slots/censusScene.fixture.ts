// A whole session's census (T1): the lit quad under the sun in one of the census's shapes
// (`censusShapes.fixture.ts`), on the kit's device, made, prepared, drawn four frames and released, each
// window's facts recorded (`censusFacts.fixture.ts`). Read by `census.test.ts`.
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SHADOW_LIMITS, quadScene } from '../backend/testScenes.fixture.ts'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../backend/runtime.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { unsettledMask, unsettledReasons } from '../loop/unsettled.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import {
  NO_MARKS,
  deviceFacts,
  liveOf,
  marksOf,
  metricFacts,
  windowFacts,
  type DeviceFacts,
  type WindowFacts,
} from './censusFacts.fixture.ts'
import { stillClock, trackFamilies } from './censusHold.fixture.ts'
import { WITHOUT_BOUNCE, type SceneShape } from './censusShapes.fixture.ts'

/** What a session's frame did, and how the frame path judged its image: its verdict, whether it was
 *  held, why it was drawn, and the work it still owes (`unsettledReasons`). */
interface FrameCensus extends WindowFacts {
  name: string
  verdict: string
  held: boolean
  because: string | null
  unsettled: string[]
}

/** A whole session's census: its windows — its opening (made, prepared, given its shape) and each
 *  frame —, what its device made, what was alive before and after its release, the families it asked
 *  and its last metrics, times left out. */
interface SceneCensus extends DeviceFacts {
  frames: FrameCensus[]
  live: string[]
  liveAfterRelease: string[]
  familiesAsked: string[]
  metrics: unknown
}

/** The front camera, 5 m before the quad, slid `x` metres along X: the quad in sight. */
const sliding = (x: number) => cameraAt(x, 5)

/** The frames of a census, in order: three drawn from a camera that moves, then one still. */
const FRAMES: readonly (readonly [name: string, x: number])[] = [
  ['drawn 1', 0],
  ['drawn 2', 0.02],
  ['drawn 3', 0.04],
  ['still', 0.04],
]

/** Where the view beside the main one looks from: aside, the quad in sight. */
const SIDE_X = 0.5

/** How the frame path judged the last image of `rt`, and what it still owes. */
const judged = (rt: WebgpuPagesRuntime) => ({
  verdict: rt.run.frameVerdict,
  held: rt.run.frameHeld,
  because: rt.run.drawnBecause,
  unsettled: unsettledReasons(unsettledMask(rt)),
})

/**
 * The census of one session of the lit quad under the sun in `shape` (`SceneShape`), on a kit's device
 * roomy enough for the shadows (`SHADOW_LIMITS`), its pipelines built at the call: made, prepared and
 * given its shape (the window `opening`), then each of `FRAMES` drawn and flushed — the view beside the
 * main one drawn after it —, then released. The CPU clock stands still throughout (`stillClock`).
 */
export async function censusScene(shape: SceneShape): Promise<SceneCensus> {
  installGpuGlobals()
  const restoreClock = stillClock()
  const asked = trackFamilies()
  const gpu = fakeDevice({ ...BACKEND, limits: SHADOW_LIMITS })
  const scene = quadScene()
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  try {
    const context = {
      textureCaches: createTextureCaches(createPageCache()),
      maxResidentPages: 2,
      viewport: [32, 32],
      ...scene,
      gpuDevice: gpu.device,
      sceneLights,
      ...WITHOUT_BOUNCE,
      ...shape.context,
    } as EngineContext
    const rt = createWebgpuPagesRuntime(context)
    const backend = webgpuPagesEngine(context, rt)
    await backend.prepare()
    const side = await shape.open?.(backend)
    const frames: FrameCensus[] = [
      { name: 'opening', ...judged(rt), ...windowFacts(gpu, NO_MARKS) },
    ]
    for (const [name, x] of FRAMES) {
      const from = marksOf(gpu)
      backend.render(sliding(x))
      side?.render(sliding(SIDE_X), 0)
      await backend.flush()
      frames.push({ name, ...judged(rt), ...windowFacts(gpu, from) })
    }
    const metrics = metricFacts(backend.metrics())
    const live = liveOf(gpu)
    await side?.release()
    await backend.dispose()
    return {
      frames,
      ...deviceFacts(gpu),
      live,
      liveAfterRelease: liveOf(gpu),
      familiesAsked: asked.names(),
      metrics,
    }
  } finally {
    scene.geometry.dispose()
    scene.material.dispose()
    asked.restore()
    restoreClock()
  }
}

/** The commands of every frame of a scene's census, the opening's included. */
export const commandsOf = (census: SceneCensus) => census.frames.flatMap((frame) => frame.commands)
