// The air's transmittance and multiple-scattering tables are built when the air is set, for its
// version once the frame that builds them is submitted (`commitOnSubmit`), and for the passes after
// them in that frame while it is open: an atmosphere written in the frame a glass first asks its
// shadow, that frame dropped, built nothing, and the next image builds them — where the version
// recorded as the frame was encoded left the sky and the haze read through the air before until the
// air was set again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { createAirEncoder, type AirInputs } from './encode.ts'
import type { AirResources } from './resources.ts'

/** The air's resources, naming nothing: each pass's pipeline is its name. */
function airResources(buffer: GPUBuffer) {
  const view = {} as GPUTextureView,
    side = { on: true, width: 8, height: 8 }
  return {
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
}

/** The air's work: `frame` makes an encoder that counts the tables' builds encoded into it, `encode`
 *  encodes the air's `version` into one, `image` encodes one image, submits or drops it, and says
 *  whether it built the tables. */
function air() {
  const buffer = {} as GPUBuffer
  const device = { queue: { writeBuffer: () => undefined } } as unknown as GPUDevice
  const work = createAirEncoder(device, airResources(buffer))
  const maps = { pageTable: buffer, projectionData: buffer, uniforms: buffer, pool: buffer }
  const inputs: AirInputs = {
    buffer,
    version: 0,
    frame: new Float32Array(4),
    maps: { ...maps, view: buffer },
    separate: false,
    capture360: false,
  }
  function frame() {
    let builds = 0
    const encoder = {
      beginComputePass: () => ({
        setPipeline: ({ name }: { name: string }) => void (name === 'transmittance' && builds++),
        setBindGroup: () => undefined,
        dispatchWorkgroups: () => undefined,
        end: () => undefined,
      }),
    } as unknown as GPUCommandEncoder
    return { encoder, builds: () => builds }
  }
  function encode(encoder: GPUCommandEncoder, version: number) {
    inputs.version = version
    work.encode(encoder, inputs)
  }
  function image(version: number, submitted: boolean) {
    const { encoder, builds } = frame()
    encode(encoder, version)
    if (submitted) commitSubmitted(encoder)
    else dropSubmitted(encoder)
    return builds() > 0
  }
  return { frame, encode, image }
}

test('the air’s tables a frame dropped built are built again by the next image, kept once an image submitted built them', () => {
  const { image } = air()
  assert.equal(image(1, true), true, 'the first image builds them')
  assert.equal(image(1, true), false, 'kept')
  assert.equal(image(2, false), true, 'the air set: built, then the frame dropped')
  assert.equal(image(2, true), true, 'built again: the frame dropped built nothing')
  assert.equal(image(2, true), false, 'kept')
})

test('the air’s tables built in an encoder still open serve its later asks; that encoder dropped, the next image builds them again', () => {
  const { frame, encode, image } = air()
  assert.equal(image(1, true), true)
  const open = frame()
  encode(open.encoder, 2)
  encode(open.encoder, 2)
  assert.equal(open.builds(), 1, 'built once for the passes after them in their encoder')
  dropSubmitted(open.encoder)
  assert.equal(image(2, true), true, 'that encoder dropped: built again')
})
