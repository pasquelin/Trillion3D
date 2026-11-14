import test from 'node:test'
import { reportsIn } from '../../diagnostic/events/thrown.fixture.ts'
import assert from 'node:assert/strict'
import { claimGpuDevice } from './deviceOwners.ts'
import {
  armQueue,
  disarmQueue,
  sendHeldWork,
  hookSession,
  namesNoSession,
  rawEncoder,
  sharedGpuDevice,
  tagsIn,
} from './sessionHandle.ts'
import { installGpuDeviceLedger } from './deviceLedger.ts'
import { validated } from './errorScope.ts'
import { generateMaterialMips } from '../../materials/texture/mipBatch.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner, untag } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

test('every object a session creates names it; the device names none', () => {
  const gpu = fakeDevice(BACKEND)
  const { device: handle, tag } = claimGpuDevice(gpu.device, deviceOwner())
  assert.equal(sharedGpuDevice(handle), gpu.device)
  assert.equal(handle.limits, gpu.device.limits)
  // Detached, a creation still runs on the device, which refuses any other `this`.
  const { createTexture } = handle
  createTexture({
    size: [1, 1],
    format: 'r8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING,
    label: 'hdr',
  })
  const [label] = gpu.labels
  assert.equal(label, `hdr ${tag}`)
  assert.equal(untag(label), 'hdr')
  assert.deepEqual(tagsIn(`[TextureView of Texture "${label}"]`), tagsIn(tag))
  handle.createCommandEncoder()
  gpu.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE, label: 'raw' })
  assert.deepEqual(gpu.labels.slice(1), [tag, 'raw'])
  // The render bundles a frame records (`renderBundles.ts`) are the session's too.
  handle.createRenderBundleEncoder({ label: 'slots', colorFormats: ['r32uint'] })
  assert.equal(gpu.labels.at(-1), `slots ${tag}`)
})

test("the tagged label rides on the caller's own descriptor for the call only", () => {
  const gpu = fakeDevice(BACKEND)
  const { device: handle, tag } = claimGpuDevice(gpu.device, deviceOwner())
  const mine = { label: 'frame' },
    unlabelled = { size: 4, usage: GPUBufferUsage.STORAGE }
  handle.createCommandEncoder(mine)
  handle.createBuffer(unlabelled)
  assert.deepEqual(gpu.given, [mine, unlabelled], 'no copy')
  assert.deepEqual(gpu.labels, [`frame ${tag}`, tag])
  assert.deepEqual([mine, 'label' in unlabelled], [{ label: 'frame' }, false])
})

// A resource made again as another was — its label read back off it (`bufferLike`) — names the
// session once: where each remake tagged it again, a table remade at every compaction of the
// ranks wore a label one tag longer each time, a new name in the ledger each time.
test('a label that names the session already is tagged no further', () => {
  const gpu = fakeDevice(BACKEND)
  const { device: handle, tag } = claimGpuDevice(gpu.device, deviceOwner())
  const usage = GPUBufferUsage.STORAGE
  handle.createBuffer({ label: 'table', size: 4, usage })
  // As a device reads it back off the first: tagged (the kit's resources keep it untagged).
  handle.createBuffer({ label: `table ${tag}`, size: 4, usage })
  assert.deepEqual(gpu.labels, [`table ${tag}`, `table ${tag}`])
})

test('a released handle is inert: its creations abort, its queue writes nothing', async () => {
  const gpu = fakeDevice(BACKEND)
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  const { queue } = claim.device
  const buffer = claim.device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST })
  queue.writeBuffer(buffer, 0, new Uint8Array(4))
  claim.release()
  assert.throws(() => claim.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE }), {
    name: 'AbortError',
  })
  assert.throws(() => claim.device.createCommandEncoder(), { name: 'AbortError' })
  queue.writeBuffer(buffer, 0, new Uint8Array(4))
  queue.writeTexture({ texture: buffer as never }, new Uint8Array(4), {}, [1])
  queue.copyExternalImageToTexture({} as never, {} as never, [1])
  queue.submit([])
  // Its teardown may still wait for what it submitted.
  await queue.onSubmittedWorkDone()
  assert.deepEqual([gpu.writes.length, gpu.textureWrites.length, gpu.submits.length], [1, 0, 0])
})

test("a session released inside a validation scope closes it: the next one's error reaches the device", async () => {
  const gpu = fakeDevice(BACKEND)
  const first = claimGpuDevice(gpu.device, deviceOwner())
  const building = validated(first.device, async () => {
    await Promise.resolve()
    return first.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE })
  })
  first.release()
  await assert.rejects(building, { name: 'AbortError' })
  assert.equal(gpu.scopes.length, 0, 'every scope pushed is popped')
  // A released handle opens no scope, and closes none of another's.
  first.device.pushErrorScope('validation')
  assert.equal(await first.device.popErrorScope(), null)
  assert.equal(gpu.scopes.length, 0)
  const next = deviceOwner()
  const { tag } = claimGpuDevice(gpu.device, next)
  gpu.raise(`[Queue] Submit failed.\n - While calling [Queue].Submit([[CommandBuffer "${tag}"]])`)
  assert.deepEqual(next.reasons, ['uncaptured-error'])
})

test('the ledger, on the handle, counts by the label as the engine wrote it, the shared caches once', () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const { device: handle } = claimGpuDevice(gpu.device, deviceOwner())
  const caches = installGpuDeviceLedger(gpu.device, { counts: namesNoSession })
  const ledger = installGpuDeviceLedger(handle, { base: caches })
  handle.createBuffer({ size: 8, usage: GPUBufferUsage.STORAGE, label: 'page table' })
  // A working texture's whole chain, read and stored by the reduction (`materials/virtual/scratch.ts`).
  const texture = handle.createTexture({
    size: [4, 4],
    format: 'rgba8unorm',
    mipLevelCount: 3,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
  })
  // What the device keeps for every session is created on it, untagged, and counted by its ledger.
  generateMaterialMips(handle, [{ texture, format: 'rgba8unorm', width: 4, height: 4 }])
  assert.ok(gpu.labels.includes('Trillion3D texture mips uniforms'))
  const { byLabel } = ledger.snapshot()
  assert.equal(byLabel['page table'], 8)
  assert.equal(
    byLabel['Trillion3D texture mips uniforms'],
    // Three aligned blocks, made at the size they ask (`heldBuffers.grow`, `sizedBuffer.ts`).
    768,
    'one aligned uniform per level',
  )
  // The reduction keeps nothing but its uniforms: no coverage bins.
  assert.deepEqual(Object.keys(caches.snapshot().byLabel), ['Trillion3D texture mips uniforms'])
})

test("a session's door: no hook, the device's own encoder and a submit told no one; a hook makes them, the raw door skips it", () => {
  const gpu = fakeDevice(BACKEND)
  const { device: handle } = claimGpuDevice(gpu.device, deviceOwner())
  const made: (string | undefined)[] = [],
    told: GPUCommandBuffer[] = []
  const closed = handle.createCommandEncoder({ label: 'tiles' })
  handle.queue.submit([closed.finish()])
  assert.deepEqual([made, told], [[], []], 'closed: nothing made beside the encoder')
  assert.ok(
    hookSession(handle, {
      encoder: (descriptor) => (made.push(descriptor?.label), rawEncoder(handle, descriptor)),
      submitted: (buffers) => void appendAll(told, buffers),
    }),
  )
  const buffer = handle.createCommandEncoder({ label: 'tiles' }).finish()
  handle.queue.submit([buffer])
  rawEncoder(handle, { label: 'image' })
  assert.deepEqual(made, ['tiles'], "the raw door's encoder is not the hook's")
  assert.deepEqual(told, [buffer])
  hookSession(handle, null)
  handle.createCommandEncoder({ label: 'tiles' })
  assert.equal(made.length, 1, 'the hook taken off')
  assert.equal(hookSession(gpu.device, null), false, 'a device that is no handle has no door')
})

/** A session on a kit device with buffers named and what its hook heard, in the queue's order. */
function armedSession() {
  const gpu = fakeDevice(BACKEND)
  const claim = claimGpuDevice(gpu.device, deviceOwner()),
    handle = claim.device
  const told: string[] = [],
    names = new Map<GPUCommandBuffer, string>()
  hookSession(handle, {
    encoder: (descriptor) => rawEncoder(handle, descriptor),
    submitted: (buffers) => {
      for (const buffer of buffers) told.push(names.get(buffer)!)
    },
  })
  const submitted = (name: string) => {
    const buffer = handle.createCommandEncoder().finish()
    names.set(buffer, name)
    handle.queue.submit([buffer])
  }
  return { gpu, claim, handle, told, submitted }
}

test("what is armed on a session's queue goes once ahead of its next submit or wait, in the order armed", async () => {
  const { gpu, handle, told, submitted } = armedSession()
  armQueue(handle, () => submitted('first'))
  armQueue(handle, () => submitted('second'))
  submitted('reader')
  assert.deepEqual(told, ['first', 'second', 'reader'])
  assert.equal(gpu.submits.length, 3)
  armQueue(handle, () => submitted('before the wait'))
  await handle.queue.onSubmittedWorkDone()
  assert.equal(told.at(-1), 'before the wait')
  handle.queue.submit([])
  assert.equal(gpu.submits.length, 5, 'it went once')
})

test('what is disarmed, or cannot send yet and does not arm itself again, goes no more', () => {
  const { handle } = armedSession()
  let asked = 0
  const send = () => void asked++
  armQueue(handle, send)
  disarmQueue(handle, send)
  handle.queue.submit([])
  assert.equal(asked, 0)
  const again = () => {
    asked++
    if (asked < 2) armQueue(handle, again)
  }
  armQueue(handle, again)
  handle.queue.submit([])
  handle.queue.submit([])
  handle.queue.submit([])
  assert.equal(asked, 2)
})

test('a released session sends nothing ahead of a submit or a wait; a device that is no handle has no door', async () => {
  const { gpu, claim, handle } = armedSession()
  let asked = 0
  armQueue(handle, () => void asked++)
  claim.release()
  handle.queue.submit([])
  await handle.queue.onSubmittedWorkDone()
  assert.equal(asked, 0)
  assert.equal(
    armQueue(gpu.device, () => void asked++),
    false,
  )
  gpu.device.queue.submit([])
  assert.equal(asked, 0)
})

test('work held back goes at once on asking, ahead of no submit; a released session sends none', () => {
  const { claim, handle, told, submitted } = armedSession()
  armQueue(handle, () => submitted('held'))
  sendHeldWork(handle)
  assert.deepEqual(told, ['held'])
  let asked = 0
  armQueue(handle, () => void asked++)
  claim.release()
  sendHeldWork(handle)
  assert.equal(asked, 0)
})

test('a send that throws fails neither the submit it goes ahead of nor the sends after it', (t) => {
  const { handle, told, submitted } = armedSession()
  const report = reportsIn(t)
  armQueue(handle, () => {
    throw new Error('the send')
  })
  armQueue(handle, () => submitted('second'))
  submitted('reader')
  assert.deepEqual(told, ['second', 'reader'])
  assert.match(String(report.reported[0]), /the send/, 'reported as an uncaught error is')
  assert.match(report.lines()[0], /held back for the queue failed/)
})
