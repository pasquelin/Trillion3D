// A world opens its sessions on its own device alone (`worldRuntime.ts`): a device lost while the
// opening waits — a model still loading, the session's code on its way — is asked again and read
// once granted, never handed to the session as none, which would ask a device of its own, in the
// page's place or beside the engine's. And with what its page wrote until it read its settings: a
// switch decided at the open is refused once a session read them, never while one waits before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../host/families.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { worldSwitches } from './switches.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'
import { FRAMES, regrantedDevice, turns, worldOn } from './worldOpening.fixture.ts'

/** No session of `world` opens until its device, lost, is granted again (`held`), and one opens on
 *  it then; the world disposed after. */
async function opensOnceGranted(
  world: ReturnType<typeof worldOn>,
  held: ReturnType<typeof regrantedDevice>,
) {
  await turns()
  assert.deepEqual(world.handed, [], 'no session opens without the world’s device')
  held.grant()
  await until(() => world.handed.length > 0)
  assert.deepEqual(world.handed, ['next'], 'it opens on the device granted again')
  world.runtime.dispose()
}

test('a device lost while a model loads for the opening is granted again before the session opens on it', async (t) => {
  const held = regrantedDevice()
  // The session's code arrives; the opening then waits on a model, and the device is lost meanwhile.
  let model: (() => void) | undefined,
    arrived = false
  const loading = () => {
    if (!arrived || model) return undefined
    held.lose()
    return new Promise<void>((done) => (model = done))
  }
  const world = worldOn(held.device, loading)
  t.mock.method(families.session, 'load', async () => {
    arrived = true
    return { openMeasuredWorld: world.openMeasuredWorld }
  })
  world.runtime.ask()
  await until(() => model !== undefined)
  model!()
  await opensOnceGranted(world, held)
})

test('a device lost while the session’s code is fetched is granted again before the session opens on it', async (t) => {
  const held = regrantedDevice()
  const world = worldOn(held.device, () => undefined)
  t.mock.method(families.session, 'load', async () => {
    held.lose()
    await new Promise(setImmediate)
    return { openMeasuredWorld: world.openMeasuredWorld }
  })
  world.runtime.ask()
  await opensOnceGranted(world, held)
})

test('a session reads the world’s time on its clock, and the image’s own on the real seconds lived', async (t) => {
  const held = regrantedDevice()
  const world = worldOn(held.device, () => undefined)
  t.mock.method(families.session, 'load', async () => ({
    openMeasuredWorld: world.openMeasuredWorld,
  }))
  world.runtime.ask()
  await until(() => world.given.length > 0)
  const [options] = world.given
  assert.equal(options.worldClock, FRAMES.clock, 'a material graph’s time: the world’s clock')
  assert.equal(options.realClock, FRAMES.real, 'the image’s own: what the frames lived, unpaused')
  world.runtime.dispose()
})

test('a switch decided at the open is taken until a session reads the settings, refused once one read them; a reopen, a lost device and a failed opening read them again', async (t) => {
  const held = regrantedDevice()
  const failures: unknown[] = []
  const world = worldOn(held.device, () => undefined, {
    switched: true,
    failed: (error) => void failures.push(error),
  })
  // The session reads its options (`world.given`), then arrives once `arrival` settles, or fails.
  let arrival = Promise.resolve(),
    arrive = () => {},
    failing = false
  t.mock.method(families.session, 'load', async () => ({
    openMeasuredWorld: async (canvas: unknown, options: MeasuredWorldOptions) => {
      const session = await world.openMeasuredWorld(canvas, options)
      await arrival
      if (failing) throw new Error('the session refused to open')
      return session
    },
  }))
  const warned = t.mock.method(console, 'warn', () => {})
  const said = () =>
    warned.mock.calls
      .map(({ arguments: [text] }) => String(text))
      .filter((text) => text.includes('cutClipPlane'))
  const { cut } = (world.switches as ReturnType<typeof worldSwitches>).families
  // Opening, before its read: the device is waited for (a scene resolving, a hidden page alike).
  held.lose()
  world.runtime.ask()
  assert.equal(world.runtime.holdsSession, true, 'an opening is under way')
  cut.set({ cutClipPlane: true })
  assert.deepEqual(said(), [], 'no session read it yet: taken, nothing said')
  arrival = new Promise<void>((done) => (arrive = done))
  held.grant()
  await until(() => world.given.length === 1)
  assert.equal(world.given[0]!.cutClipPlane, true, 'the session opens with it')
  // Read, the session not there yet: refused once, by name, the value left.
  cut.set({ cutClipPlane: false })
  assert.equal(said().length, 1)
  assert.match(
    said()[0]!,
    /cutClipPlane: decided when the world opens; the write is refused, the value stays true$/,
  )
  assert.equal(cut.get('cutClipPlane'), true)
  arrive()
  await until(() => world.runtime.explorer !== null)
  // The device lost: the session closes, the next opening waits for it before its read.
  held.lose()
  world.runtime.renew('device-lost')
  assert.equal(world.runtime.explorer, null, 'closed')
  cut.set({ cutClipPlane: false })
  assert.equal(said().length, 1, 'between a close and the next read: taken, nothing more said')
  held.grant()
  await until(() => world.given.length === 2)
  assert.equal(world.given[1]!.cutClipPlane, false, 'the session opened again reads it')
  await until(() => world.runtime.explorer !== null)
  // An opening that fails after its read: what is written then is the next opening's.
  failing = true
  world.runtime.renew('option')
  await until(() => failures.length === 1)
  assert.equal(world.given.length, 3, 'it read the settings before it failed')
  failing = false
  cut.set({ cutClipPlane: true })
  assert.equal(said().length, 1, 'after a failed opening: taken, nothing more said')
  world.runtime.renew('option')
  await until(() => world.given.length === 4)
  assert.equal(world.given[3]!.cutClipPlane, true, 'the next opening reads it')
  world.runtime.dispose()
})
