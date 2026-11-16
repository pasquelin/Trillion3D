// The screen-space march of a light (`encodeBendContactShadow`): its dispatches read their
// parameters through one group over the light's output, at a dynamic offset a dispatch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { bendStages, encodeBendContactShadow, type BendInputs } from './bendPass.ts'

const SIZE = 64
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** A device whose kernels are compiled, and the inputs of a light in the middle of a `SIZE`² view. */
async function marching() {
  const made = fakeDevice()
  const { device } = made
  await Promise.all(bendStages(device).map((stage) => stage.prepare()))
  const texture = (format: GPUTextureFormat, usage: number, layers = 1) =>
    device.createTexture({ size: [SIZE, SIZE, layers], format, usage })
  const inputs: BendInputs = {
    depth: texture('depth32float', GPUTextureUsage.TEXTURE_BINDING).createView(),
    flags: texture('r32uint', GPUTextureUsage.TEXTURE_BINDING, 2).createView({
      dimension: '2d-array',
    }),
    output: texture('r32float', GPUTextureUsage.STORAGE_BINDING).createView(),
    size: [SIZE, SIZE],
    projection: [0, 0, 0.5, 1],
    casting: 0,
    nonCasting: 1,
    min: [0, 0],
    max: [SIZE - 1, SIZE - 1],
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
