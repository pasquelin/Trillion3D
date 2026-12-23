// Page of the blended receiver's edge test proof (`blend-edge.gpu.ts`): the real WebGPU engine on the generated penumbra
// scene (`penumbraScene.ts`), its receiver blended, behind a thin pane that takes the front layer's place, and traced
// (`shadowTranslucentQuality` 1) under the sun's filtered read, read back held. Each shot draws on a device of its own, whose blends' programs take one switch of the edge test
// (`edgeProof.fixture.ts`) — the engine's test twice, the taps alone, the answers swapped —, the opaque projection's
// programs as they ship: a device compiles a program once, under the switch of its shot.
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { engine, release } from '../../kit/device/sharedSceneProof.ts'
import { untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { WIDE_SUN, penumbraCamera, penumbraScene } from './penumbraScene.ts'
import {
  edgeProofText,
  type EdgeProof,
} from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/trace/edgeProof.fixture.ts'
import {
  blendLayoutsFor,
  holdsShadowEdges,
} from '../../../packages/sdk-browser/src/blend/groupLayouts.ts'

type Shot = { held: boolean; pixels: number[]; granted: boolean }

/** The shots of the proof: the engine's test, the same again (the scene's floor across devices), the taps, the swap. */
export const EDGE_SHOTS = ['test', 'again', 'taps', 'flip'] as const
export type EdgeShot = (typeof EDGE_SHOTS)[number]
export type EdgeShots = Record<EdgeShot, Partial<Shot> & { adapter?: string; error?: string }> & {
  errors: string[]
}

/** The blended receiver drawn on `device`, the blends' programs — those that trace a fragment (`pagedShadowTraceFactor`) — under
 *  `mode`; whether the layouts made hold the edge bounds (`holdsShadowEdges`). */
async function shot(device: GPUDevice, events: unknown[], mode: EdgeProof): Promise<Shot> {
  const made = GPUDevice.prototype.createShaderModule
  GPUDevice.prototype.createShaderModule = function (descriptor) {
    const blends = descriptor.code.includes('fn pagedShadowTraceFactor(')
    return made.call(this, {
      ...descriptor,
      code: blends ? edgeProofText(descriptor.code, mode) : descriptor.code,
    })
  }
  const prepared = penumbraScene('blend', { pane: true })
  const sceneLights = createSceneLightStore()
  sceneLights.add(WIDE_SUN)
  const { backend, canvas } = engine(prepared, device, (e) => events.push(e), {
    sceneLights,
    pixelError: 1,
    shadowTranslucentQuality: 1,
    translucentBounce: false,
    exposureMethod: 'manual',
    exposureApplyPhysicalCamera: false,
  })
  try {
    await backend.prepare()
    const { settled: held, rendered } = await untilHeld(backend, penumbraCamera())
    const granted = holdsShadowEdges(blendLayoutsFor(device, false, false).full)
    return { held: held !== null, pixels: held ?? rendered ?? [], granted }
  } finally {
    release(backend, canvas, prepared)
    GPUDevice.prototype.createShaderModule = made
  }
}

/** Every shot, a device each. */
export async function run() {
  const shots = { errors: [] as string[] } as EdgeShots
  for (const name of EDGE_SHOTS) {
    const mode: EdgeProof = name === 'again' ? 'test' : name
    const result = await runOnDevice<{ shot: Shot }>(async (device, events, out) => {
      out.shot = await shot(device, events, mode)
    })
    const error = result.error ?? result.unavailable
    shots[name] = { ...result.shot, adapter: result.adapter, error }
    appendAll(shots.errors, result.errors ?? [])
  }
  return shots
}
