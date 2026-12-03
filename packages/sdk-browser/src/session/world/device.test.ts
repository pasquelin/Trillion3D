import assert from 'node:assert/strict'
import { test } from 'node:test'
import { probeWorldDevice } from '../../api/capability/worldReady.ts'
import { REGRANT_WAITS_MS, STEADY_MS, holdWorldDevice, type DeviceClock } from './device.ts'
import { worldReopens } from './reopen.ts'
import { createWorldNotices, worldNoticeListeners } from '../../diagnostic/world/worldNotices.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WEBGPU_REQUIRED_WGSL_FEATURES } from '../engine/common.ts'

/** A clock whose waits end at once, each recorded; `at.now` the time it reads. */
function instantClock() {
  const at = { now: 0 },
    waits: number[] = []
  const clock: DeviceClock = { now: () => at.now, wait: async (ms) => void waits.push(ms) }
  return { clock, waits, at }
}

/** `n` devices granted in turn, and how many were asked. */
function grants(n: number) {
  const devices = Array.from({ length: n }, () => fakeDevice())
  const asked = { count: 0 }
  const probe = async () => devices[asked.count++].device as unknown as GPUDevice
  return { devices, asked, probe }
}

/** Lets the promises and the timers a loss starts settle (the reopen waits a timer), until
 *  `until`. */
async function settle(until: () => boolean) {
  for (let turn = 0; turn < 50 && !until(); turn++) await new Promise((r) => setTimeout(r, 1))
}

test('an adapter that refuses its device refuses the world by name', async () => {
  const adapter = {
    features: new Set<string>(),
    limits: {},
    requestDevice: () => Promise.reject(new Error('device refused')),
  }
  const saved = globalThis.navigator
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      gpu: {
        wgslLanguageFeatures: new Set<string>(WEBGPU_REQUIRED_WGSL_FEATURES),
        requestAdapter: async () => adapter,
      },
    },
  })
  try {
    await assert.rejects(
      probeWorldDevice(),
      (error: unknown) =>
        (error as { code?: string }).code === 'WEBGPU_UNAVAILABLE' &&
        /refused a device \(Error: device refused\)/.test((error as Error).message),
    )
  } finally {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: saved })
  }
})

test('a lost device is destroyed and asked for again, the session reopened on the wait', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { devices, asked, probe } = grants(2)
  const { clock, waits, at } = instantClock()
  const reopens: number[] = []
  const held = holdWorldDevice((lostAt) => reopens.push(lostAt), probe, clock)
  await held.ready
  assert.equal(held.gpuDevice, devices[0].device)
  at.now = STEADY_MS + 5
  devices[0].lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => reopens.length > 0)
  assert.deepEqual(reopens, [at.now], 'the session reopened, told when the device was lost')
  assert.ok(
    devices[0].destroyed.includes(devices[0].device),
    'the lost device destroyed, its memory given back before another is asked',
  )
  await held.pending
  assert.deepEqual(waits, [REGRANT_WAITS_MS[0]])
  assert.equal(held.gpuDevice, devices[1].device)
  // The world's own disposal destroys its device, and a loss by `destroy` asks for nothing.
  held.dispose()
  devices[1].lose({ reason: 'destroyed', message: '' })
  await new Promise(setImmediate)
  assert.ok(devices[1].destroyed.includes(devices[1].device))
  assert.equal(asked.count, 2)
})

test('a session opened while a device is asked again waits on it, and a refused grant fails', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const first = fakeDevice()
  let refuse!: (error: Error) => void
  let asked = 0,
    reopened = 0
  const probe = () =>
    asked++ === 0
      ? Promise.resolve(first.device as unknown as GPUDevice)
      : new Promise<GPUDevice>((_, reject) => (refuse = reject))
  const held = holdWorldDevice(() => reopened++, probe, instantClock().clock)
  await held.ready
  first.lose({ reason: 'unknown', message: 'driver reset' })
  await settle(() => asked >= 2)
  // In the window, no device is held: an opening waits on the grant.
  assert.equal(held.gpuDevice, undefined)
  assert.notEqual(held.pending, held.ready)
  let settled = false
  const opening = held.pending.then(
    () => (settled = true),
    (error: Error) => error,
  )
  await new Promise(setImmediate)
  assert.equal(settled, false)
  // The machine now grants no device: the grant fails by name.
  refuse(new Error('WEBGPU_UNAVAILABLE: none granted again'))
  assert.match(String(await opening), /none granted again/)
  await settle(() => reopened > 0)
  assert.equal(reopened, 1, 'the session reopens once, and reports the refusal')
  held.dispose()
})

test('a recovered world reopens its session and says, once, the time from the loss to its first frame', async () => {
  const said: Array<{ phase: string; context: Record<string, unknown> }> = []
  const stop = worldNoticeListeners.subscribe((notice) =>
    said.push(notice as (typeof said)[number]),
  )
  const notices = createWorldNotices()
  const cache = createPageCache()
  cache.put('kept.bin', new Uint8Array(4))
  const canvas = { getContext: () => null } as unknown as HTMLCanvasElement
  let passes = 0
  const track = worldReopens(
    canvas,
    notices,
    () => passes++,
    () => cache.pageCount,
  )
  track.request('device-lost', performance.now() - 5)
  assert.equal(passes, 1, 'the session reopens on the device granted again')
  track.closing({})
  track.drew()
  track.drew()
  await new Promise(setImmediate)
  notices.close()
  stop()
  assert.deepEqual(
    said.map((notice) => notice.phase),
    ['session-reopen'],
  )
  assert.equal(said[0].context.cause, 'device-lost')
  assert.ok(Number(said[0].context.durationMs) >= 5)
  assert.equal(said[0].context.keptPages, 1)
})

test('each loss in a row soon after its grant waits longer; past the last wait the world fails by name', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { devices, asked, probe } = grants(REGRANT_WAITS_MS.length + 1)
  const { clock, waits, at } = instantClock()
  const held = holdWorldDevice(() => {}, probe, clock)
  await held.ready
  // A session that drew a while: its loss waits the least.
  at.now = STEADY_MS * 2
  devices[0].lose({ reason: 'unknown', message: 'driver reset' })
  await held.pending
  // Each next device lost a second after its grant: the GPU has no room for the page.
  for (let k = 1; k < devices.length; k++) {
    at.now += 1_000
    devices[k].lose({ reason: 'unknown', message: 'Insufficient Memory' })
    await held.pending.catch(() => {})
  }
  assert.deepEqual(waits, [...REGRANT_WAITS_MS], 'the waits grow with each loss in a row')
  assert.equal(asked.count, devices.length, 'no device asked for after the last wait')
  await assert.rejects(
    held.pending,
    (error: Error & { code?: string; details?: { final?: boolean } }) =>
      error.code === 'WEBGPU_LOST' && error.details?.final === true,
  )
  assert.ok(
    devices.every((d) => d.destroyed.includes(d.device)),
    'every lost device destroyed',
  )
  held.dispose()
})

test('a world disposed during the wait asks for no device', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { devices, asked, probe } = grants(2)
  let waited!: AbortSignal
  const clock: DeviceClock = {
    now: () => 0,
    wait: (_ms, signal) => ((waited = signal), new Promise(() => {})),
  }
  const held = holdWorldDevice(() => {}, probe, clock)
  await held.ready
  devices[0].lose({ reason: 'unknown', message: 'Insufficient Memory' })
  await settle(() => waited !== undefined)
  held.dispose()
  assert.ok(waited.aborted, 'the wait stopped with the world')
  await new Promise(setImmediate)
  assert.equal(asked.count, 1)
})

test('a loss counts in a row from the session that opened on the device, not from its grant', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { devices, probe } = grants(3)
  const { clock, waits, at } = instantClock()
  const held = holdWorldDevice(() => {}, probe, clock)
  await held.ready
  // Granted, then held a long while by a hidden page; its session opens, and runs out of memory.
  at.now = STEADY_MS * 3
  held.opened()
  devices[0].lose({ reason: 'unknown', message: 'Insufficient Memory' })
  await held.pending
  at.now += 1_000
  held.opened()
  at.now += 1_000
  devices[1].lose({ reason: 'unknown', message: 'Insufficient Memory' })
  await held.pending
  assert.deepEqual(waits, [REGRANT_WAITS_MS[0], REGRANT_WAITS_MS[1]], 'the second loss in a row')
  held.dispose()
})
