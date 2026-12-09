import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** The strict minimum of a device for the temporal pass: every creation succeeds, nothing read. */
export const inertTaaDevice = () => fakeDevice().device

/** A compute pipeline as the fake device made it: its entry point and its constants. */
type MadePipeline = { entryPoint: string; constants?: Record<string, number> }

/** The compute pipelines `encoder`'s passes set from now on, in order, as the fake device made
 *  them. */
export function pipelinesSetIn(encoder: GPUCommandEncoder) {
  const seen: MadePipeline[] = []
  const begin = encoder.beginComputePass.bind(encoder)
  encoder.beginComputePass = (descriptor) => {
    const pass = begin(descriptor)
    const set = pass.setPipeline.bind(pass)
    pass.setPipeline = (pipeline) => {
      seen.push(pipeline as unknown as MadePipeline)
      set(pipeline)
    }
    return pass
  }
  return seen
}
