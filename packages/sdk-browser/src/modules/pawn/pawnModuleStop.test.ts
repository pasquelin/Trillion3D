// The pawn module's stop and start on a world's controls (`pawnSwitch`): the stop gives back the
// controller of the character or the pawn in hand and what the pawn family made of the controls —
// the pawn's arm's sweep, the character let go —, the pawn left in hand and told nothing, its arm's
// settings kept; while off, a kind or a possession makes no controller; the start makes them again
// and asks a frame, a pawn whose body left the world meanwhile let go of instead; controls of
// another kind are neither made nor disposed by a turn. A world's word reaches its own controls
// alone; the module is on by default, has no part and no settings family.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { PAWN_MODULE } from '../../../../sdk-core/src/modules/pawn/engine.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { handWorld, linked, told } from '../../session/world/controls/controlsHand.fixture.ts'
import { controlsLoop, controlsPawnSwitch } from '../../session/world/controls/controlsHandle.ts'
import { armOf } from '../../session/world/controls/possession.ts'
import { canvasOf } from '../../session/world/engineWorld.fixture.ts'
import { createWorld } from '../../session/world/world.ts'

test('the stop gives back the pawn’s controller and its sweep, the pawn kept in hand; the start makes them again', () => {
  const unprobed: Object3D[] = []
  const { controls, loop, frame, made, surface } = handWorld('orbit', {
    unprobe: (node) => void unprobed.push(node),
  })
  const turn = controlsPawnSwitch(controls)
  const heard: string[] = []
  const pawn = told(heard, 'P')
  controls.possess(pawn)
  frame()
  const listening = surface.listeners()
  assert.ok(listening > 0 && typeof loop.place === 'function', 'its controller places the camera')
  turn.stop()
  assert.deepEqual(
    [surface.listeners(), loop.place, loop.eyes, loop.waiting],
    [0, undefined, undefined, false],
    'its controller given back, nothing waited for',
  )
  assert.deepEqual(unprobed, [pawn.body], 'its arm’s sweep given back')
  assert.deepEqual([controls.pawn === pawn, controls.kind, heard], [true, 'pawn', ['P+']])
  controls.armLength = 9
  frame()
  assert.equal(surface.listeners(), 0, 'a frame makes none while off')
  const asked = made.frames
  turn.start()
  assert.ok(made.frames > asked, 'its first frame asked')
  frame()
  assert.deepEqual([surface.listeners(), typeof loop.place], [listening, 'function'], 'made again')
  assert.deepEqual([armOf(pawn).armLength, heard], [9, ['P+']], 'its arm kept, told nothing')
  controls.dispose()
})

test('the character let go while a pawn is in hand is given back at the stop, made anew once taken again', () => {
  const { controls, frame, made, surface } = handWorld('character')
  const turn = controlsPawnSwitch(controls)
  frame()
  controls.possess(told([], 'P'))
  frame()
  assert.equal(made.bodies, 1, 'one character, let go and kept standing')
  turn.stop()
  assert.equal(surface.listeners(), 0, 'the pawn’s controller and the character let go given back')
  turn.start()
  controls.unpossess()
  frame()
  assert.deepEqual([controls.pawn, made.bodies], ['character', 2], 'the character made anew')
  controls.dispose()
})

test('a pawn whose body left the world while off is let go of at the start, no controller nor sweep made for it', () => {
  const probed: Object3D[] = []
  const { controls, frame, surface } = handWorld('orbit', {
    probe: (node) => (probed.push(node), null),
  })
  const turn = controlsPawnSwitch(controls)
  const heard: string[] = []
  const pawn = told(heard, 'P')
  const scene = linked()
  scene.add(pawn.body)
  controls.possess(pawn)
  frame()
  turn.stop()
  scene.remove(pawn.body)
  turn.start()
  assert.deepEqual(
    [heard, controls.pawn, controls.kind, probed.length],
    [['P+', 'P-'], null, 'orbit', 1],
    'told it is let go, the controls back to the orbit, its sweep asked once, before the stop',
  )
  assert.ok(surface.listeners() > 0, 'the orbit made again')
  controls.dispose()
})

test('while off a kind makes no controller of the character; another kind is neither made nor disposed by a turn', () => {
  const { controls, loop, made, surface } = handWorld('orbit')
  const turn = controlsPawnSwitch(controls)
  const orbiting = surface.listeners()
  turn.stop()
  assert.equal(surface.listeners(), orbiting, 'the orbit kept')
  controls.kind = 'character'
  assert.deepEqual([surface.listeners(), made.bodies, loop.waiting], [0, 0, false], 'none made')
  controls.kind = 'fly'
  const flying = surface.listeners()
  assert.ok(flying > 0, 'the flight made while off')
  const asked = made.frames
  turn.start()
  assert.deepEqual([surface.listeners(), made.frames], [flying, asked], 'the flight kept as it was')
  controls.dispose()
})

test('a world’s word on the pawn reaches its own controls alone; on by default, no part, no settings family', (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const { enabledByDefault, requires, parts } = PAWN_MODULE
  assert.deepEqual([enabledByDefault, requires, parts], [true, [], []])
  assert.equal(Object.values(MODULE_SETTING_FAMILIES).includes('pawn'), false)
  const gpu = fakeDevice(BACKEND)
  const worlds = [0, 1].map(() =>
    createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device }),
  )
  t.after(() => worlds.forEach((world) => world.dispose()))
  const loops = worlds.map((world) => controlsLoop(world.controls))
  for (const world of worlds) world.controls.possess({ body: new Object3D() })
  const placing = () => loops.map(({ place }) => typeof place)
  assert.deepEqual(placing(), ['function', 'function'], 'each pawn’s controller made')
  worlds[0].modules.set('pawn', false)
  assert.equal(worlds[0].modules.state('pawn').enabled, false)
  assert.deepEqual(placing(), ['undefined', 'function'], 'its own controls alone given back')
  worlds[0].modules.clear('pawn')
  assert.deepEqual(placing(), ['function', 'function'], 'its word taken back, made again')
})
