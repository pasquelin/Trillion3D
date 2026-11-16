import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createVsmMarking } from './markingPass.ts'
import { createVsmResources } from '../../../lighting/shadows/vsm/resources.ts'

/** A marking over a fake device and a compute pass that records the pipelines it sets and the
 *  dispatches it makes into `steps`; `passWith` adds the pass methods a test reads on top. */
export function recordingMarking() {
  const { device } = fakeDevice({ limits: { maxStorageBufferBindingSize: 1 << 27 } })
  const res = createVsmResources(device, { coverMode: 'suns', fullMapCapacity: 63, poolPages: 256 })
  const marking = createVsmMarking(device, res)
  const steps: string[] = []
  const passWith = (methods: object) =>
    ({
      setPipeline: (p: { entryPoint: string }) => steps.push(p.entryPoint),
      setBindGroup() {},
      dispatchWorkgroups: () => void steps.push('dispatch'),
      ...methods,
    }) as unknown as GPUComputePassEncoder
  return { device, res, marking, steps, passWith }
}
