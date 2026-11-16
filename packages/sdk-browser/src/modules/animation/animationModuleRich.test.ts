// A world's switch governs the mixers' rich update for the mixers of ITS scene alone: the ask of a
// mixer under the scene of a world whose animation is off is held by that world — nothing fetched,
// no frame waiting — and asked again at its start; a mixer under no world's scene, or under a scene
// that animates, fetches at once, as before modules. The world keeps no mixer: a mixer asks again
// at its next call or update, and the world's start asks for those still playing under its scene —
// one the page took out of it meanwhile asks where it stands, at its own next update.
import test from 'node:test'
import assert from 'node:assert/strict'
import { richUpdate } from '../../../../sdk-core/src/world/animation/mixer.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { layered, pageOf } from './animationModule.fixture.ts'

test('a mixer no world holds fetches at once, though a world stands with its animation off', (t) => {
  const page = pageOf(t)
  const world = page.world()
  world.modules.page.set('animation', false)
  layered(new Object3D())
  assert.deepEqual([page.fetched(), richUpdate.asked], [1, true])
})

test('a mixer under an off world’s scene: held, nothing asked; asked at that world’s start', (t) => {
  const page = pageOf(t)
  const world = page.world()
  world.modules.page.set('animation', false)
  world.layered()
  assert.deepEqual([page.fetched(), richUpdate.asked, world.waits()], [0, false, false], 'held')
  world.modules.page.set('animation', true)
  assert.deepEqual([page.fetched(), world.waits()], [1, true], 'asked at its start')
})

test('back on, a world asks nothing for a mixer under its scene that needs no rich update', (t) => {
  const page = pageOf(t)
  const world = page.world()
  world.playing()
  world.modules.page.set('animation', false)
  world.modules.page.set('animation', true)
  assert.deepEqual([page.fetched(), richUpdate.asked], [0, false])
})

test('two worlds, one off: each governs the mixers of its own scene', (t) => {
  const page = pageOf(t)
  const [off, on] = [page.world(), page.world()]
  off.modules.page.set('animation', false)
  off.layered()
  assert.equal(page.fetched(), 0, 'the off world holds its own')
  on.layered()
  assert.deepEqual([page.fetched(), on.waits(), off.waits()], [1, true, false], 'the other fetches')
})

test('the off world destroyed: what it held of a mixer still under its scene goes with it', (t) => {
  const page = pageOf(t)
  const world = page.world()
  world.modules.page.set('animation', false)
  world.layered()
  world.modules.dispose()
  assert.deepEqual([page.fetched(), richUpdate.asked], [0, false])
})

test('taken out of the off world’s scene: not asked at the world’s start, fetched at its own next update', (t) => {
  const page = pageOf(t)
  const world = page.world()
  world.modules.page.set('animation', false)
  const mixer = world.layered()
  world.scene.remove(mixer.root) // the page's own node now, under no world's scene
  world.modules.page.set('animation', true)
  assert.deepEqual([page.fetched(), richUpdate.asked], [0, false], 'the world kept nothing of it')
  mixer.update(0.1) // the page advances its own mixer
  assert.deepEqual([page.fetched(), richUpdate.asked], [1, true], 'asked where it stands')
})
