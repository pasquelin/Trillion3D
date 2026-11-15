// A world opens its sessions on its own device alone (`worldRuntime.ts`): a device lost while the
// opening waits — a model still loading, the session's code on its way — is asked again and read
// once granted, never handed to the session as none, which would ask a device of its own, in the
// page's place or beside the engine's. And with what its page wrote until it read its settings: a
// switch decided at the open is refused once a session read them, never while one waits before.
// An effect kind switched off while a session opens is given back as it opens.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { EffectChain, type EffectKind } from '../../../../sdk-core/src/world/effect/chain.ts'
import { EFFECT_PARTS } from '../../../../sdk-core/src/modules/effects/descriptor.ts'
import { createEffectsGate, createEffectsLife } from '../../modules/effects/world/engine.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { families } from '../host/families.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { sessionStandIn } from './runtime.fixture.ts'
import { Scene } from './scene.ts'
import type { WorldDevice } from './sharedDevice.ts'
import { createWorldModules, type EffectsLife } from './worldModules.ts'
import { worldRuntimeOf } from './worldRuntime.ts'
import { worldSwitches } from './switches.ts'

/** Turns of the event loop until `done`, a hundred at most. */
async function until(done: () => boolean) {
  for (let turn = 0; turn < 100 && !done(); turn++) await new Promise(setImmediate)
}

/** A world's device the test loses (`lose`: none held, the next asked) and grants again. */
function regrantedDevice() {
  let gpuDevice: GPUDevice | undefined = { label: 'first' } as GPUDevice,
    pending = Promise.resolve(),
    granted = () => {}
  const next = { label: 'next' } as GPUDevice
  const device: WorldDevice = {
    ready: pending,
    get pending() {
      return pending
    },
    get gpuDevice() {
      return gpuDevice
    },
    opened() {},
    dispose() {},
  }
  const lose = () => {
    gpuDevice = undefined
    pending = new Promise((done) => (granted = () => ((gpuDevice = next), done())))
  }
  return { device, next, lose, grant: () => granted() }
}

/** The frames of a world of nothing: its time, the world's clock's, and the real seconds lived. */
const FRAMES = { clock: () => 0, real: () => 0, quietClock: undefined, dispatch() {}, last: null }

/** The runtime of a world of nothing on `device`, the models it waits for given by `loading`, and
 *  the device each session it opens is handed, and its options. `switched`: the world's own
 *  switches (`worldSwitches`), what its page writes read by each opening; `failed` hears an
 *  opening that failed; `effects`, the life its effects module switches. */
function worldOn(
  device: WorldDevice,
  loading: () => Promise<unknown> | undefined,
  {
    switched = false,
    failed = assert.fail as (error: unknown) => void,
    effects = undefined as EffectsLife | undefined,
  } = {},
) {
  const canvas = { width: 1, height: 1 } as HTMLCanvasElement
  const handed: unknown[] = [],
    given: MeasuredWorldOptions[] = []
  // Every setter a session has that the stand-in lacks does nothing: the switches write some.
  const session = new Proxy(sessionStandIn().session, {
    get: (target, key) => (key in target || key === 'then' ? Reflect.get(target, key) : () => {}),
  })
  const openMeasuredWorld = async (_canvas: unknown, options: MeasuredWorldOptions) => {
    handed.push(options.gpuDevice?.label ?? 'none')
    given.push(options)
    return session
  }
  const switches = switched
    ? worldSwitches({}, () => runtime, FRAMES as never)
    : {
        ...{ held: { effects: new EffectChain() }, ruled: () => ({}) },
        ...{ decided: async () => {}, apply() {} },
      }
  const modules = createWorldModules({ canvas, changed: () => {}, effects })
  const runtime: ReturnType<typeof worldRuntimeOf> = worldRuntimeOf({
    ...{ canvas, device, scene: new Scene(), options: {}, invalidate() {}, step() {} },
    state: { camera: new Camera('perspective'), animating: false, disposed: false },
    frames: FRAMES,
    switches,
    pools: { geometryPool: 0, texturePool: 0 },
    diagnostic: { notices: createWorldNotices(), failed, opening() {}, apply() {} },
    views: { list: [], attach() {}, drawnIn() {}, dispatch() {} },
    modules,
    ...{ loading, flying: () => undefined },
  } as never)
  return { runtime, switches, modules, handed, given, openMeasuredWorld }
}

/** No session of `world` opens until its device, lost, is granted again (`held`), and one opens on
 *  it then; the world disposed after. */
async function opensOnceGranted(
  world: ReturnType<typeof worldOn>,
  held: ReturnType<typeof regrantedDevice>,
) {
  await until(() => world.handed.length > 0)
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

/** A world whose effects module switches its gate (`createEffectsLife`); its session, opening,
 *  holds the kinds its preparation asks — those the gate lets draw then (`askEffectChain`) — and
 *  arrives once `arrive` is called. Its release gives back the kinds off of the open session alone,
 *  as the world's does (`worldParts.ts`, `worldEffectsOf`): with no session open, nothing. */
function effectsOpening(t: TestContext) {
  const gate = createEffectsGate(() => undefined)
  const held = new Set<EffectKind>()
  const releases: { open: boolean; off: EffectKind[] }[] = []
  const life = createEffectsLife(gate, new EffectChain(), (off) => {
    const open = world.runtime.explorer !== null
    releases.push({ open, off: [...off] })
    if (open) for (const kind of off) held.delete(kind)
  })
  const world = worldOn(regrantedDevice().device, () => undefined, { effects: life })
  let arrive = () => {}
  const arrival = new Promise<void>((done) => (arrive = done))
  t.mock.method(families.session, 'load', async () => ({
    openMeasuredWorld: async (canvas: unknown, options: MeasuredWorldOptions) => {
      const session = await world.openMeasuredWorld(canvas, options)
      for (const kind of EFFECT_PARTS) if (gate.kinds[kind]) held.add(kind)
      await arrival
      return session
    },
  }))
  return { world, held, releases, arrive: () => arrive() }
}

/** The kinds the session of `opening` holds once open, `during` written while it opened — its
 *  preparation done, the session not there yet —; the world disposed after. */
async function heldOnceOpen(opening: ReturnType<typeof effectsOpening>, during: () => void) {
  opening.world.runtime.ask()
  await until(() => opening.world.given.length === 1)
  assert.equal(opening.world.runtime.explorer, null, 'opening: no session to give anything back')
  during()
  opening.arrive()
  await until(() => opening.world.runtime.explorer !== null)
  const held = [...opening.held]
  opening.world.runtime.dispose()
  return held
}

test('the effects switched off while a session opens: once open, it holds none of their kinds', async (t) => {
  const opening = effectsOpening(t)
  const held = await heldOnceOpen(opening, () => opening.world.modules.page.set('effects', false))
  assert.deepEqual(held, [])
  // The switch found no session; the session gave every kind back as it opened.
  const told = opening.releases.map(({ open, off }) => `${open ? 'open' : 'none'} ${off.length}`)
  assert.deepEqual(told, ['none 4', 'open 4'])
})

test('a part switched off while a session opens: once open, it holds none of that kind', async (t) => {
  const opening = effectsOpening(t)
  const held = await heldOnceOpen(opening, () =>
    opening.world.modules.page.set('effects', { motionBlur: false }),
  )
  assert.deepEqual(held, ['bloom', 'depthOfField', 'outline'], 'the other kinds kept')
  assert.deepEqual(opening.releases.at(-1), { open: true, off: ['motionBlur'] })
})

test('a world that says nothing of its effects: its session opens holding what it asked, nothing given back', async (t) => {
  const opening = effectsOpening(t)
  const held = await heldOnceOpen(opening, () => {})
  assert.deepEqual(held, [...EFFECT_PARTS])
  assert.equal(opening.releases.length, 0)
})
