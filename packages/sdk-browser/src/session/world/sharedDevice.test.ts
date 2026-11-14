// Every world that names no device draws on the engine's one device, as the reference renders every
// viewport with one: asked once, kept while a world draws on it, given back with the last; a loss
// reaches each world, which reopens on the next device; a device refused for good is handed to no
// later world. A page's own device is shared by the worlds given it and destroyed by none of them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { holdWorldDevice, REGRANT_WAITS_MS, STEADY_MS, type DeviceClock } from './device.ts'
import { pageWorldDevice, shareWorldDevice } from './sharedDevice.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

/** `n` devices granted in turn, how many were asked, and the engine's holder over them on a clock
 *  whose waits end at once (`clock.waits` the waits asked). */
function engineDevices(n: number) {
  const devices = Array.from({ length: n }, () => fakeDevice())
  const asked = { count: 0 },
    at = { now: 0 },
    waits: number[] = []
  const clock: DeviceClock = { now: () => at.now, wait: async (ms) => void waits.push(ms) }
  const probe = async () => {
    const granted = devices[asked.count++]
    if (!granted) throw new Error('WEBGPU_UNAVAILABLE: none granted again')
    return granted.device as unknown as GPUDevice
  }
  const hold = (told: (lostAt: number) => void) => holdWorldDevice(told, probe, clock)
  return { devices, asked, at, waits, hold }
}

/** Lets the timers and promises a loss starts settle, until `until`. */
async function settle(until: () => boolean) {
  for (let turn = 0; turn < 50 && !until(); turn++) await new Promise((r) => setTimeout(r, 1))
}

test('two worlds draw on one device, asked once, given back with the last world', async () => {
  const { devices, asked, hold } = engineDevices(2)
  const first = shareWorldDevice(() => {}, hold)
  const second = shareWorldDevice(() => {}, hold)
  await Promise.all([first.ready, second.ready])
  assert.equal(asked.count, 1, 'one device asked for both worlds')
  assert.equal(first.gpuDevice, devices[0].device)
  assert.equal(second.gpuDevice, first.gpuDevice, 'the same device object')
  first.dispose()
  first.dispose()
  assert.ok(!devices[0].destroyed.includes(devices[0].device), 'kept while a world draws on it')
  assert.equal(second.gpuDevice, devices[0].device)
  second.dispose()
  assert.ok(devices[0].destroyed.includes(devices[0].device), 'given back with the last world')
  const third = shareWorldDevice(() => {}, hold)
  await third.ready
  assert.equal(third.gpuDevice, devices[1].device, 'a world after the last asks a device anew')
  third.dispose()
})

test('a loss reaches every world on the device, and each draws on the next one', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { devices, asked, at, waits, hold } = engineDevices(2)
  const told: string[] = []
  const first = shareWorldDevice(() => told.push('first'), hold)
  const second = shareWorldDevice(() => told.push('second'), hold)
  await first.ready
  at.now = STEADY_MS + 1
  devices[0].lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => told.length === 2)
  assert.deepEqual(told.sort(), ['first', 'second'], 'each world reopens')
  await second.pending
  assert.deepEqual(waits, [REGRANT_WAITS_MS[0]], 'one wait for the device they share')
  assert.equal(asked.count, 2, 'one device asked again for both')
  assert.equal(first.gpuDevice, devices[1].device)
  assert.equal(second.gpuDevice, devices[1].device)
  first.dispose()
  second.dispose()
})

test('a device refused for good is handed to no later world', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { devices, asked, hold } = engineDevices(2)
  const lost = shareWorldDevice(() => {}, hold)
  await lost.ready
  devices[0].lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => asked.count === 2)
  devices[1].lose({ reason: 'unknown', message: 'Insufficient Memory' })
  await settle(() => asked.count === 3)
  await assert.rejects(lost.pending, /none granted again/)
  const later = shareWorldDevice(() => {}, hold)
  await assert.rejects(later.ready, /none granted again/)
  assert.equal(asked.count, 4, 'the later world asked a device of its own')
  lost.dispose()
  later.dispose()
})

test("the page's device: shared, destroyed by no world; lost, they fail by name", async () => {
  const page = fakeDevice()
  const device = page.device as unknown as GPUDevice
  const told: number[] = []
  const first = pageWorldDevice(
    device,
    (at) => told.push(at),
    () => 7,
  )
  const second = pageWorldDevice(
    device,
    (at) => told.push(at),
    () => 7,
  )
  await Promise.all([first.ready, second.ready])
  assert.equal(first.gpuDevice, device)
  assert.equal(second.gpuDevice, device)
  first.dispose()
  assert.ok(!page.destroyed.includes(page.device), 'a world never destroys the page device')
  page.lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => told.length > 0)
  assert.deepEqual(told, [7], 'the world still drawing is told, the disposed one is not')
  assert.equal(second.gpuDevice, undefined)
  await assert.rejects(
    second.pending,
    (error: Error & { code?: string; details?: { final?: boolean } }) =>
      error.code === 'WEBGPU_LOST' && error.details?.final === true,
  )
  second.dispose()
  assert.ok(!page.destroyed.includes(page.device))
})

/** A world drawing on `device`, disposed: what is left of its runtime, weakly held. */
function disposedWorld(device: GPUDevice) {
  const runtime = { scene: new Float64Array(1024) }
  const world = pageWorldDevice(device, () => void runtime.scene.fill(0))
  world.dispose()
  return new WeakRef(runtime)
}

test("a world disposed leaves nothing of itself on the page's device, which outlives it", async () => {
  const page = fakeDevice()
  // An editor's preview worlds, made and disposed on its one long-lived device.
  const left = Array.from({ length: 4 }, () => disposedWorld(page.device as unknown as GPUDevice))
  assert.ok(
    await collectUntil(() => left.every((runtime) => runtime.deref() === undefined)),
    'the device holds no disposed world',
  )
  // The device itself is still the page's, its `lost` still pending.
  assert.ok(!page.destroyed.includes(page.device))
})

test("a world disposed leaves no hearer of its own on the page's device, its clock let go", async () => {
  const page = fakeDevice()
  const device = page.device as unknown as GPUDevice
  const clock = (() => {
    const now = () => 7
    pageWorldDevice(device, () => {}, now).dispose()
    return new WeakRef(now)
  })()
  assert.ok(await collectUntil(() => !clock.deref()), "the device's loss reaches nothing of it")
  const told: number[] = []
  pageWorldDevice(
    device,
    (at) => told.push(at),
    () => 9,
  )
  page.lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => told.length > 0)
  assert.deepEqual(told, [9], 'a world drawing on it still hears the loss')
})

test("a world opened on the page's device after its loss is told it as the worlds before it were", async () => {
  const page = fakeDevice()
  const device = page.device as unknown as GPUDevice
  // A world drew on it when it was lost: the device's one hearer has heard its loss.
  const before: number[] = []
  pageWorldDevice(
    device,
    (at) => before.push(at),
    () => 3,
  )
  page.lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => before.length > 0)
  const told: number[] = []
  const late = pageWorldDevice(
    device,
    (at) => told.push(at),
    () => 5,
  )
  await settle(() => told.length > 0)
  assert.deepEqual(told, [5], 'told the loss, as a world drawing on it then was')
  assert.equal(late.gpuDevice, undefined, 'no device to draw on')
  await assert.rejects(
    late.pending,
    (error: Error & { code?: string }) => error.code === 'WEBGPU_LOST',
  )
})
