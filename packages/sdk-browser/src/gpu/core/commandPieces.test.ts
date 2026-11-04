import test from 'node:test'
import assert from 'node:assert/strict'
import { EncoderInPieces, submitWithPieces } from './commandPieces.ts'
import { claimGpuDevice } from './deviceOwners.ts'
import { hookSession, queueSubmits, rawEncoder } from './sessionHandle.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'

type Buffer = GPUCommandBuffer & { name: string }

/** Encoders that write down what they hold, named by their order, and a queue that writes down
 *  what it takes, one line a submit. */
function recording() {
  let made = 0
  const taken: string[][] = []
  const held = new Map<string, string[]>()
  const encoder = () => {
    const name = `e${made++}`
    const commands: string[] = []
    held.set(name, commands)
    return {
      beginComputePass: (d?: GPUComputePassDescriptor) => void commands.push(`c:${d?.label}`),
      beginRenderPass: (d: GPURenderPassDescriptor) => void commands.push(`r:${d.label}`),
      copyBufferToBuffer: () => void commands.push('copy'),
      resolveQuerySet: () => void commands.push('resolve'),
      finish: () => ({ name }),
    } as unknown as GPUCommandEncoder
  }
  const queue = {
    submit: (buffers: Iterable<GPUCommandBuffer>) =>
      taken.push([...buffers].map((b) => (b as Buffer).name)),
  } as unknown as GPUQueue
  return { encoder, queue, taken, held }
}

test('an encoder of one pass stays one command buffer, its submit untouched', () => {
  const { encoder, queue, taken } = recording()
  const pieces = new EncoderInPieces(encoder)
  pieces.beginComputePass({ label: 'only' })
  submitWithPieces(queue, [pieces.finish()])
  assert.deepEqual(taken, [['e0']])
})

test('each next pass opens a new command buffer, every one in its own submit', () => {
  const { encoder, queue, taken, held } = recording()
  const pieces = new EncoderInPieces(encoder)
  for (let pass = 0; pass < 3; pass++) pieces.beginComputePass({ label: `${pass}` })
  const last = pieces.finish()
  assert.deepEqual(taken, [], 'nothing leaves before the submit')
  submitWithPieces(queue, [last])
  assert.deepEqual(taken, [['e0'], ['e1'], ['e2']], 'oldest first, the last the buffer it answered')
  assert.deepEqual(held.get('e2'), ['c:2'])
})

test('a copy keeps its place: it stays in the piece of the pass before it', () => {
  const { encoder, queue, taken, held } = recording()
  const pieces = new EncoderInPieces(encoder)
  pieces.beginRenderPass({ label: 'first' } as never)
  pieces.copyBufferToBuffer({} as never, {} as never, 4)
  pieces.beginComputePass({ label: 'next' })
  pieces.resolveQuerySet({} as never, 0, 1, {} as never, 0)
  const last = pieces.finish()
  assert.deepEqual(held.get('e1'), ['c:next', 'resolve'])
  assert.equal(held.get('e0')?.at(-1), 'copy')
  submitWithPieces(queue, [last])
  assert.deepEqual(taken, [['e0'], ['e1']])
})

test('an encoder whose next piece aborts stays open, finished once, by its own finish', () => {
  let made = 0
  let finished = 0
  const pieces = new EncoderInPieces(() => {
    if (made++) throw new DOMException('released', 'AbortError')
    return {
      beginComputePass: () => undefined,
      finish: () => (finished++, {}),
    } as unknown as GPUCommandEncoder
  })
  pieces.beginComputePass()
  assert.throws(() => pieces.beginComputePass(), { name: 'AbortError' })
  assert.equal(finished, 0)
  pieces.finish()
  assert.equal(finished, 1)
})

test('several buffers leave in the order given, each after its own pieces', () => {
  const { encoder, queue, taken } = recording()
  const one = new EncoderInPieces(encoder)
  one.beginComputePass()
  one.beginComputePass()
  const plain = encoder().finish()
  const oneLast = one.finish()
  submitWithPieces(queue, [plain, oneLast])
  assert.deepEqual(taken, [['e2'], ['e0'], ['e1']])
})

/** The kit's device, stated as one of Apple's GPUs (`sessionHandle.ts`). */
function appleDevice() {
  const gpu = fakeDevice(BACKEND)
  Object.defineProperty(gpu.device, 'adapterInfo', { value: { vendor: 'apple' } })
  return gpu
}

test('another GPU keeps its encoder whole: nothing it was seen to refuse', () => {
  const gpu = fakeDevice(BACKEND)
  const { device: handle } = claimGpuDevice(gpu.device, deviceOwner())
  const encoder = handle.createCommandEncoder()
  encoder.beginComputePass().end()
  encoder.beginComputePass().end()
  handle.queue.submit([encoder.finish()])
  assert.equal(gpu.submits.length, 1)
})

test("a session's encoder is in pieces: writes made while encoding land before all of them", () => {
  const gpu = appleDevice()
  const { device: handle } = claimGpuDevice(gpu.device, deviceOwner())
  const before = queueSubmits(handle)!
  const encoder = handle.createCommandEncoder({ label: 'image' })
  encoder.beginComputePass().end()
  encoder.beginComputePass().end()
  const buffer = handle.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST })
  handle.queue.writeBuffer(buffer, 0, new Uint8Array(4))
  assert.equal(gpu.submits.length, 0, 'a cut sends nothing')
  handle.queue.submit([encoder.finish()])
  assert.equal(gpu.submits.length, 2, 'two command buffers')
  assert.ok(gpu.writes[0].seq < gpu.submits[0], 'the write lands before the first piece')
  assert.equal(queueSubmits(handle), before + 1, 'one submit of the session: what its count tells')
})

test('a session released while encoding aborts at its next piece, as at any creation, and sends nothing', () => {
  const gpu = appleDevice()
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  const encoder = claim.device.createCommandEncoder()
  encoder.beginComputePass().end()
  claim.release()
  assert.throws(() => encoder.beginComputePass(), { name: 'AbortError' })
  claim.device.queue.submit([encoder.finish()])
  assert.equal(gpu.submits.length, 0)
})

test('what times the work outside the images hears the last buffer once, the queue takes every piece', () => {
  const gpu = appleDevice()
  const { device: handle } = claimGpuDevice(gpu.device, deviceOwner())
  const heard: GPUCommandBuffer[][] = []
  hookSession(handle, {
    encoder: (descriptor) => rawEncoder(handle, descriptor),
    submitted: (buffers) => heard.push([...buffers]),
  })
  const encoder = handle.createCommandEncoder()
  encoder.beginComputePass().end()
  encoder.beginComputePass().end()
  const buffer = encoder.finish()
  handle.queue.submit([buffer])
  assert.deepEqual(heard, [[buffer]])
  assert.equal(gpu.submits.length, 2)
})
