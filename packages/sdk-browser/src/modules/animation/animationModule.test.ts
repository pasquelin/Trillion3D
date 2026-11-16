// The animation is a module, on by default: a world that says nothing of it advances its mixers and
// its sequences as it always did, and a call that asks the mixers' rich update fetches the graph's
// family at once. Switched off, its step advances neither — each holds its pose, and goes on from
// there once it is back on —, and its frames wait for none of its code. Its part `cinematics`
// alone stops the sequences. The deformation's animation banks are no part of it. What a world
// holds of the rich update's asks: `animationModuleRich.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ANIMATION_MODULE } from '../../../../sdk-core/src/modules/animation/descriptor.ts'
import { createBankClock } from '../../../../sdk-core/src/world/animation/bankClock.ts'
import { richUpdate } from '../../../../sdk-core/src/world/animation/mixer.ts'
import { near, pageOf, worldOf } from './animationModule.fixture.ts'

test('the animation module is on by default, its part the cinematics', () => {
  assert.deepEqual(
    [ANIMATION_MODULE.name, ANIMATION_MODULE.enabledByDefault, ANIMATION_MODULE.parts],
    ['animation', true, ['cinematics']],
  )
  assert.deepEqual(ANIMATION_MODULE.requires, [])
})

test('a world that plays nothing: its stop and start ask nothing, fetch nothing', (t) => {
  const world = worldOf(t)
  world.modules.page.set('animation', false)
  world.modules.page.set('animation', true)
  world.modules.page.set('animation', { cinematics: false })
  world.modules.page.set('animation', { cinematics: true })
  assert.deepEqual([world.told.frames, world.fetched()], [0, 0])
})

test('a world that plays nothing asks no frame at its start while another world plays', (t) => {
  const page = pageOf(t)
  const [still, busy] = [page.world(), page.world()]
  busy.playing()
  busy.sequence()
  still.modules.page.set('animation', false)
  still.modules.page.set('animation', true)
  still.modules.page.set('animation', { cinematics: false })
  still.modules.page.set('animation', { cinematics: true })
  assert.equal(still.told.frames, 0, 'what plays is the other world’s')
})

test('no word: the step advances the mixers and the sequences, a layered call fetches at once', (t) => {
  const world = worldOf(t)
  assert.deepEqual(world.modules.page.state('animation'), {
    enabled: true,
    by: 'default',
    parts: { cinematics: {} },
  })
  world.playing()
  const sequence = world.sequence()
  for (let f = 0; f < 3; f++) world.step()
  assert.ok(near(world.arm.position.x, 2), `its clip advanced (${world.arm.position.x})`)
  assert.ok(near(sequence.time, 0.2), `its sequence moved (${sequence.time})`)
  world.layered()
  assert.deepEqual([world.fetched(), world.waits()], [1, true], 'fetched at the call, waited for')
  assert.equal(world.told.frames, 0, 'no frame of its own')
})

test('off: the step advances nothing, a layered call fetches nothing and holds no frame', (t) => {
  const world = worldOf(t)
  world.playing()
  const sequence = world.sequence()
  world.step()
  world.step()
  world.modules.page.set('animation', false)
  for (let f = 0; f < 3; f++) assert.equal(world.step(), false, 'nothing asks the next frame')
  assert.ok(near(world.arm.position.x, 1), `its clip held (${world.arm.position.x})`)
  assert.ok(near(sequence.time, 0.1), `its sequence held (${sequence.time})`)
  world.layered()
  assert.equal(richUpdate.asked, false, 'held by its world: nothing asked')
  assert.deepEqual([world.fetched(), world.waits()], [0, false], 'neither fetched nor waited for')
})

test('back on, what was asked is fetched, a frame asked, and each goes on from where it stood', (t) => {
  const world = worldOf(t)
  world.playing()
  const sequence = world.sequence()
  world.step()
  world.step()
  world.modules.page.set('animation', false)
  world.layered()
  for (let f = 0; f < 5; f++) world.step()
  world.modules.page.set('animation', true)
  assert.deepEqual([world.fetched(), world.waits()], [1, true], 'what it held asked now')
  assert.equal(world.told.frames, 1, 'what stood still plays: one frame asked')
  world.step()
  assert.ok(
    near(world.arm.position.x, 2),
    `its clip one step on, no jump (${world.arm.position.x})`,
  )
  assert.ok(near(sequence.time, 0.2), `its sequence one step on, no jump (${sequence.time})`)
})

test('the part cinematics off stops the sequences alone; back on, they go on', (t) => {
  const world = worldOf(t)
  world.playing()
  const sequence = world.sequence()
  world.step()
  world.modules.page.set('animation', { cinematics: false })
  world.step()
  world.step()
  assert.ok(near(world.arm.position.x, 2), `its clip advanced (${world.arm.position.x})`)
  assert.equal(sequence.time, 0, 'its sequence held')
  world.modules.page.set('animation', { cinematics: true })
  assert.equal(world.told.frames, 1, 'the sequence still plays: one frame asked')
  world.step()
  assert.ok(near(sequence.time, 0.1), `one step on (${sequence.time})`)
})

test('off, the animation banks still advance: they are the deformation’s', (t) => {
  const world = worldOf(t)
  const clock = createBankClock({
    bakes: [{ joints: 1, frames: 25, inverseAt: 0, keysAt: 12, rate: 24 }],
    items: [
      {
        bake: 0,
        looping: true,
        position: 0,
        playRate: 1,
        minScreenSize: 0,
        bounds: new Float64Array(6),
        mesh: 0,
      },
    ],
    pool: new Float32Array(0),
  })
  clock.own(world.arm)
  world.modules.page.set('animation', false)
  for (let f = 0; f < 3; f++) world.step()
  assert.ok(near(clock.time[0]!, 0.1), `its clock moved (${clock.time[0]})`)
})
