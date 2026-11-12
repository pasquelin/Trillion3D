// The air's transmittance and multiple-scattering tables are built when the air is set, for its
// version once the frame that builds them is submitted (`commitOnSubmit`): an atmosphere written in
// the frame a glass first asks its shadow, that frame dropped, built nothing, and the next image
// builds them — where the version recorded as the frame was encoded left the sky and the haze read
// through the air before until the air was set again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { createAirEncoder, type AirInputs } from './encode.ts'
import type { AirResources } from './resources.ts'

/** The air's work over resources that name nothing; `image` encodes one image of the air's
 *  `version`, submits or drops it, and says whether it built the tables. */
function air() {
  const buffer = {} as GPUBuffer,
    view = {} as GPUTextureView,
    side = { on: true, width: 8, height: 8 }
  const resources = {
    frameBuffer: buffer,
    cloudShadowNone: { block: buffer, maps: [view, view], ao: view },
    tables: { transmittance: { view }, multiScatter: { view }, skyView: { view } },
    sampler: {},
    hazeVolume: view,
    shape: {
      transmittance: side,
      multiScatter: side,
      skyView: side,
      aerial: { width: 8, slices: 8 },
    },
    pass: (name: string) => ({ program: name, layout: {}, pipeline: { get: () => ({ name }) } }),
    group: () => ({}),
  } as unknown as AirResources
  const device = { queue: { writeBuffer: () => undefined } } as unknown as GPUDevice
  const work = createAirEncoder(device, resources)
  const inputs: AirInputs = {
    buffer,
    version: 0,
    frame: new Float32Array(4),
    maps: {
      pageTable: buffer,
      projectionData: buffer,
      uniforms: buffer,
      pool: buffer,
      view: buffer,
    },
    separate: false,
    capture360: false,
  }
  return function image(version: number, submitted: boolean) {
    const ran: string[] = []
    const encoder = {
      beginComputePass: () => ({
        setPipeline: ({ name }: { name: string }) => void ran.push(name),
        setBindGroup: () => undefined,
        dispatchWorkgroups: () => undefined,
        end: () => undefined,
      }),
    } as unknown as GPUCommandEncoder
    inputs.version = version
    work.encode(encoder, inputs)
    if (submitted) commitSubmitted(encoder)
    else dropSubmitted(encoder)
    return ran.includes('transmittance') && ran.includes('multiScatter')
  }
}

test('the air’s tables a frame dropped built are built again by the next image, kept once an image submitted built them', () => {
  const image = air()
  assert.equal(image(1, true), true, 'the first image builds them')
  assert.equal(image(1, true), false, 'kept')
  assert.equal(image(2, false), true, 'the air set: built, then the frame dropped')
  assert.equal(image(2, true), true, 'built again: the frame dropped built nothing')
  assert.equal(image(2, true), false, 'kept')
})
