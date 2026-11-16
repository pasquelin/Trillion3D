// The pawn module off holds the character and a pawn as declared: `world.controls` takes the
// possession and the arm's settings at the call, tells the pawn it is taken, makes no controller and
// asks the pawn family nothing — no fetch, no round, nothing waited for —, and a session opened
// meanwhile opens at once; switched on, the family is fetched and the controller made once it came,
// the pawn still in hand and told nothing more. No fixture loads the family first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../session/host/families.ts'
import { canvasOf } from '../../session/world/engineWorld.fixture.ts'
import { controlsLoop } from '../../session/world/controls/controlsHandle.ts'
import { worldPartsOf } from '../../session/world/session.ts'
import { createWorld } from '../../session/world/world.ts'
import type { Pawn } from './engine.ts'

test('off, a pawn is held as declared and nothing of its family is asked, no session waiting for it; on, the family comes and makes its controller', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  assert.equal(families.pawn.arrived, false)
  // Every ask of the family counted, each going through as it would.
  const asked = t.mock.method(families.pawn, 'get')
  const rounds = t.mock.method(families.pawn, 'settled')
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  t.after(() => world.dispose())
  // Something to draw: a world with nothing in its scene opens no session at all.
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  world.modules.set('pawn', false)
  const heard: string[] = []
  const pawn: Pawn = {
    body: new Object3D(),
    onPossessed: () => void heard.push('+'),
    onUnpossessed: () => void heard.push('-'),
  }
  world.controls.possess(pawn)
  world.controls.armLength = 7
  const loop = controlsLoop(world.controls)
  assert.deepEqual(
    [world.controls.kind, world.controls.pawn === pawn, heard, world.controls.armLength],
    ['pawn', true, ['+'], 7],
    'taken at the call, told, its arm written',
  )
  assert.deepEqual(
    [asked.mock.callCount(), rounds.mock.callCount(), families.pawn.arrived, loop.waiting],
    [0, 0, false, false],
    'its family neither asked nor waited for',
  )
  loop.update(1 / 60)
  assert.deepEqual([loop.place, asked.mock.callCount()], [undefined, 0], 'a frame makes none')
  // A session opened while it is off opens at once: it loads no family for the controls.
  assert.equal(await worldPartsOf(world)!.runtime.opened(), true, 'the session opens')
  assert.equal(asked.mock.callCount(), 0, 'the session asked nothing of the family')
  world.modules.set('pawn', true)
  assert.equal(loop.waiting, true, 'on, its controls wait for the family')
  assert.ok(asked.mock.callCount() > 0, 'on, the family is asked')
  // Off again while its family is on its way: nothing waited for; on again, waited for again.
  world.modules.set('pawn', false)
  assert.equal(loop.waiting, false, 'off, its controls wait for nothing')
  world.modules.set('pawn', true)
  assert.equal(loop.waiting, true, 'on again, they wait for it again')
  await families.pawn.load()
  loop.update(1 / 60)
  assert.deepEqual(
    [loop.waiting, typeof loop.place, world.controls.pawn === pawn, heard],
    [false, 'function', true, ['+']],
    'come, its controller made, the pawn still in hand and told nothing more',
  )
  assert.equal(world.controls.armLength, 7, 'the arm written while off kept')
})
