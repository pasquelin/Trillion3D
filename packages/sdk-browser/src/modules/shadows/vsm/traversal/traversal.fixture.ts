// The shadow views' descent tests share a recording device and the resources of a set of suns.
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createVsmResources } from '../../../../lighting/shadows/vsm/resources.ts'
import { recordingRaster } from '../../../../lighting/shadows/vsm/recordingRaster.fixture.ts'

export const LIMITS = { maxStorageBufferBindingSize: 1 << 27, maxBufferSize: 1 << 27 }

/** A recording device, the resources of a set of suns at 256 pages, the recording raster, and the
 *  lights of one sun's seventeen maps. */
export function sunSet() {
  const fake = fakeDevice({ limits: LIMITS })
  const res = createVsmResources(fake.device, {
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: 256,
  })
  const raster = recordingRaster(fake.device, 1000)
  const lights = [{ kind: 'directional' as const, firstId: 0, count: 17 }]
  return { fake, res, raster, lights }
}
