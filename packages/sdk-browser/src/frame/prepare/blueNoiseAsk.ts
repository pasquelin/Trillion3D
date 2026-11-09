import { CAUSE } from '../../diagnostic/why/names.ts'
import {
  blueNoiseNow,
  blueNoisePending,
  blueNoiseTextures,
} from '../../gpu/noise/blueNoiseTextures.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The landing each runtime was told of: one telling a landing, however often it is asked. */
const told = new WeakMap<WebgpuPagesRuntime, Promise<unknown>>()

/**
 * The engine's blue noise asked for `rt` on `device` (`blueNoiseNow`): its texture made at once,
 * holding the stand-in, and its file's read begun, which no image waits for. The images before
 * the file lands read the stand-in, and the light waits for it (`lighting/lightInputsReady.ts`),
 * so that no history keeps it. The landing, or a refusal, moves the resources of `rt`: a held
 * view is drawn again, and its light begins.
 */
export function askDeviceNoise(rt: WebgpuPagesRuntime, device: GPUDevice) {
  blueNoiseNow(device)
  if (!blueNoisePending(device)) return
  const landing = blueNoiseTextures(device)
  if (told.get(rt) === landing) return
  told.set(rt, landing)
  const tell = () => rt.run.gate.resourcesChanged(CAUSE.blueNoiseLanded)
  landing.then(tell, tell)
}
