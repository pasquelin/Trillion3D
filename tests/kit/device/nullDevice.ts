// The engine's device with no GPU behind it: Dawn in Node over its null backend, which validates all a driver's front end does — a WGSL
// text, a pipeline against its layouts, the limits and the features — and runs nothing. It needs no adapter, so the unit tests open it on
// any machine, the CI's included.
import { create, globals } from 'webgpu'
import { requestExplorerDevice } from '../../../packages/sdk-browser/src/session/gpuDevice.ts'

/** Dawn's entry, held to the end: its devices crash the process once it is collected. */
let gpu: GPU | undefined

/** The device the engine asks of the null backend's adapter (`requestExplorerDevice`), WebGPU's globals set on this process. */
export async function openNullDevice() {
  Object.assign(globalThis, globals)
  gpu ??= create(['backend=null'])
  const adapter = await gpu.requestAdapter()
  if (!adapter) throw new Error('no null backend in this build of Dawn')
  return requestExplorerDevice(adapter, [])
}
