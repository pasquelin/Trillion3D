// A world that draws never holds a frame for the pawn family (the boss's rule: a page never freezes
// on something not ready): its controls switched to the character, then a pawn possessed, while the
// family is on its way, every frame its page asks is lived, the camera where it stands, and the
// controller is made by the first frame once the family came; a family that fails is told once on
// the world's error and asked by no frame again. No fixture loads the family first.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families, familyRefusals } from '../../host/families.ts'
import { onDemand } from '../../host/onDemand.ts'
import { canvasOf } from '../engineWorld.fixture.ts'
import { createWorld, type World } from '../world.ts'
import { controlsLoop } from './controlsHandle.ts'

/** A world its page leads, on a mock device, its session open on a box; each frame it lives heard. */
async function drawingWorld(t: TestContext) {
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  t.after(() => world.dispose())
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  await world.awaitPages()
  const lived: number[] = []
  world.onFrame(({ frame }) => void lived.push(frame))
  return { world, lived }
}

/** One frame as a page leads it — its controls stepped, then drawn —, which must be lived: a frame
 *  held for a family never is. */
async function framed(world: World, lived: readonly number[]) {
  const heard = lived.length
  world.controls.update(1 / 60)
  world.render()
  for (let turn = 0; lived.length === heard && turn < 500; turn++) await new Promise(setImmediate)
  assert.ok(lived.length > heard, 'the frame was lived, none held')
}

test('a pawn family that fails holds no frame: told once on the world’s error, asked again by no frame', async (t) => {
  const said = t.mock.method(console, 'error', () => {})
  // The family's chunk refused at every round, its loader the engine's own.
  const failing = onDemand(
    'pawn',
    () => Promise.reject(new Error('offline')),
    (error) => familyRefusals.emit(error),
  )
  const table = families as unknown as { pawn: unknown }
  const real = table.pawn
  table.pawn = failing
  t.after(() => void (table.pawn = real))
  const { world, lived } = await drawingWorld(t)
  world.controls.kind = 'character'
  for (let k = 0; k < 5; k++) await framed(world, lived)
  const told = said.mock.calls.filter(({ arguments: [what] }) => /did not load/.test(String(what)))
  assert.equal(told.length, 1, 'told once')
  assert.equal(world.diagnostic.error?.code, 'FAMILY_LOAD_FAILED')
  assert.equal(controlsLoop(world.controls).waiting, true, 'its controls wait on, no frame asking')
})

test('switched to the character, then a pawn possessed, while the pawn family comes: no frame held, the controller made the frame after it came', async (t) => {
  t.mock.method(console, 'error', () => {})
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
  const { world, lived } = await drawingWorld(t)
  const loop = controlsLoop(world.controls)
  world.controls.kind = 'character'
  for (let k = 0; k < 3; k++) await framed(world, lived)
  const pawn = { body: new Object3D() }
  world.controls.possess(pawn)
  for (let k = 0; k < 3; k++) await framed(world, lived)
  assert.deepEqual([world.controls.pawn, loop.waiting], [pawn, true], 'taken, its family awaited')
  come()
  await arriving
  // The next frame's step makes the pawn's controller.
  loop.update(1 / 60)
  world.render()
  assert.deepEqual([loop.waiting, typeof loop.place], [false, 'function'], 'made')
})
