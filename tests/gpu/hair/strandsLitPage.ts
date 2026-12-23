// Page of the lit strands' proof (`strands-lit.gpu.ts`): a comb of upright strands before a black background, lit by a sun and a
// spot that casts a deep shadow through them, on the engine's own frame, a square of the scene out of the strands' way. The image is
// drawn on a device held to ten storage buffers a shader stage and on one with all the adapter grants, the strands lit by the walk
// of their cell's lights and by the sampled lighting, and once without strands.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import type { SceneLight } from '../../../packages/sdk-core/src/scene/light/contracts.ts'
import {
  hairStrandsFixture,
  parseHairStrands,
} from '../../../packages/sdk-core/src/hair/kit.fixture.ts'
import type { EngineContext } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import { requestExplorerDevice } from '../../../packages/sdk-browser/src/session/gpuDevice.ts'
import { profiledAdapter } from '../../../bench/dawn/report/profiles.ts'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import { batisseur, cameraFace } from '../../kit/device/sharedSceneProof.ts'
import { HELD_WITHIN, sunlitEngine, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { inTurn } from '../../kit/turns.ts'

/** The storage buffers a stage of the held device is granted: a common laptop's browser's. */
const HELD_TO = 10

/** Strands upright in three rows one behind the other, so that the light of each is dimmed by the others: `x` across, a slight
 *  lean, six points each. */
const STRANDS = Array.from({ length: 3 * 24 }, (_, at) => {
  const row = Math.floor(at / 24),
    x = ((at % 24) - 11.5) * 0.05 + row * 0.015
  return Array.from({ length: 6 }, (_, k) => [
    x + 0.01 * k,
    -0.6 + 0.24 * k,
    0.1 - 0.1 * row,
  ]).flat()
})

/** The reader of the strands' file, as a session's is: read once. */
function strandsFile() {
  const read = Promise.resolve(
    parseHairStrands(hairStrandsFixture([{ id: 0, radius: 0.008, curves: STRANDS }])),
  )
  return Object.assign(() => read, { forget: () => {} })
}

/** A spot before the strands, up and to the left, whose deep shadow through them is drawn. */
const SPOT: SceneLight = {
  id: 'spot',
  kind: 'spot',
  position: [-1.5, 1.5, 2.5],
  direction: [0.457, -0.457, -0.762],
  color: [1, 0.6, 0.3],
  intensity: 60,
  range: 12,
  outerConeAngle: 0.6,
  innerConeAngle: 0.3,
  castsShadow: true,
  castHairDeepShadow: true,
}

/** The cases, by name: what each adds to the session, the strands' environment light traced through their voxels as a stage of the
 *  view probes' pass by either integration that does (the bounced light is on by default). */
const CASES = {
  without: { hairStrands: false },
  walked: { hairStrands: true, sampledLights: false, hairEnvironmentIntegration: 'adhoc' },
  sampled: {
    hairStrands: true,
    sampledLights: true,
    sampledLightsHairStrands: true,
    hairEnvironmentIntegration: 'uniform',
  },
  /** One light drawn a sample, whose pixel then has a word of its own (`hairDrawStride`). */
  sampledOnce: {
    hairStrands: true,
    sampledLights: true,
    sampledLightsHairStrands: true,
    sampledLightsHairSamplesPerPixel: 1,
  },
} as const satisfies Record<string, Partial<EngineContext> & Record<string, unknown>>
export type LitCase = keyof typeof CASES

/** A case's image: its pixels, whether the engine held it. */
export interface LitShot {
  pixels: number[]
  held: boolean
}

async function shot(device: GPUDevice, events: unknown[], name: LitCase): Promise<LitShot> {
  const scene = batisseur()
  scene.place(
    G.standardSurface({ color: 0x606060, roughness: 0.8 }),
    'exact-clusters',
    0.2,
    [0, -1.3, 0],
  )
  const sceneLights = createSceneLightStore()
  for (const light of [SUN, SPOT]) sceneLights.add(light)
  sceneLights.setEnvironment({ exposure: 1 })
  const { backend, release } = await sunlitEngine(scene.fini(), device, events, {
    sceneLights,
    hairStrandsFile: strandsFile(),
    freezeTemporalSequences: true,
    ...CASES[name],
  })
  try {
    const { settled, held } = await untilHeld(backend, cameraFace(), undefined, HELD_WITHIN)
    return { pixels: settled, held }
  } finally {
    await release()
  }
}

/** What a device showed: the storage buffers it grants a stage, each case's image, and what it refused. */
export interface LitRun {
  granted: number
  shots: Partial<Record<LitCase, LitShot>>
  errors: string[]
  events: unknown[]
}

/** The cases `names` on a device of `limits` (`null`: the adapter's own). */
async function runOn(
  limits: Record<string, number> | null,
  names: readonly LitCase[],
): Promise<LitRun> {
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter) throw new Error('no WebGPU adapter')
  const device = await requestExplorerDevice(profiledAdapter(adapter, limits, [], () => {}))
  const errors: string[] = [],
    events: unknown[] = [],
    shots: LitRun['shots'] = {}
  device.addEventListener('uncapturederror', ({ error }) => errors.push(error.message))
  try {
    await inTurn(names, async (name) => void (shots[name] = await shot(device, events, name)))
    await device.queue.onSubmittedWorkDone()
    return { granted: device.limits.maxStorageBuffersPerShaderStage, shots, errors, events }
  } finally {
    device.destroy()
  }
}

export async function run() {
  return {
    held: await runOn(
      {
        maxStorageBuffersPerShaderStage: HELD_TO,
        maxStorageBuffersInVertexStage: HELD_TO,
        maxStorageBuffersInFragmentStage: HELD_TO,
      },
      ['without', 'walked', 'sampled', 'sampledOnce'],
    ),
    full: await runOn(null, ['walked', 'sampled', 'sampledOnce']),
  }
}
