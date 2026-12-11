// A cloud material let go while its textures are still made gives each one back: those already
// made retired with the image that may bind them, gone at the next drain, and each one made after
// gone as it is made. Before, a texture made ahead of a kernel still compiling was let go only once
// all five landed, so a session closed meanwhile left it to the close's sweep.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { turn } from '../../../frame/slots/passSlot.fixture.ts'
import { createCloudMaterialGpu } from './materialGpu.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { stepUntil } from '../../../../../../tests/kit/turns.ts'

const NOISE = 'Trillion3D cloud noise volume'
/** The material's five textures, by their labels. */
const FIVE = [
  'noise volume',
  'layout pattern',
  'height profile',
  'global mask',
  'lightning volume',
].map((name) => `Trillion3D cloud ${name}`)

test('a material let go while its kernels compile gives back the textures made, then each one made after', async () => {
  const { device, textures, destroyed } = fakeDevice()
  // The generators' kernels held until `land`: the files' textures are made meanwhile.
  let land = () => {}
  const landed = new Promise<void>((resolve) => (land = resolve))
  const compile = device.createComputePipelineAsync.bind(device)
  device.createComputePipelineAsync = async (descriptor) => {
    await landed
    return compile(descriptor)
  }
  const material = createCloudMaterialGpu(device, () => {}, 8, NO_GATE)
  const clouds = () => textures.filter(({ label }) => label?.startsWith('Trillion3D cloud'))
  await stepUntil(() => clouds().some(({ label }) => label === NOISE), 2000, turn)
  const early = clouds()
  assert.ok(
    early.some(({ label }) => label === NOISE),
    'the noise volume made, the kernels held',
  )
  material.dispose()
  assert.equal(material.entries, undefined)
  assert.ok(
    early.every((texture) => !destroyed.includes(texture)),
    'retired, never destroyed under an image',
  )
  destroyRetired(device)
  assert.ok(
    early.every((texture) => destroyed.includes(texture)),
    'given back at the drain',
  )
  land()
  const standing = () => clouds().filter((texture) => !destroyed.includes(texture))
  const allMade = () => FIVE.every((label) => clouds().some((texture) => texture.label === label))
  // Until every texture is made, not only until none stands: none stands from the drain on, before
  // the kernels landed and the others were made.
  await stepUntil(() => allMade() && !standing().length, 2000, turn)
  assert.ok(allMade(), 'the five made')
  assert.ok(clouds().length > early.length, 'textures made after the material was let go')
  assert.deepEqual(
    standing().map(({ label }) => label),
    [],
    'each made after it was let go goes at once',
  )
})
