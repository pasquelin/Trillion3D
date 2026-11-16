// The lit and blend programs of the contract keys (T2), each key's made on a kit's device of its own:
// the opaque lit programs, without and with the probes, and the blend programs of one plain surface.
// Read by `census.test.ts`.
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createContractVariants } from '../../lighting/deferred/contractVariants.ts'
import { FULL_CONTRACT, type ContractKey } from '../../lighting/deferred/contractCuts.ts'
import { createDeferredView } from '../../lighting/deferred/view.ts'
import { createDeferredPlaceholders } from '../../lighting/deferred/setup.ts'
import { createWebgpuBlendPipelines } from '../../blend/pipelines.ts'
import type { BlendGpuItem } from '../../blend/state.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { deviceFacts } from './censusFacts.fixture.ts'

/** The contract keys whose programs the census pins (T2): every code path, the lobes left out, the
 *  sampled lighting on (off is the first), the heterogeneous volumes' shadows read. */
export const PROGRAM_KEYS: Readonly<Record<string, ContractKey>> = {
  full: FULL_CONTRACT,
  lobeless: { ...FULL_CONTRACT, lobeless: true },
  sampled: { ...FULL_CONTRACT, sampled: true },
  volumeShadow: { ...FULL_CONTRACT, volumeShadow: true },
}

/** What a kit's device made while `build` ran on it, and the failures `build` heard. */
async function programsMadeBy(
  build: (device: GPUDevice, failed: (e: unknown) => void) => Promise<void>,
) {
  installGpuGlobals()
  const gpu = fakeDevice()
  const failures: unknown[] = []
  await build(gpu.device, (error) => void failures.push(error))
  if (failures.length) throw failures[0]
  const { pipelines, bindGroupLayouts, pipelineLayouts } = deviceFacts(gpu)
  return { pipelines, bindGroupLayouts, pipelineLayouts }
}

/** The opaque lit programs a first frame of `key` asks, with the probes or without (`bounce`),
 *  precompiled with their twin as the lighting precompiles them, on a device of their own. */
export const opaquePrograms = (key: ContractKey, bounce: boolean) =>
  programsMadeBy(async (device, onFailure) => {
    const bindings = {
      uniform: createDeferredView(device).buffer,
      placeholders: createDeferredPlaceholders(device),
    }
    const variants = createContractVariants(device, bindings, undefined, { onFailure })
    await variants.precompile(bounce, key)
    variants.release()
  })

/** The blend programs of one plain blended surface under `key`, precompiled, on a device of their
 *  own. */
export const blendPrograms = (key: ContractKey) =>
  programsMadeBy(async (device, onFailure) => {
    const items = [
      { surface: surfaceOf(G.basicSurface()), transmissive: false },
    ] as unknown as BlendGpuItem[]
    await createWebgpuBlendPipelines(device, items, undefined, true, undefined, false, {
      lit: { precompile: true, key, onFailure },
    })
  })
