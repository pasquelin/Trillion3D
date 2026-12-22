// What every opening loads whatever the scene — the session's code, the renderer's and its page
// install passes, the SDK module — is asked as the world asks to open, beside its scene's resolve
// (`runtimeParts.ts`, `worldOpening`): asked after it, a clockwork's code was read and parsed only
// once its gears were cut, its first image 0.7 s later; the install passes were asked only as the
// renderer's page cache was made, a round trip after the renderer's code (#1677).
// Mutant: `warmOpening()` dropped from `worldOpening`, red: no family asked.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../host/families.ts'
import { heldOpening, regrantedDevice, turns, worldOn } from './worldOpening.fixture.ts'
import type { WorldDevice } from './sharedDevice.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'

/** The families a world's opening asks, in the order asked: every one it may ask heard, none
 *  fetched. */
function heardAsks(t: TestContext) {
  const asked: string[] = []
  for (const name of ['session', 'webgpu', 'pageInstall'] as const)
    t.mock.method(families[name], 'get', () => void asked.push(name))
  return asked
}

test('a world asking to open asks the code every opening needs at once, beside its scene’s resolve', async (t) => {
  const asked = heardAsks(t)
  const world = heldOpening(t, {} as never, () => {})
  world.runtime.ask()
  assert.deepEqual(asked, ['session', 'webgpu', 'pageInstall'], 'asked in the ask itself')
  await turns()
  assert.deepEqual(asked, ['session', 'webgpu', 'pageInstall'], 'each once')
})

test('a world whose sessions are handed their engine asks no renderer family as it asks to open', async (t) => {
  const asked = heardAsks(t)
  // The session's code held: the opening goes no further than its ask.
  t.mock.method(families.session, 'load', () => new Promise(() => {}))
  const options = { engine: () => assert.fail('no session opens here') }
  const world = worldOn(regrantedDevice().device, () => undefined, { options })
  t.after(() => world.runtime.dispose())
  world.runtime.ask()
  await turns()
  assert.deepEqual(asked, ['session'])
})

// On a browser that offers no WebGPU, the world asking to open fetched the session's code, the
// renderer's, the SDK module and the blue noise, started the page workers and cut every mesh — and
// no session opened (#1677). It now asks none of them and cuts nothing: its refusal is said. Mutants,
// each red: `warmOpening` asked whatever the browser offers; the session's code fetched before the
// refusal; the scene cut before it.
test('a world on a browser that offers no WebGPU fetches nothing for a session and cuts nothing: its refusal is said', async (t) => {
  const asked = heardAsks(t)
  const load = t.mock.method(families.session, 'load', () => new Promise(() => {}))
  const digest = t.mock.method(crypto.subtle, 'digest')
  const ready = Promise.reject(new Error('the browser exposes no navigator.gpu'))
  ready.catch(() => {})
  const device = {
    ...{ ready, gpuDevice: undefined, opened() {}, dispose() {} },
    get pending() {
      return ready
    },
  } as unknown as WorldDevice
  const failed: unknown[] = []
  const world = worldOn(device, () => undefined, { failed: (error) => failed.push(error) })
  t.after(() => world.runtime.dispose())
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  world.runtime.ask()
  await turns()
  assert.deepEqual(asked, [], 'no family asked')
  assert.equal(load.mock.callCount(), 0, "the session's code never fetched")
  assert.equal(digest.mock.callCount(), 0, 'no mesh read for a cut')
  assert.equal(failed.length, 1, 'the refusal said')
})
