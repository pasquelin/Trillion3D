import test from 'node:test'
import assert from 'node:assert/strict'
import { claimGpuDevice } from './deviceOwners.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

// As the implementation writes it: the object at fault by its type and its label, in quotes.
const destroyed = (label: string) =>
  `[Buffer "${label}"] is destroyed.\n - While calling [Buffer "${label}"].MapAsync(MapMode::Read, 0, 64).`

test("an error of a closed session's object is a warning, never the next one's loss", (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const gpu = fakeDevice(BACKEND),
    { device } = gpu
  const first = deviceOwner(),
    second = deviceOwner()
  const closing = claimGpuDevice(device, first)
  closing.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE, label: 'DAG readback' })
  const old = gpu.labels.at(-1)!
  // The next session opens while the closing one's read is still queued.
  const next = claimGpuDevice(device, second)
  closing.release()
  assert.equal(gpu.raise(destroyed(old)), false, 'the browser keeps its own line')
  gpu.raise(destroyed(old))
  assert.deepEqual([first.errors, second.errors], [[], []])
  assert.equal(second.closed.length, 2)
  assert.equal(warned.mock.callCount(), 2, 'one line per error')
  // One of its own objects: the live session's.
  next.device.createTexture({
    size: [1, 1],
    format: 'r8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const mine = gpu.labels.at(-1)!
  gpu.raise(`[TextureView of Texture "${mine}"] is invalid`)
  assert.deepEqual(second.reasons, ['uncaptured-error'])
  assert.deepEqual(first.errors, [])
})

test('an error naming no session is a warning to every live one, and abandons none', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const gpu = fakeDevice(BACKEND),
    { device } = gpu
  // Two worlds on one device (the engine's, or the page's given to both).
  const [left, right] = [deviceOwner(), deviceOwner()]
  const [leftClaim] = [claimGpuDevice(device, left), claimGpuDevice(device, right)]
  // The page's own work on its device, a canvas configured on the device itself: no tag.
  gpu.raise('[Queue] Submit failed')
  gpu.raise('Out of memory', new GPUOutOfMemoryError('Out of memory'))
  assert.deepEqual([left.errors, right.errors], [[], []], 'no world abandons its device')
  assert.deepEqual(right.unowned, ['[Queue] Submit failed', 'Out of memory'])
  assert.deepEqual(left.unowned, right.unowned)
  assert.equal(warned.mock.callCount(), 2, 'one line per error')
  // What names one world's object is that world's alone, each world once.
  leftClaim.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE, label: 'lane' })
  const lane = gpu.labels.at(-1)!
  gpu.raise(`[Buffer "${lane}"] is invalid.\n - While calling [Buffer "${lane}"].Unmap().`)
  assert.deepEqual([left.reasons, right.errors], [['uncaptured-error'], []])
  // The device's own loss reaches every world.
  gpu.lose({ reason: 'unknown', message: 'driver reset' })
  await Promise.resolve()
  assert.deepEqual([left.losses, right.losses], [['unknown'], ['unknown']])
})

test('with no session live, the last error of a closed one waits for the next claim', (t) => {
  t.mock.method(console, 'warn', () => {})
  const gpu = fakeDevice(BACKEND),
    { device } = gpu
  const closing = claimGpuDevice(device, deviceOwner())
  closing.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE, label: 'readback' })
  const old = gpu.labels.at(-1)!
  closing.release()
  gpu.raise(`${destroyed(old)} first`)
  gpu.raise(`${destroyed(old)} last`)
  const next = deviceOwner(),
    later = deviceOwner()
  claimGpuDevice(device, next)
  claimGpuDevice(device, later)
  assert.equal(next.closed.length, 1)
  assert.match(next.closed[0], /last$/)
  assert.deepEqual([next.errors, later.closed], [[], []])
})

test("running out of memory is the live sessions' loss, unless it names a closed one's object", (t) => {
  t.mock.method(console, 'warn', () => {})
  const gpu = fakeDevice(BACKEND),
    { device } = gpu
  const first = deviceOwner(),
    second = deviceOwner()
  const closing = claimGpuDevice(device, first)
  const live = claimGpuDevice(device, second)
  closing.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE, label: 'pages' })
  const old = gpu.labels.at(-1)!
  closing.release()
  const named = `[Buffer "${old}"] out of memory`
  gpu.raise(named, new GPUOutOfMemoryError(named))
  live.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE, label: 'pages' })
  const own = `[Buffer "${gpu.labels.at(-1)!}"] out of memory`
  gpu.raise(own, new GPUOutOfMemoryError(own))
  assert.deepEqual([second.reasons, second.closed.length], [['out-of-memory'], 1])
})

test('a claim on a device already lost is lost at once; a released one hears no loss', async () => {
  const gpu = fakeDevice(BACKEND),
    { device } = gpu
  const closed = deviceOwner(),
    live = deviceOwner()
  claimGpuDevice(device, closed).release()
  claimGpuDevice(device, live)
  gpu.lose({ reason: 'destroyed', message: 'destroyed' })
  await Promise.resolve()
  assert.deepEqual([closed.losses, live.losses], [[], ['destroyed']])
  const late = deviceOwner()
  claimGpuDevice(device, late)
  assert.deepEqual(late.losses, ['destroyed'], 'before the claim returns')
})

test("a released session's handle is let go while its device lives on, the first claim's too", async () => {
  const { device } = fakeDevice(BACKEND)
  const handle = (() => {
    const claim = claimGpuDevice(device, deviceOwner())
    claim.release()
    return new WeakRef(claim.device)
  })()
  assert.ok(await collectUntil(() => !handle.deref()), "the device's listeners name it no more")
  assert.ok(device.lost, 'the device itself still held')
})
