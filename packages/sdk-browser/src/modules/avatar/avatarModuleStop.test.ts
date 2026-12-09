// The avatar module's stop and start on a world's controls (`avatarSwitch`): the stop gives back the
// controller of the character or the avatar in hand and what the avatar family made of the controls —
// the avatar's arm's sweep, the character let go —, the avatar left in hand and told nothing, its arm's
// settings kept; while off, a kind or a possession makes no controller; the start makes them again
// and asks a frame, an avatar whose body left the world meanwhile let go of instead; controls of
// another kind are neither made nor disposed by a turn. A world's word reaches its own controls
// alone; the module is on by default, has no part and no settings family.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { AVATAR_MODULE } from '../../../../sdk-core/src/modules/avatar/engine.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { handWorld, linked } from '../../session/world/controls/controlsHand.fixture.ts'
import { told } from '../../session/world/controls/avatarTold.fixture.ts'
import { controlsLoop, controlsAvatarSwitch } from '../../session/world/controls/controlsHandle.ts'
import { armOf } from '../../session/world/controls/possession.ts'
import { pageWorld, quietPage } from '../../session/world/drawingWorld.fixture.ts'

test('the stop gives back the avatar’s controller and its sweep, the avatar kept in hand; the start makes them again', () => {
  const unprobed: Object3D[] = []
  const { controls, loop, frame, made, surface } = handWorld('orbit', {
    unprobe: (node) => void unprobed.push(node),
  })
  const turn = controlsAvatarSwitch(controls)
  const heard: string[] = []
  const avatar = told(heard, 'P')
  controls.possess(avatar)
  frame()
  const listening = surface.listeners()
  assert.ok(listening > 0 && typeof loop.place === 'function', 'its controller places the camera')
  turn.stop()
  assert.deepEqual(
    [surface.listeners(), loop.place, loop.eyes, loop.waiting],
    [0, undefined, undefined, false],
    'its controller given back, nothing waited for',
  )
  assert.deepEqual(unprobed, [avatar.body], 'its arm’s sweep given back')
  assert.deepEqual([controls.avatar === avatar, controls.kind, heard], [true, 'avatar', ['P+']])
  controls.armLength = 9
  frame()
  assert.equal(surface.listeners(), 0, 'a frame makes none while off')
  const asked = made.frames
  turn.start()
  assert.ok(made.frames > asked, 'its first frame asked')
  frame()
  assert.deepEqual([surface.listeners(), typeof loop.place], [listening, 'function'], 'made again')
  assert.deepEqual([armOf(avatar).armLength, heard], [9, ['P+']], 'its arm kept, told nothing')
  controls.dispose()
})

test('the character let go while an avatar is in hand is given back at the stop, made anew once taken again', () => {
  const { controls, frame, made, surface } = handWorld('character')
  const turn = controlsAvatarSwitch(controls)
  frame()
  controls.possess(told([], 'P'))
  frame()
  assert.equal(made.bodies, 1, 'one character, let go and kept standing')
  turn.stop()
  assert.equal(
    surface.listeners(),
    0,
    'the avatar’s controller and the character let go given back',
  )
  turn.start()
  controls.unpossess()
  frame()
  assert.deepEqual([controls.avatar, made.bodies], ['character', 2], 'the character made anew')
  controls.dispose()
})

test('an avatar whose body left the world while off is let go of at the start, no controller nor sweep made for it', () => {
  const probed: Object3D[] = []
  const { controls, frame, surface } = handWorld('orbit', {
    probe: (node) => (probed.push(node), null),
  })
  const turn = controlsAvatarSwitch(controls)
  const heard: string[] = []
  const avatar = told(heard, 'P')
  const scene = linked()
  scene.add(avatar.body)
  controls.possess(avatar)
  frame()
  turn.stop()
  scene.remove(avatar.body)
  turn.start()
  assert.deepEqual(
    [heard, controls.avatar, controls.kind, probed.length],
    [['P+', 'P-'], null, 'orbit', 1],
    'told it is let go, the controls back to the orbit, its sweep asked once, before the stop',
  )
  assert.ok(surface.listeners() > 0, 'the orbit made again')
  controls.dispose()
})

test('while off a kind makes no controller of the character; another kind is neither made nor disposed by a turn', () => {
  const { controls, loop, made, surface } = handWorld('orbit')
  const turn = controlsAvatarSwitch(controls)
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

test('a world’s word on the avatar reaches its own controls alone; on by default, no part, no settings family', (t) => {
  const gpu = quietPage(t)
  const { enabledByDefault, requires, parts } = AVATAR_MODULE
  assert.deepEqual([enabledByDefault, requires, parts], [true, [], []])
  assert.equal(Object.values(MODULE_SETTING_FAMILIES).includes('avatar'), false)
  const worlds = [0, 1].map(() => pageWorld(gpu))
  t.after(() => worlds.forEach((world) => world.dispose()))
  const loops = worlds.map((world) => controlsLoop(world.controls))
  for (const world of worlds) world.controls.possess({ body: new Object3D() })
  const placing = () => loops.map(({ place }) => typeof place)
  assert.deepEqual(placing(), ['function', 'function'], 'each avatar’s controller made')
  worlds[0].modules.set('avatar', false)
  assert.equal(worlds[0].modules.state('avatar').enabled, false)
  assert.deepEqual(placing(), ['undefined', 'function'], 'its own controls alone given back')
  worlds[0].modules.clear('avatar')
  assert.deepEqual(placing(), ['function', 'function'], 'its word taken back, made again')
})
