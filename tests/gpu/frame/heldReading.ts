// What a page that reads its world's images through a compute kernel of its own starts from: the
// world laid flat and held, its runtime, its session's device and engine, and the kernel's pipeline.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { autoKernel } from '../../kit/device/computeReadback.ts'
import { flat, held, type ProofWorld } from './referenceWorld.ts'

/** `lit`'s world laid flat (`flat`) and drawn until it holds (`held`; whether it did,
 *  `steadyHeld`), its runtime, its session's device and engine, and the pipeline of the compute
 *  kernel `code` on that device (`autoKernel`). */
export async function heldReading(lit: ProofWorld, code: string) {
  flat(lit.world)
  const steadyHeld = await held(lit.world)
  const rt = lit.runtime()!
  const { gpuDevice, engine } = sessionOf(lit.world)
  const device = gpuDevice as GPUDevice
  const pipeline = device.createComputePipeline(autoKernel(device.createShaderModule({ code })))
  return { steadyHeld, rt, device, engine, pipeline }
}
