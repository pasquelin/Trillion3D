import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { pipelinesSettled } from '../../../lighting/deferred/compileLedger.ts'
import { encodePagedShadowAfterRaster } from './pageManagementEncode.ts'
import type { PagedShadowResourceOptions } from '../../../lighting/shadows/pagedShadow/layout.ts'
import {
  createPagedShadowResources,
  type PagedShadowResources,
} from '../../../lighting/shadows/pagedShadow/resources.ts'

/** A frame's post render (`encodePagedShadowAfterRaster`) of `mapCount` maps encoded twice on a device
 *  granting ten storage buffers a stage, once its pipelines are compiled: `ready` sees the resources
 *  first. */
export async function afterRasterTwice(
  layout: PagedShadowResourceOptions,
  mapCount: number,
  ready: (res: PagedShadowResources) => void = () => {},
) {
  const fake = fakeDevice({
    limits: { maxStorageBuffersPerShaderStage: 10, maxStorageBufferBindingSize: 1 << 27 },
  })
  const res = createPagedShadowResources(fake.device, layout)
  ready(res)
  const options = { stats: false, lruAllocation: false, fullClears: false }
  const frame = {
    ...{ device: fake.device, mapCount },
    options: { ...options, skipDynamicInvalidation: false },
  }
  const encode = () => {
    const steps = new ComputeRun().begin(fake.device.createCommandEncoder())
    encodePagedShadowAfterRaster(steps, res, frame)
    steps.end()
  }
  // The first frame asks the pipelines, which compile before the next.
  encode()
  await pipelinesSettled(fake.device)
  encode()
  return { fake, res }
}
