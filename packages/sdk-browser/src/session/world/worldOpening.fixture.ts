// A world of nothing whose sessions a test opens (`worldRuntime.ts`): its device lost and granted
// again by the test, the lives its modules switch given by the test, and an opening the test holds
// between the session's preparation and its arrival.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { families } from '../host/families.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import type { OpeningHeard } from '../openWatch.ts'
import { sessionStandIn } from './runtime.fixture.ts'
import { Scene } from './scene.ts'
import type { WorldDevice } from './sharedDevice.ts'
import { createWorldModules } from './worldModules.ts'
import { worldRuntimeOf } from './worldRuntime.ts'
import { worldSwitches } from './switches.ts'
import { worldPools } from './budget.ts'

/** How long a wait for what must come holds before it fails: the opening's work takes more turns of
 *  the event loop on a busy machine, never this long. */
const UNTIL_MS = 10_000

/** Turns of the event loop until `done`; refused past `UNTIL_MS`, never passed on silently. */
export async function until(done: () => boolean) {
  const end = performance.now() + UNTIL_MS
  while (!done()) {
    if (performance.now() > end) throw new Error(`waited ${UNTIL_MS} ms for ${done}`)
    await new Promise(setImmediate)
  }
}

/** A hundred turns of the event loop: what a test that something does NOT come waits out. */
export async function turns() {
  for (let turn = 0; turn < 100; turn++) await new Promise(setImmediate)
}

/** A world's device the test loses (`lose`: none held, the next asked) and grants again. */
export function regrantedDevice() {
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
export const FRAMES = {
  clock: () => 0,
  real: () => 0,
  quietClock: undefined,
  dispatch() {},
  last: null,
}

/** The lives a test hands a world's modules: the particles', the effects', the guides'. */
type Lives = Pick<
  NonNullable<Parameters<typeof createWorldModules>[0]['lives']>,
  'particles' | 'effects' | 'guides'
>

/** The runtime of a world of nothing on `device`, the models it waits for given by `loading`, and
 *  the device each session it opens is handed, and its options. `switched`: the world's own
 *  switches (`worldSwitches`), what its page writes read by each opening; `failed` hears an
 *  opening that failed; `lives`, the lives its modules switch; `noted`, each step its openings
 *  note (`world.loading`). Its `scene` is the test's to fill. */
export function worldOn(
  device: WorldDevice,
  loading: () => Promise<unknown> | undefined,
  {
    switched = false,
    failed = assert.fail as (error: unknown) => void,
    lives = {} as Lives,
    noted = (() => {}) as OpeningHeard,
  } = {},
) {
  const canvas = { width: 1, height: 1 } as HTMLCanvasElement
  const scene = new Scene()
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
  const modules = createWorldModules({ canvas, changed: () => {}, lives })
  const runtime: ReturnType<typeof worldRuntimeOf> = worldRuntimeOf({
    ...{ canvas, device, scene, options: {}, invalidate() {}, step() {}, noted },
    state: { camera: new Camera('perspective'), animating: false, disposed: false },
    frames: FRAMES,
    switches,
    // The world's pools: none asked, its page cache the one every session reads through.
    pools: worldPools(),
    diagnostic: { notices: createWorldNotices(), failed, opening() {}, apply() {} },
    views: { list: [], attach() {}, drawnIn() {}, dispatch() {} },
    modules,
    ...{ loading, flying: () => undefined },
  } as never)
  return { runtime, switches, modules, handed, given, openMeasuredWorld, scene }
}

/** A world (`worldOn`) whose modules switch `lives`, its sessions' opening held: each reads its
 *  options, runs `prepare` — its preparation, which makes what the modules let draw then —, and
 *  arrives once `arrive` is called. Its runtime is disposed after the test: the disposal stops the
 *  modules while the session is still there, and a life's stand-in release would give back then
 *  what the test reads (a world's own releases do nothing once it is being disposed). */
export function heldOpening(t: TestContext, lives: Lives, prepare: () => void) {
  const world = worldOn(regrantedDevice().device, () => undefined, { lives })
  t.after(() => world.runtime.dispose())
  // Each opening waits for its own arrival: the last one asked is the one `arrive` lets through.
  let arrive = () => {}
  t.mock.method(families.session, 'load', async () => ({
    openMeasuredWorld: async (canvas: unknown, options: MeasuredWorldOptions) => {
      const session = await world.openMeasuredWorld(canvas, options)
      prepare()
      await new Promise<void>((done) => (arrive = done))
      return session
    },
  }))
  return { ...world, arrive: () => arrive() }
}

/** Opens the session of `world` (`heldOpening`), `during` written while it opened — its preparation
 *  done, no session there yet —, and returns once it is open. */
export async function openedWith(world: ReturnType<typeof heldOpening>, during: () => void) {
  world.runtime.ask()
  await until(() => world.given.length === 1)
  assert.equal(world.runtime.explorer, null, 'opening: no session to give anything back')
  during()
  world.arrive()
  await until(() => world.runtime.explorer !== null)
}

/** Opens the session of `world` (`openedWith`), then opens it again (`renew`), `during` written
 *  while the second opened — the first closed, the second's preparation done, no session there —,
 *  and returns once the second is open. */
export async function reopenedWith(world: ReturnType<typeof heldOpening>, during: () => void) {
  await openedWith(world, () => {})
  world.runtime.renew('option')
  await until(() => world.given.length === 2)
  assert.equal(world.runtime.explorer, null, 'the first closed, the second not there yet')
  during()
  world.arrive()
  await until(() => world.runtime.explorer !== null)
}
