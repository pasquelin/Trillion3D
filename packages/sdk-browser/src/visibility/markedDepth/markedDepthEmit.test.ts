// The marked depth's emission holds its bind groups for one session (`createMarkedDepthEmit`): two
// sessions drawn in turn each keep theirs, where groups shared by the module were made again at each
// call and kept a closed session's inputs; a session's close lets its groups go, and so do an image
// that emits nothing and a switch to the other variant, which keep no group naming inputs unbound.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { DEPTH_FORMAT } from '../../scene/targetFormats.ts'
import { createMarkedDepthEmit, type MarkedDepthInputs } from './markedDepthEmit.ts'
import { createMarkedDepthTargets } from './markedDepthTargets.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'

/** A session's inputs on `device`: its identifiers, the depth its view drew and its records. */
function inputsOf(device: GPUDevice): MarkedDepthInputs {
  const texture = (format: GPUTextureFormat) =>
    device
      .createTexture({
        size: { width: 4, height: 4 },
        format,
        usage: attachmentUsage(),
      })
      .createView()
  const buffer = () =>
    device.createBuffer({ size: 1024, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
  return {
    ids: texture('r32uint'),
    drawn: texture(DEPTH_FORMAT),
    pages: buffer(),
    placements: buffer(),
  }
}

test('two sessions drawn in turn each keep their groups, and a close lets its own go', async () => {
  const { device, bindGroups } = fakeDevice()
  const targets = createMarkedDepthTargets()
  targets.ensure(device, 4, 4, false)
  const first = createMarkedDepthEmit(),
    second = createMarkedDepthEmit()
  const a = inputsOf(device),
    b = inputsOf(device)
  const emit = (session: typeof first, inputs: MarkedDepthInputs) =>
    session.encode(device, device.createCommandEncoder(), targets, inputs)
  emit(first, a) // asks the pipeline
  await pipelinesSettled(device)
  const before = bindGroups.length
  emit(first, a)
  emit(second, b)
  emit(first, a)
  emit(second, b)
  assert.equal(bindGroups.length - before, 2, 'one group a session, kept across the other’s')
  first.release()
  emit(first, a)
  assert.equal(bindGroups.length - before, 3, 'the closed session’s group let go: made anew')
})

test('an image begins its pass on a kept descriptor, the target named for the pass alone', async () => {
  const { device } = fakeDevice()
  const targets = createMarkedDepthTargets()
  targets.ensure(device, 4, 4, false)
  const emit = createMarkedDepthEmit()
  const inputs = inputsOf(device)
  // The descriptors the emission hands its passes, as it hands them: the kit's records copy each
  // as a device takes it at the call (`taking`), so they are never the one handed twice.
  const handed: GPURenderPassDescriptor[] = []
  const encoderOf = () => {
    const encoder = device.createCommandEncoder()
    const begin = encoder.beginRenderPass.bind(encoder)
    encoder.beginRenderPass = (descriptor) => (handed.push(descriptor), begin(descriptor))
    return encoder
  }
  emit.encode(device, encoderOf(), targets, inputs) // asks the pipeline
  await pipelinesSettled(device)
  emit.encode(device, encoderOf(), targets, inputs)
  emit.encode(device, encoderOf(), targets, inputs)
  const [, second, third] = handed
  assert.equal(handed.length, 3, 'a pass an image')
  assert.equal(second, third, 'no descriptor made by an image')
  assert.equal(
    second!.depthStencilAttachment!.view,
    undefined,
    'the depth target let go once begun',
  )
})

test('an image that emits nothing lets its group go, and a mode switch the variant it stops binding', async () => {
  const { device, bindGroups } = fakeDevice()
  const depthOnly = createMarkedDepthTargets(),
    withStencil = createMarkedDepthTargets()
  depthOnly.ensure(device, 4, 4, false)
  withStencil.ensure(device, 4, 4, true)
  const emit = createMarkedDepthEmit()
  const inputs = inputsOf(device)
  const encode = (targets: typeof depthOnly, given: MarkedDepthInputs | undefined) =>
    emit.encode(device, device.createCommandEncoder(), targets, given)
  encode(depthOnly, inputs) // asks the depth pipeline
  encode(withStencil, inputs) // asks the stencil's
  await pipelinesSettled(device)
  encode(depthOnly, inputs)
  const made = bindGroups.length
  encode(depthOnly, inputs)
  assert.equal(bindGroups.length, made, 'kept while it is bound')
  encode(depthOnly, undefined)
  encode(depthOnly, inputs)
  assert.equal(bindGroups.length, made + 1, 'an image that drew no cluster let it go: made anew')
  encode(withStencil, inputs)
  assert.equal(bindGroups.length, made + 2, 'the stencil’s group')
  encode(depthOnly, inputs)
  assert.equal(
    bindGroups.length,
    made + 3,
    'the depth’s group was let go as the stencil’s was bound: made anew',
  )
})
