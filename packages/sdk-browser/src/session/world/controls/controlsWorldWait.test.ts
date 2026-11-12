// The pawn family is waited for by the world whose controls wait for it, never by another: in two
// worlds `createWorld` made, the one that took a pawn before the family came opens its session once
// the family has come; the other opens at once. No fixture loads the family first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../host/families.ts'
import { canvasOf } from '../engineWorld.fixture.ts'
import { worldPartsOf } from '../session.ts'
import { createWorld } from '../world.ts'

test('one world waiting for the pawn family holds no other: its own session alone waits for it', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  assert.equal(families.pawn.arrived, false)
  // The family's chunk on its way until the test lets it come.
  let come = () => {}
  const coming = new Promise<void>((done) => (come = done))
  const load = families.pawn.load.bind(families.pawn),
    get = families.pawn.get.bind(families.pawn)
  // One round, as the loader's (`onDemand.ts`): one promise its whole way.
  const arriving = coming.then(load),
    round = arriving.then(() => {})
  t.mock.method(families.pawn, 'settled', () => round)
  t.mock.method(families.pawn, 'get', () => (families.pawn.arrived ? get() : undefined))
  const gpu = fakeDevice(BACKEND)
  const worlds = [0, 1].map(() =>
    createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device }),
  )
  t.after(() => worlds.forEach((world) => world.dispose()))
  const paint = material.meshStandard()
  for (const world of worlds) world.scene.add(object.mesh(geometry.box(1, 1, 1), paint))
  const [waiting, other] = worlds
  waiting.controls.possess({ body: new Object3D() })
  const opened: string[] = []
  const opening = worldPartsOf(waiting)!
    .runtime.opened()
    .then(() => void opened.push('waiting'))
  assert.equal(await worldPartsOf(other)!.runtime.opened(), true, 'the other world opens')
  opened.push('other')
  await new Promise((done) => setTimeout(done, 20))
  assert.deepEqual(opened, ['other'], 'the world that waits for the family has not opened')
  come()
  await opening
  assert.deepEqual(opened, ['other', 'waiting'], 'come, it opens')
})
