// Every world that names no device draws on the engine's one device:
// asked once, kept while a world draws on it and `DEVICE_REST_MS` after the last — a world made
// meanwhile draws on it —, given back then, as the page hides or as it is lost; a loss
// reaches each world, which reopens on the next device; a device refused for good is handed to no
// later world. A page's own device is shared by the worlds given it and destroyed by none of them.
// What a preparation holds for the next session is let go by a world's session, never by the
// preparation's own.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { holdWorldDevice, REGRANT_WAITS_MS, STEADY_MS, type DeviceClock } from './device.ts'
import {
  DEVICE_REST_MS,
  heldUntilOpened,
  holdUntilOpened,
  pageWorldDevice,
  shareWorldDevice,
} from './sharedDevice.ts'
import { fakePage } from './fakePage.fixture.ts'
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

/** Whether the `index`-th device of `devices` was given back. */
const givenBack = (devices: ReturnType<typeof engineDevices>['devices'], index: number) =>
  devices[index].destroyed.includes(devices[index].device)

test('two worlds draw on one device, asked once, given back as the page hides once none draws', async (t) => {
  const page = fakePage(t)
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
  assert.ok(!givenBack(devices, 0), 'kept a while after the last world')
  page.show('hidden')
  assert.ok(givenBack(devices, 0), 'given back as the page hides')
  page.show('visible')
  const third = shareWorldDevice(() => {}, hold)
  await third.ready
  assert.equal(third.gpuDevice, devices[1].device, 'a world after it asks a device anew')
  page.show('hidden')
  third.dispose()
  assert.ok(givenBack(devices, 1), 'a world disposed on a hidden page gives it back at once')
})

test('the last world disposed: the device kept DEVICE_REST_MS for the next world, given back after', async (t) => {
  const { devices, asked, hold } = engineDevices(2)
  const first = shareWorldDevice(() => {}, hold)
  await first.ready
  t.mock.timers.enable({ apis: ['setTimeout'] })
  first.dispose()
  t.mock.timers.tick(DEVICE_REST_MS - 1)
  assert.ok(!givenBack(devices, 0), 'kept a while')
  const second = shareWorldDevice(() => {}, hold)
  await second.ready
  assert.equal(second.gpuDevice, devices[0].device, 'the next world draws on it')
  assert.equal(asked.count, 1, 'none asked anew')
  t.mock.timers.tick(DEVICE_REST_MS)
  assert.ok(!givenBack(devices, 0), 'its rest ended by the world made')
  second.dispose()
  t.mock.timers.tick(DEVICE_REST_MS)
  assert.ok(givenBack(devices, 0), 'given back once no world was made for DEVICE_REST_MS')
  const third = shareWorldDevice(() => {}, hold)
  await third.ready
  assert.equal(third.gpuDevice, devices[1].device, 'the next world asks a device anew')
  third.dispose()
  t.mock.timers.tick(DEVICE_REST_MS)
})

test('a device lost while it rests is given back: the next world asks another, with no wait', async (t) => {
  const page = fakePage(t)
  const { devices, asked, waits, hold } = engineDevices(2)
  const first = shareWorldDevice(() => {}, hold)
  await first.ready
  first.dispose()
  devices[0].lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => givenBack(devices, 0))
  assert.ok(givenBack(devices, 0), 'given back as it is lost')
  const second = shareWorldDevice(() => {}, hold)
  await second.ready
  assert.equal(second.gpuDevice, devices[1].device, 'the next world draws on another')
  assert.equal(asked.count, 2)
  assert.deepEqual(waits, [], 'asked as a first device is, no wait')
  page.show('hidden')
  second.dispose()
})

test('a world that wakes a resting device keeps it as the page hides: its rest is over', async (t) => {
  const page = fakePage(t)
  const { devices, hold } = engineDevices(1)
  const first = shareWorldDevice(() => {}, hold)
  await first.ready
  first.dispose()
  const second = shareWorldDevice(() => {}, hold)
  page.show('hidden')
  assert.ok(!givenBack(devices, 0), 'the world drawing on it keeps it')
  assert.equal(second.gpuDevice, devices[0].device)
  second.dispose()
  assert.ok(givenBack(devices, 0), 'given back as its last world goes on a hidden page')
})

test('a world that wakes a resting device counts its losses afresh', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const page = fakePage(t)
  const { devices, waits, hold } = engineDevices(3)
  const first = shareWorldDevice(() => {}, hold)
  await first.ready
  devices[0].lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => first.gpuDevice === devices[1].device)
  first.dispose()
  const second = shareWorldDevice(() => {}, hold)
  assert.equal(second.gpuDevice, devices[1].device, 'it draws on the resting device')
  devices[1].lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => second.gpuDevice === devices[2].device)
  assert.deepEqual(waits, [REGRANT_WAITS_MS[0], REGRANT_WAITS_MS[0]], 'a first loss, each time')
  page.show('hidden')
  second.dispose()
})

test('a loss reaches every world on the device, and each draws on the next one', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const page = fakePage(t)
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
  page.show('hidden')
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

test('what a preparation holds is let go by the next world’s session, never by the preparation’s own', () => {
  const device = fakeDevice().device as unknown as GPUDevice
  let released = 0
  holdUntilOpened(device, () => void released++)
  const preparation = pageWorldDevice(device, () => {}, undefined, true)
  preparation.opened()
  assert.equal(released, 0, 'the preparation’s session lets go of nothing')
  assert.equal(heldUntilOpened(device), 1)
  const world = pageWorldDevice(device, () => {})
  world.opened()
  assert.equal(released, 1, 'a world’s session lets it go')
  assert.equal(heldUntilOpened(device), 0)
  for (const done of [preparation, world]) done.dispose()
})
