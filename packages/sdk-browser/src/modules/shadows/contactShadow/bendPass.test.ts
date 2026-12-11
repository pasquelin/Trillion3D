// The screen-space march of a light (`encodeBendContactShadow`): its dispatches read their
// parameters through one group over the light's output, at a dynamic offset a dispatch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BEND_MAX_LAYERS } from '../../../lighting/contactShadow/bendDispatches.ts'
import { bendTargetFor } from '../../../lighting/contactShadow/bendTarget.ts'
import { bendStages, encodeBendContactShadow, type BendInputs } from './bendPass.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'

const SIZE = 64
const IDENTITY = Array.from(IDENTITY_MATRIX4)

/** A device whose kernels are compiled, and the inputs of a light in the middle of a `SIZE`² view
 *  marched into the first layer of a view's array. */
async function marching() {
  const made = fakeDevice()
  const { device } = made
  await Promise.all(bendStages(device).map((stage) => stage.prepare()))
  const texture = (format: GPUTextureFormat, usage: number, layers = 1) =>
    device.createTexture({ size: [SIZE, SIZE, layers], format, usage })
  const inputs: BendInputs = {
    depth: texture('depth32float', GPUTextureUsage.TEXTURE_BINDING).createView(),
    flags: texture('r32uint', GPUTextureUsage.TEXTURE_BINDING).createView(),
    target: bendTargetFor({}, device, SIZE, SIZE, BEND_MAX_LAYERS),
    layer: 0,
    size: [SIZE, SIZE],
    projection: [0, 0, 0.5, 1],
    casting: 0,
    nonCasting: 1,
    source: [0, 0, 1, 0],
    length: -0.1,
    min: [0, 0],
    max: [SIZE - 1, SIZE - 1],
    inverseViewProjection: IDENTITY,
    camera: [0, 0, 0, 1],
    contact: [0, 0, -1, 1],
    viewToClip: IDENTITY,
    perspective: true,
    settings: { mode: 0, surfaceThickness: 0.1, fadeStart: 0, fadeLength: 1 },
  }
  return { ...made, inputs }
}

// Fails where a group is kept by slot of the parameters: each image's slots are new, so every
// image made the light's groups again until the slots came round.
test('a light marched at every image binds the group made at its first, whatever its slots', async () => {
  const { device, bindGroups, inputs } = await marching()
  const encoder = device.createCommandEncoder()
  assert.ok(encodeBendContactShadow(device, encoder, inputs), 'the light marched')
  const made = bindGroups.length
  assert.ok(made > 0, 'its group made')
  for (let image = 0; image < 100; image++) encodeBendContactShadow(device, encoder, inputs)
  assert.equal(bindGroups.length, made, 'no group made past the first image')
})

// Fails where the parameters are a ring the device's views share: past its slots in one image,
// a later march writes over an earlier one's before the image that reads it is submitted.
test("the marches of every view's layers before a submit each write their own parameters", async () => {
  const { device, writes, inputs } = await marching()
  const encoder = device.createCommandEncoder()
  for (let view = 0; view < 4; view++) {
    const target = bendTargetFor({}, device, SIZE, SIZE, BEND_MAX_LAYERS)
    for (let layer = 0; layer < BEND_MAX_LAYERS; layer++)
      assert.ok(encodeBendContactShadow(device, encoder, { ...inputs, target, layer }))
  }
  const sent = writes.map(({ buffer, offset, data }) => ({
    buffer,
    from: offset,
    to: offset + (data as ArrayBufferView).byteLength,
  }))
  assert.equal(sent.length, 4 * BEND_MAX_LAYERS, 'a write a march')
  for (let at = 0; at < sent.length; at++)
    for (let before = 0; before < at; before++) {
      const a = sent[at],
        b = sent[before]
      assert.ok(
        a.buffer !== b.buffer || a.to <= b.from || b.to <= a.from,
        `march ${at} writes over march ${before}'s parameters`,
      )
    }
})
