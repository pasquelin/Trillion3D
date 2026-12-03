// What a vehicle is heard making at its tyres and its knocks: the squeal under the marks' slideStart, the roll, the knock weighed by the mass the physics gives.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bodyOfNode } from '../../../physics/body/engine.ts'
import { GROUND, soundRig } from './vehicleSounds.fixture.ts'

test("the squeal is silent under the marks' slideStart and grows with the slide, on a road", () => {
  const { ticks, sound } = soundRig()
  const squeal = (across: number, ground: number = GROUND.asphalt) => {
    ticks({ across, ground }, 2)
    return sound('tyre-squeal')!.volume
  }
  assert.equal(squeal(0), 0, 'rolling')
  assert.equal(squeal(1.4), 0, 'under the 1.5 m/s a mark is laid from')
  const levels = [2, 3, 4.5, 6].map((across) => squeal(across))
  for (let k = 1; k < levels.length; k++)
    assert.ok(levels[k] > levels[k - 1], `louder as it slides: ${levels.join(', ')}`)
  const pitchSliding = sound('tyre-squeal')!.pitch
  squeal(2)
  assert.ok(sound('tyre-squeal')!.pitch < pitchSliding, 'higher as it slides faster')
  assert.ok(squeal(6, GROUND.sand) < levels[3] / 5, 'sand keeps no rubber: hardly a squeal')
})

test('the tyres roll louder as the car goes faster, and crunch on loose ground', () => {
  const { ticks, sound } = soundRig()
  ticks({ speed: 10 })
  const slow = sound('tyre-roll')!.volume
  ticks({ speed: 30 })
  assert.ok(sound('tyre-roll')!.volume > slow * 3, 'louder past 30 dB a decade of speed')
  assert.equal(sound('tyre-roll-loose')!.volume, 0, 'no crunch on a road')
  ticks({ speed: 30, ground: GROUND.sand })
  assert.ok(sound('tyre-roll-loose')!.volume > 0 && sound('tyre-roll')!.volume < 0.01, 'sand')
})

test('a harder knock is louder; a nudge is not heard', () => {
  const { ticks, sound, strike } = soundRig()
  ticks({})
  const knock = sound('knock')!
  strike(100)
  assert.equal(knock.playing, false, '0.07 m/s on 1,470 kg: under 0.15 m/s')
  const heard = [1000, 4000, 16000].map((impulse) => {
    strike(impulse)
    assert.equal(knock.playing, true, `${impulse} N·s played`)
    knock.stop()
    return [knock.volume, knock.pitch]
  })
  for (let k = 1; k < heard.length; k++) {
    assert.ok(heard[k][0] > heard[k - 1][0], `louder: ${heard.join(' ')}`)
    assert.ok(heard[k][1] < heard[k - 1][1], 'and lower')
  }
})

test("a step's contacts play one knock, the hardest's, whatever their order", () => {
  const { ticks, sound, strike } = soundRig()
  ticks({})
  const knock = sound('knock')!
  strike(16000)
  const alone = [knock.volume, knock.pitch]
  knock.stop()
  for (const impulse of [4000, 16000, 1000]) strike(impulse, 100)
  assert.deepEqual([knock.volume, knock.pitch], alone, 'the hardest heard')
  knock.stop()
  strike(16000, 100)
  assert.equal(knock.playing, false, 'played once')
})

test('a contact under the least knock is made into no event: the body listens from the knock heard', () => {
  const { ticks, body, store } = soundRig()
  ticks({})
  const physics = bodyOfNode(body)!
  assert.equal(physics._contactLeast, 1470 * 0.15, 'its mass times the least speed change heard')
  store.write({ ...store.settings, vehicleSoundsImpactMinSpeed: 0.3 })
  ticks({}, 1)
  assert.equal(physics._contactLeast, 1470 * 0.3, 'followed from the next tick')
})

test('a knock is weighed by the mass the physics weighs the body at, not the one the page declared', () => {
  const { ticks, body, sound, strike } = soundRig()
  // Its body declares 1,470 kg; the physics weighs it at 3,000.
  ticks({ mass: 3000 })
  const physics = bodyOfNode(body)!
  assert.equal(physics._contactLeast, 3000 * 0.15, "the physics' mass times the least heard")
  strike(400)
  assert.equal(sound('knock')!.playing, false, '0.13 m/s on 3,000 kg: under 0.15 m/s')
  ticks({ mass: 0 }, 1)
  assert.equal(physics.listens, false, 'none weighed: no contact listened for')
})

test("a body's physics written again: its knocks are heard on the new one from the next tick", () => {
  const { ticks, sound, strike, body } = soundRig()
  ticks({})
  body.physics = { type: 'dynamic', mass: 1470 }
  ticks({}, 1)
  strike(4000)
  assert.equal(sound('knock')!.playing, true)
})
