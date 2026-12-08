import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createPagedShadowMarking } from './markingPass.ts'
import { createPagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'

/** A marking over a fake device and a compute pass that records the pipelines it sets and the
 *  dispatches it makes into `steps`; `passWith` adds the pass methods a test reads on top. */
export function recordingMarking() {
  const fake = fakeDevice({ limits: { maxStorageBufferBindingSize: 1 << 27 } })
  const { device } = fake
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: 256,
  })
  const marking = createPagedShadowMarking(device, res)
  const steps: string[] = []
  const passWith = (methods: object) =>
    ({
      setPipeline: (p: { entryPoint: string }) => steps.push(p.entryPoint),
      setBindGroup() {},
      dispatchWorkgroups: () => void steps.push('dispatch'),
      ...methods,
    }) as unknown as GPUComputePassEncoder
  return { fake, device, res, marking, steps, passWith }
}

/** A frame of `mapCount` maps in perspective whose first bin, of all the lights and of the
 *  directional ones alone, holds one page: the least frame the marking encodes. */
export function oneBinFrame(mapCount = 1) {
  const bin = { offset: 0, count: 1 },
    none = { offset: 0, count: 0 }
  return {
    mapCount,
    claimed: mapCount,
    singleMaps: mapCount,
    perspective: true,
    perPage: {
      ids: new Uint32Array(2),
      all: [bin, none, none, none],
      directionalOnly: [bin, none, none, none],
    },
  }
}

/** The fields of a `size`² view at the origin with one sun map and no light grid cell, its light
 *  lists the buffers `buffer` names. */
export const markingView = (size: number, buffer: (name: string) => GPUBuffer) => ({
  gridCells: 0,
  viewRectMin: [0, 0],
  viewSize: [size, size],
  sunMapCount: 1,
  viewToClip: new Float32Array(16),
  viewToShifted: new Float32Array(16),
  originShift: [0, 0, 0],
  ...{
    directLights: buffer('lights'),
    tileLights: buffer('tileLights'),
    lightGrid: buffer('grid'),
  },
  ...{ lightPagedShadowIds: buffer('ids'), sunMapIds: buffer('suns') },
})
