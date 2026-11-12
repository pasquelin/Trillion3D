import { installGpu } from '../../../bench/dawn/machine/device.ts'
import { openGpuDevice } from './webgpuDevice.ts'
import { PROOF_PROFILE } from './proofProfile.ts'

/** The bench's GPU on Dawn, held to the proof's profile (`TRILLION3D_PROOF_PROFILE`: unconstrained by
 *  default), and the engine's device on it with timestamp queries (`openGpuDevice`): what every proof
 *  of the bench opens first. */
export async function openBenchDevice() {
  const gpu = installGpu({ limits: PROOF_PROFILE.limits, featuresOff: [] })
  const opened = await openGpuDevice(['timestamp-query'])
  if (!opened) throw new Error('Dawn must grant an adapter')
  return { gpu, device: opened.device }
}
