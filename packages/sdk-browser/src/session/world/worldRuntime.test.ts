// A world opens its sessions on its own device alone (`worldRuntime.ts`): a device lost while the
// opening waits — a model still loading, the session's code on its way — is asked again and read
// once granted, never handed to the session as none, which would ask a device of its own, in the
// page's place or beside the engine's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { families } from '../host/families.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { sessionStandIn } from './runtime.fixture.ts'
import { Scene } from './scene.ts'
import type { WorldDevice } from './sharedDevice.ts'
import { createWorldModules } from './worldModules.ts'
import { worldRuntimeOf } from './worldRuntime.ts'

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

/** The runtime of a world of nothing on `device`, the models it waits for given by `loading`, and
 *  the device each session it opens is handed. */
function worldOn(device: WorldDevice, loading: () => Promise<unknown> | undefined) {
  const canvas = { width: 1, height: 1 } as HTMLCanvasElement
  const handed: unknown[] = []
  const { session } = sessionStandIn()
  const openMeasuredWorld = async (_canvas: unknown, options: MeasuredWorldOptions) => {
    handed.push(options.gpuDevice?.label ?? 'none')
    return session
  }
  const runtime = worldRuntimeOf({
    ...{ canvas, device, scene: new Scene(), options: {}, invalidate() {}, step() {} },
    state: { camera: new Camera('perspective'), animating: false, disposed: false },
    frames: { clock: () => 0, dispatch() {}, last: null },
    switches: {
      ...{ held: { effects: new EffectChain() }, ruled: () => ({}) },
      ...{ decided: async () => {}, apply() {} },
    },
    pools: { geometryPool: 0, texturePool: 0 },
    diagnostic: { notices: createWorldNotices(), failed: assert.fail, opening() {}, apply() {} },
    views: { list: [], attach() {}, drawnIn() {}, dispatch() {} },
    modules: createWorldModules({ canvas, changed: () => {} }),
    ...{ loading, flying: () => undefined },
  } as never)
  return { runtime, handed, openMeasuredWorld }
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
  await until(() => world.handed.length > 0)
  assert.deepEqual(world.handed, [], 'no session opens without the world’s device')
  held.grant()
  await until(() => world.handed.length > 0)
  assert.deepEqual(world.handed, ['next'], 'it opens on the device granted again')
  world.runtime.dispose()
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
  await until(() => world.handed.length > 0)
  assert.deepEqual(world.handed, [], 'no session opens without the world’s device')
  held.grant()
  await until(() => world.handed.length > 0)
  assert.deepEqual(world.handed, ['next'], 'it opens on the device granted again')
  world.runtime.dispose()
})
