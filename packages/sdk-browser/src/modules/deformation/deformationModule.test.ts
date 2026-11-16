// The deformation is a module, on by default: a world that says nothing of it draws its characters
// as it always did. Its word turns the world's gate and is told to the world's open session, which
// follows it (`Engine.followDeformation`, an image asked where that changed what it draws); a turn
// no session heard — one was being prepared — is told to the session the world opens next, and a
// session opened with no turn unheard is told nothing. The animation is another module: its clips
// advance while the deformation is off, and a pose written by hand is drawn while the animation is
// off. What a session does of the word: `deformationTurn.test.ts`.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DEFORMATION_MODULE } from '../../../../sdk-core/src/modules/deformation/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { animation } from '../../../../sdk-core/src/world/animation/engine.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import { createWorldAnimation } from '../animation/engine.ts'
import { createDeformationGate, createDeformationLife } from './world/engine.ts'
import { createDeformationFrame } from './frame.ts'
import { deformedOf } from './source.ts'

/** A world's modules over its deformation's life and its animation: the words the life told the
 *  world, a session open to hear them while `open.now`. */
function worldOf(t: TestContext) {
  const gate = createDeformationGate()
  const open = { now: false }
  let told = 0
  const life = createDeformationLife(gate, () => (told++, open.now))
  const scene = object.group()
  const animations = createWorldAnimation(() => {}, scene)
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { deformation: life },
    animation: animations,
  })
  t.after(() => modules.dispose())
  return { gate, modules, open, runs: animations.runs, told: () => told }
}

test('the deformation module is on by default, with no part; the animation settings are its own', () => {
  const { name, enabledByDefault, requires, parts } = DEFORMATION_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['deformation', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.animation, 'deformation', 'the banks read them alone')
})

test('its word turns the gate and is told; a turn no session heard is told to the next one opened', (t) => {
  const world = worldOf(t)
  const { enabled, by } = world.modules.page.state('deformation')
  assert.deepEqual([enabled, by, world.gate.drawn, world.told()], [true, 'default', true, 0])
  world.modules.opened()
  assert.equal(world.told(), 0, 'a session opened with no turn unheard is told nothing')
  world.modules.page.set('deformation', false)
  assert.deepEqual([world.gate.drawn, world.told()], [false, 1])
  world.open.now = true
  world.modules.opened()
  assert.equal(world.told(), 2, 'the stop no session heard, told to the session opened next')
  world.modules.opened()
  assert.equal(world.told(), 2, 'heard: told no more')
  world.modules.page.set('deformation', false)
  assert.equal(world.told(), 2, 'a word that turns nothing tells nothing')
  world.modules.page.set('deformation', true)
  assert.deepEqual([world.gate.drawn, world.told()], [true, 3])
})

test("the world's open session follows each turn, an image asked where that changed it", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  world.modules.set('deformation', false)
  assert.deepEqual([told.followed, told.frames], [1, 1])
  world.modules.set('deformation', true)
  assert.deepEqual([told.followed, told.frames], [2, 2])
  told.held = false
  world.modules.set('deformation', false)
  assert.deepEqual([told.followed, told.frames], [3, 2], 'nothing changed: no image asked')
})

test('a stop written while a session opens is followed as it opens', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  world.modules.set('deformation', false)
  assert.equal(told.followed, 0, 'no session open to follow it')
  opened()
  assert.equal(told.followed, 1, 'the session opened follows it')
  opened()
  assert.equal(told.followed, 1, 'heard: the next session is told nothing')
})

test('animation on, deformation off: the clips still advance, the models drawn at rest', (t) => {
  const world = worldOf(t)
  world.modules.page.set('deformation', false)
  assert.deepEqual([world.runs.clips, world.gate.drawn], [true, false])
})

test('deformation on, animation off: a pose written by hand is drawn', (t) => {
  const world = worldOf(t)
  world.modules.page.set('animation', false)
  assert.deepEqual([world.runs.clips, world.gate.drawn], [false, true])
  const root = object.group(),
    hip = object.group(),
    knee = object.group()
  knee.position.set(0, 1, 0)
  root.add(hip.add(knee))
  root.updateMatrixWorld(true)
  const body = { skeleton: animation.skeleton([hip, knee]) }
  const measured = { deformation: { joints: [0, 0.5, 0, 0.5, 0, 1.5, 0, 0.5], targets: [] } }
  const identity = { elements: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) }
  const frame = createDeformationFrame([deformedOf(body, measured, identity)])
  frame.update()
  knee.quaternion.setFromAxisAngle({ x: 0, y: 0, z: 1 }, HALF_PI)
  root.updateMatrixWorld(true)
  assert.equal(frame.update(), true, 'the bone written by hand moves the record')
  assert.equal(frame.moving[0], 1)
})
