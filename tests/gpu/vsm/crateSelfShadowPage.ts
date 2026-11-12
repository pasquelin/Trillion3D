// Page of the crate's self-shadow proof (`crate-self-shadow.gpu.ts`): the real WebGPU engine on the
// generated crate (`crateScene.ts`), drawn from each of the editor's three distances with the sun's
// shadow cast and not, each image read back held; what the images show (`crateShadowReading.ts`),
// and the virtual shadow maps' state as the shadowed image left it — its page counters, the
// clipmap's first level, its resolution bias and its levels, the descent's node peak past its
// budget and the overflows seen —, what a diagnosis of a shadow that moves with the camera reads.
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { vsmDescentPeakNodes } from '../../../packages/sdk-browser/src/lighting/shadows/vsm/traversal/requests.ts'
import { engine, release } from '../../kit/device/sharedSceneProof.ts'
import { HELD_WITHIN, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import { crateBoxes, crateCamera, crateScene, crateSun, DISTANCES, SIZE } from './crateScene.ts'
import { crateShadowReading, type ViewImages } from './crateShadowReading.ts'

/** The shadow maps' state of a shadowed image: its page counters (`shadowVsm…`), its biases, its
 *  clipmap and its descent. */
export type ShadowState = Record<string, number | number[] | null>

type Metrics = Record<string, unknown>

/** The shadow maps' state the runtime `rt` and the metrics `m` of its last image give. */
function shadowState(rt: WebgpuPagesRuntime | undefined, m: Metrics): ShadowState {
  const read = (name: string) => (typeof m[name] === 'number' ? (m[name] as number) : null)
  const vsm = rt?.lights.vsm
  const clipmap = (vsm?.renderedPlan ?? vsm?.plan)?.projected.find((lane) => lane.clipmap)?.clipmap
  return {
    pagesRequested: read('shadowVsmPagesRequested'),
    pagesAllocated: read('shadowVsmPagesAllocated'),
    pagesCached: read('shadowVsmPagesCached'),
    pagesRendered: read('shadowVsmPagesRendered'),
    pagesEmpty: read('shadowVsmPagesEmpty'),
    freePages: read('shadowVsmFreePages'),
    lodBias: read('shadowVsmLodBias'),
    resolutionBias: read('shadowResolutionBias'),
    firstLevel: clipmap?.firstLevel ?? null,
    levelBias: clipmap?.levelBias ?? null,
    levels: clipmap?.levels.length ?? null,
    origin: clipmap ? [...clipmap.originWorld] : null,
    descentPeakNodes: vsm ? vsmDescentPeakNodes(vsm.res) : null,
    overflows: vsm ? vsm.overflow.recent(performance.now()) : null,
  }
}

/** The crate seen from `distance`, the sun casting or not: its image held, and the shadow maps'
 *  state where it casts. */
async function shot(device: GPUDevice, events: unknown[], distance: number, casts: boolean) {
  const prepared = crateScene()
  const sceneLights = createSceneLightStore()
  sceneLights.add(crateSun(casts))
  const kept = runtimeKeepingEngine()
  const options = {
    sceneLights,
    viewport: [...SIZE] as [number, number],
    pixelError: 1,
    maxResidentPages: 4096,
    // The subject is the sun's shadow: no bounced light, one exposure for both images.
    bounce: false,
    exposureMethod: 'manual' as const,
    exposureApplyPhysicalCamera: false,
  }
  const { backend, canvas } = engine(prepared, device, (e) => events.push(e), options, kept.factory)
  try {
    await backend.prepare()
    let metrics: Metrics = {}
    const camera = crateCamera(distance)
    const view = await untilHeld(
      backend,
      camera,
      (frame) => void (metrics = { ...frame.metrics }),
      HELD_WITHIN,
    )
    const shadow = casts ? shadowState(kept.runtime(), metrics) : null
    return { held: view.held, image: Uint8Array.from(view.settled), camera, shadow }
  } finally {
    release(backend, canvas, prepared)
  }
}

export type CrateShots = {
  held: boolean[]
  shadow: (ShadowState | null)[]
  reading: ReturnType<typeof crateShadowReading>
}

export const run = () =>
  runOnDevice<CrateShots>(async (device, events, result) => {
    const views: ViewImages[] = []
    result.held = []
    result.shadow = []
    for (const distance of DISTANCES) {
      const lit = await shot(device, events, distance, true)
      const open = await shot(device, events, distance, false)
      views.push({ lit: lit.image, open: open.image, camera: lit.camera })
      result.held.push(lit.held && open.held)
      result.shadow.push(lit.shadow)
    }
    result.reading = crateShadowReading(views, crateBoxes())
  })
