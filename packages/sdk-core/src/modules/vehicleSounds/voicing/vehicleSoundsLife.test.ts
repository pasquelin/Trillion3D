// The life of a vehicle's sounds: a drawing stopped or failed, what a tick allocates, the distance heard, the module off, the refusals.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leastHeapGrowth } from '../../../runtime/collect.fixture.ts'
import { vehicleSoundFault } from '../options/vehicleSoundOptions.ts'
import { isInternal } from '../../../world/object/internalNode.ts'
import { drawnNow, GROUND, soundRig, stepsOf, tickWords } from './vehicleSounds.fixture.ts'

test('a drawing stops at its first step after its vehicle is let go: nothing drawn past it', () => {
  const drawings: Iterator<unknown>[] = []
  const { store, tick, sound } = soundRig((steps) => void drawings.push(steps))
  tick({})
  assert.equal(drawings.length, 1, 'its loops asked')
  drawings[0].next()
  store.on = false
  assert.equal(stepsOf(drawings[0]), 0, 'no step drawn once let go')
  assert.equal(sound('engine'), undefined, 'no sound made')
})

/** Runs a drawing at once, as the page's task does: what it throws reported (`reportUncaught`),
 *  the next drawings run. */
const caught = (steps: Iterator<unknown>) => {
  try {
    drawnNow(steps)
  } catch {
    // Reported by the page's task.
  }
}

test('a drawing that threw waits no more: the next sound set draws again', () => {
  const { store, car, tick, sound } = soundRig(caught)
  const writable = store as { makeBuffer: typeof store.makeBuffer },
    make = store.makeBuffer
  writable.makeBuffer = () => {
    throw new Error('no buffer')
  }
  tick({})
  assert.equal(sound('engine'), undefined, 'none made by the drawing that threw')
  writable.makeBuffer = make
  car.set({ sound: { cylinders: 6 } })
  tick({})
  assert.ok(sound('engine'), 'drawn again')
})

test('a drawing that threw is drawn once again a second on, with no sound set; once, never in a loop', () => {
  const { store, tick, wait, sound } = soundRig(caught)
  const writable = store as { makeBuffer: typeof store.makeBuffer }
  let asked = 0
  writable.makeBuffer = () => {
    asked++
    throw new Error('no buffer')
  }
  tick({})
  assert.equal(asked, 1, 'drawn, threw')
  wait(1.1)
  assert.equal(asked, 2, 'drawn once again')
  wait(5)
  assert.equal(asked, 2, 'then waits for the next sound set')
  assert.equal(sound('engine'), undefined)
})

test('a buffer the page could not make for a moment: the car is heard a second on, with no sound set', () => {
  const { store, tick, wait, sound } = soundRig(caught)
  const writable = store as { makeBuffer: typeof store.makeBuffer },
    make = store.makeBuffer
  writable.makeBuffer = () => {
    writable.makeBuffer = make
    throw new Error('not yet')
  }
  tick({})
  assert.equal(sound('engine'), undefined, 'none made by the drawing that threw')
  wait(1.1)
  assert.ok(sound('engine'), 'drawn again')
})

test("a wheel's ground is named once a body: no tick hands its id to the host", () => {
  const { car, ticks } = soundRig()
  const host = car._host!,
    named = host.meshOf.bind(host)
  let calls = 0
  host.meshOf = (id) => {
    calls++
    return named(id)
  }
  ticks({}, 10)
  assert.equal(calls, car.wheels.length, 'once a wheel, at its first tick on the asphalt')
  ticks({ ground: GROUND.sand }, 10)
  assert.equal(calls, 2 * car.wheels.length, 'again where the body changes')
})

test('a tick allocates nothing once the sounds are made', () => {
  const { tickBy, sound } = soundRig()
  // Two states a tick apart whose every level and pitch moves past what the ear tells apart: each
  // written at every tick. Their figures fractional, as a drive's are: a whole one is no proof, V8
  // handing it on as a small integer where it would box a fractional one. Each written once
  // (`tickWords`): the fixture's reading of a state's fields would box them itself.
  const states = [
    tickWords({ rpm: 2000.5, throttle: 1, applied: 0.75, across: 3.5, speed: 15.5 }),
    tickWords({ rpm: 2600.5, throttle: 1, applied: 0.85, across: 5.5, speed: 25.5 }),
  ]
  tickBy(states[0])
  assert.ok(sound('engine'), 'made')
  let turn = 0
  const once = () => tickBy(states[turn++ & 1])
  const grown = leastHeapGrowth(once)
  assert.ok(grown < 50_000, `${grown} bytes over ten thousand ticks`)
})

test("a vehicle is heard by the audio's inverse distance law, from 2 m round its body to the distance set", () => {
  const { store } = soundRig()
  assert.deepEqual(store.attenuation, { radius: 2, falloffDistance: 238, curve: 'pointSource' })
})

test('the module off lets every sound go; on again, the vehicle is heard from its next tick', () => {
  const { store, ticks, body, sound } = soundRig()
  ticks({})
  assert.equal(body.children.filter((node) => node.name.startsWith('vehicle-')).length, 6)
  store.on = false
  assert.equal(sound('engine'), undefined, 'taken off the vehicle')
  ticks({}, 1)
  assert.equal(sound('engine'), undefined, 'none made while off')
  store.on = true
  ticks({}, 1)
  assert.ok(sound('engine'), 'made again')
})

test('settings written together are read once, at their next read', () => {
  const { store } = soundRig()
  const base = store.settings,
    revision = store.revision
  let reads = 0
  store.follow(() => {
    reads++
    return { ...base, vehicleSoundsDistance: 300, vehicleSoundsDoppler: 0.5 }
  })
  store.owe()
  store.owe()
  assert.equal(reads, 0, 'none read as they are written')
  assert.equal(store.settings.vehicleSoundsDistance, 300)
  assert.equal(store.settings.vehicleSoundsDoppler, 0.5)
  assert.deepEqual([reads, store.revision - revision], [1, 1], 'read once, counted once')
})

test('a distance written is heard at the next tick', () => {
  const { store, ticks, tick, sound } = soundRig()
  ticks({})
  const base = store.settings
  store.follow(() => ({ ...base, vehicleSoundsDistance: 100 }))
  tick({})
  assert.equal(sound('engine')!.attenuation?.falloffDistance, 98)
})

test('a body destroyed before its vehicle is let go: its sounds go with nothing thrown', () => {
  const { store, ticks, body } = soundRig()
  ticks({})
  body.destroy()
  assert.doesNotThrow(() => (store.on = false))
})

test("a vehicle's sounds are its own: no save writes them, no clone of its body carries them", () => {
  const { ticks, body } = soundRig()
  ticks({})
  const voiced = (node: typeof body) => node.children.filter((c) => c.name.startsWith('vehicle-'))
  assert.equal(voiced(body).length, 6)
  assert.ok(voiced(body).every(isInternal), 'made by the vehicle for itself')
  assert.equal(voiced(body.clone()).length, 0, 'a clone of its body carries none')
})

test("a vehicle's sound refuses what it cannot take, by name", () => {
  assert.equal(vehicleSoundFault({ cylinders: 6, strokes: 2, timbre: 1, volume: 2 }), undefined)
  for (const [options, fault] of [
    [{ cylinders: 3.5 }, /cylinders/],
    [{ cylinders: 17 }, /cylinders/],
    [{ strokes: 3 }, /strokes/],
    [{ timbre: 1.5 }, /timbre/],
    [{ volume: -1 }, /volume/],
    [{ pitch: 1 }, /no field pitch/],
  ] as const)
    assert.match(vehicleSoundFault(options as never) ?? '', fault)
})
