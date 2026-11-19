// What a vehicle is heard making, read without audio, by the levels and pitches its sounds are
// written and the samples they play: its engine's firing note follows its revolutions, louder on
// load; its tyres squeal from the marks' slideStart on, louder as they slide; a harder knock is
// louder; a tick allocates nothing once its sounds are made; the module's stop lets them go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leastHeapGrowth } from '../../../runtime/collect.fixture.ts'
import { VEHICLE_SPECS } from '../../../physics/index.ts'
import { bodyOfNode } from '../../../physics/body/engine.ts'
import { VEHICLE_SOUNDS_RULES } from '../../../contracts/vehicleSoundsOptions.ts'
import { VEHICLE_SOUNDS_MODULE } from '../descriptor.ts'
import { vehicleSoundFault } from '../options/vehicleSoundOptions.ts'
import { isInternal } from '../../../world/object/internalNode.ts'
import type { Sound } from '../../audio/engine.ts'
import { engineBuffers, sharedBuffers } from './buffers.ts'
import { voiceVehicle } from './voiceVehicle.ts'
import { drawEngine, SAMPLE_RATE } from './synth.ts'
import {
  audioClock,
  drawnNow,
  GROUND,
  soundRig,
  stepsOf,
  tickWords,
} from './vehicleSounds.fixture.ts'

/** The car's engine: its V8's cylinders, four strokes, its idle and redline. */
const { idleRPM, maxRPM } = VEHICLE_SPECS.car
const CYLINDERS = 8
/** The firing note of an engine of `CYLINDERS` turning at `rpm`: `rpm / 60 × cylinders / 2`. */
const firing = (rpm: number) => (rpm / 60) * (CYLINDERS / 2)

/** The likeness of `samples` to themselves `lag` samples later, -1 to 1. */
function likeness(samples: Float32Array, lag: number) {
  let both = 0,
    self = 0
  for (let k = 0; k + lag < samples.length; k++) {
    both += samples[k] * samples[k + lag]
    self += samples[k] * samples[k]
  }
  return both / self
}

test('the vehicle sounds module is on by default, with no part nor requirement', () => {
  const { name, enabledByDefault, requires, parts } = VEHICLE_SOUNDS_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['vehicleSounds', true, [], []])
})

test("the vehicles' overall level is their mix class's alone: no setting of the family doubles it", () => {
  assert.equal(Object.hasOwn(VEHICLE_SOUNDS_RULES, 'vehicleSoundsVolume'), false)
})

test('an engine loop fires its cylinders at their note: the loop repeats at the firing period', () => {
  const loop = drawnNow(drawEngine(CYLINDERS, 4, 0.5, Math.sqrt(idleRPM * maxRPM), true))
  const period = SAMPLE_RATE / firing(loop.rpm)
  assert.ok(Math.abs(loop.rpm / Math.sqrt(idleRPM * maxRPM) - 1) < 0.01, `${loop.rpm} rpm held`)
  const at = likeness(loop.samples, Math.round(period)),
    half = likeness(loop.samples, Math.round(period / 2))
  assert.ok(at > 0.8 && at > half + 0.3, `like itself a firing later ${at}, half one ${half}`)
})

test("a vehicle's loops are drawn in slices: no step draws a whole loop", () => {
  const samples = drawnNow(drawEngine(CYLINDERS, 4, 0.5, 2049, true)).samples.length
  const steps = stepsOf(engineBuffers(soundRig().store.makeBuffer, CYLINDERS, 4, 0.5, 2049))
  assert.ok(steps >= (2 * samples) / 4096, `${steps} steps for two loops of ${samples} samples`)
  assert.ok(stepsOf(sharedBuffers(() => ({ duration: 1 }))) > 40, 'the shared loops too')
})

test('an engine turning a few revolutions a minute draws one loop of its length at most', () => {
  const loop = drawnNow(drawEngine(CYLINDERS, 4, 0.5, 1, true))
  assert.ok(loop.samples.length <= 2.25 * SAMPLE_RATE, `${loop.samples.length} samples`)
  assert.ok(Math.abs(loop.rpm / 80 - 1) < 0.01, `a cycle filling 1.5 s: ${loop.rpm} rpm held`)
})

test("an engine idling at 0 is pitched within the audio's range: its loops drawn at a quarter of its redline", () => {
  const { car, ticks, sound } = soundRig()
  car.set({ idleRPM: 0 })
  ticks({ rpm: maxRPM, throttle: 0.4 })
  const pitch = sound('engine')!.pitch
  assert.ok(pitch > 3.9 && pitch < 4.1, `at its redline ${pitch}`)
})

test("the engine's firing note follows its revolutions, its level its load", () => {
  const { ticks, sound } = soundRig()
  ticks({ rpm: 1000 })
  const on = sound('engine')!,
    off = sound('engine-off-load')!
  assert.ok(on && off, 'its engine heard on load and off')
  const loopRpm = drawnNow(
    drawEngine(CYLINDERS, 4, 0.5, Math.round(Math.sqrt(idleRPM * maxRPM)), true),
  ).rpm
  for (const rpm of [idleRPM, 1500, 3000, 5500]) {
    ticks({ rpm })
    const heard = firing(loopRpm) * on.pitch
    assert.ok(Math.abs(heard / firing(rpm) - 1) < 0.003, `${rpm} rpm: ${heard} Hz`)
    assert.equal(off.pitch, on.pitch, 'both loops at one pitch')
  }
  ticks({ rpm: 3000, throttle: 0 })
  const coasting = [on.volume, off.volume]
  ticks({ rpm: 3000, throttle: 1 })
  assert.ok(on.volume > 0 && off.volume < 0.01, 'on load, the loaded loop alone')
  assert.ok(coasting[0] < 0.01 && coasting[1] > 0, 'off load, the unloaded loop alone')
  assert.ok(on.volume > coasting[1] * 3, 'louder on load')
  const slower = on.volume
  ticks({ rpm: 5500, throttle: 1 })
  assert.ok(on.volume > slower * 2, `louder as it turns faster: ${slower} then ${on.volume}`)
})

test('an engine drawn again cross-fades: its old loops fade out and go, new ones fade in', () => {
  const { car, ticks, body, sound } = soundRig()
  ticks({})
  const before = sound('engine')!,
    buffer = before.buffer
  car.set({ sound: { cylinders: 6 } })
  ticks({}, 1)
  assert.equal(before.buffer, buffer, 'the old loop never restarted in place')
  const after = sound('engine')!
  assert.notEqual(after, before, 'a loop of its own for the new drawing')
  assert.ok((after._start?.fade ?? 0) > 0, 'faded in')
  ticks({}, 30)
  assert.equal(before.parent, null, 'the old one taken off once faded')
  assert.equal(body.children.filter((node) => node.name.startsWith('vehicle-')).length, 6)
})

test("a parked car whose sound is set is heard on at once: its new loops at the old ones' level and pitch, the old ones gone with no tick", () => {
  const drawings: Iterator<unknown>[] = []
  const { car, body, tick, wait, sound } = soundRig((steps) => void drawings.push(steps))
  tick({ rpm: 3000, throttle: 1 })
  drawnNow(drawings.shift()!)
  tick({ rpm: 3000, throttle: 1 })
  const before = sound('engine')!
  assert.ok(before.volume > 0, 'heard')
  car.set({ sound: { timbre: 0.7 } })
  tick({ rpm: 3000, throttle: 1 })
  // The car parked: its drawing ends with no tick after it.
  drawnNow(drawings.shift()!)
  const after = sound('engine')!
  assert.notEqual(after, before)
  assert.equal(after.volume, before.volume, 'at the level the old one was written')
  assert.ok(Math.abs(after.pitch / before.pitch - 1) < 0.01, 'at its pitch')
  wait(0.5)
  assert.equal(before.parent, null, 'the old one taken off once faded, with no tick')
  assert.equal(body.children.filter((node) => node.name.endsWith('-fading')).length, 0)
})

test('an engine drawn twice within a fade lets each old pair fade out whole, then takes both off', () => {
  const { car, body, ticks, wait, sound } = soundRig()
  ticks({})
  const first = sound('engine')!
  car.set({ sound: { timbre: 0.7 } })
  ticks({}, 1)
  const second = sound('engine')!
  car.set({ sound: { timbre: 0.3 } })
  ticks({}, 1)
  assert.notEqual(sound('engine'), second, 'drawn twice')
  assert.equal(first.parent, body, 'the first pair still fading, not cut')
  assert.equal(second.parent, body, 'the second pair fading')
  wait(0.5)
  assert.deepEqual([first.parent, second.parent], [null, null], 'both taken off once faded')
})

test('old loops wait for their fade on a running audio clock; on one that stands still, they go at the next pass', () => {
  const audio = audioClock()
  const { car, body, ticks, wait, sound } = soundRig(drawnNow, audio)
  ticks({})
  const before = sound('engine')!
  car.set({ sound: { timbre: 0.7 } })
  ticks({}, 1)
  audio.time = 0.05
  wait(0.11)
  assert.equal(before.parent, body, 'the clock runs, short of its fade’s end: still fading')
  // The page's audio suspended from here: its clock stands where it was.
  wait(0.11)
  assert.equal(before.parent, null, 'a clock standing still renders nothing: taken off')
})

test('past the most old pairs fading at once, the oldest is cut short by a fade of its own, never cut off', () => {
  const audio = audioClock()
  const { car, body, ticks, wait, sound } = soundRig(drawnNow, audio)
  ticks({})
  const replaced: Sound[] = []
  for (const timbre of [0.1, 0.2, 0.3, 0.4, 0.5]) {
    replaced.push(sound('engine')!)
    car.set({ sound: { timbre } })
    ticks({}, 1)
  }
  const [oldest, next] = replaced
  assert.equal(oldest.parent, body, 'still on the vehicle: no click')
  assert.equal(audio.fades.get(oldest), 0.005, 'faded out short')
  assert.equal(audio.fades.get(next), 0.1, 'the others fade whole')
  audio.time = 0.01
  wait(0.11)
  assert.equal(oldest.parent, null, 'taken off once its short fade ended')
  assert.equal(next.parent, body, 'the others still fading')
})

test('the limiter is heard while the physics says it cuts: the loaded loop cuts in and out', () => {
  const { tick, ticks, sound } = soundRig()
  ticks({ rpm: maxRPM, throttle: 1, limiting: 1 })
  const levels = new Set<number>()
  for (let k = 0; k < 30; k++) {
    tick({ rpm: maxRPM, throttle: 1, limiting: 1 })
    levels.add(sound('engine')!.volume > 0 ? 1 : 0)
  }
  assert.deepEqual([...levels].sort(), [0, 1])
})

test('at the redline floored, no limiter is heard where the physics cuts none', () => {
  const { tick, ticks, sound } = soundRig()
  ticks({ rpm: maxRPM, throttle: 1 })
  const levels = new Set<number>()
  for (let k = 0; k < 30; k++) {
    tick({ rpm: maxRPM, throttle: 1 })
    levels.add(sound('engine')!.volume > 0 ? 1 : 0)
  }
  assert.deepEqual([...levels], [1], 'the loaded loop never cut')
})

test('the limiter is heard at any tick rate: at 15 ticks a second the loaded loop still cuts in and out', () => {
  const { store, tick, sound } = soundRig()
  // Off the half periods' edges: a tick lands within one, never on its boundary.
  store.clock![0] = 0.01
  const levels = new Set<number>()
  for (let k = 0; k < 30; k++) {
    tick({ rpm: maxRPM, throttle: 1, limiting: 1 }, 1 / 15)
    if (k >= 2) levels.add(sound('engine')!.volume > 0 ? 1 : 0)
  }
  assert.deepEqual([...levels].sort(), [0, 1])
})

test('the engine is heard at the throttle the physics applied, not at the pedal', () => {
  const { ticks, sound } = soundRig()
  ticks({ rpm: 3000, throttle: 1 })
  const on = sound('engine')!,
    off = sound('engine-off-load')!,
    full = on.volume
  // The pedal floored, the traction limit cutting the engine to a quarter of its torque.
  ticks({ rpm: 3000, throttle: 1, applied: 0.25 })
  assert.ok(on.volume > 0 && on.volume < 0.6 * full, `cut: ${on.volume} of ${full}`)
  assert.ok(off.volume > 0, 'its unloaded loop heard beside it')
  // The pedal let go, a shift's blip driving the engine whole.
  ticks({ rpm: 3000, throttle: 0, applied: 1 })
  assert.ok(Math.abs(on.volume - full) < 0.03 * full, `blipped, on load: ${on.volume}`)
})

test("the engine's load follows the physics at its next tick, through no filter of its own", () => {
  const { tick, ticks, sound } = soundRig()
  ticks({ rpm: 3000, throttle: 0 })
  tick({ rpm: 3000, throttle: 1 })
  const first = sound('engine')!.volume
  ticks({ rpm: 3000, throttle: 1 })
  assert.equal(sound('engine')!.volume, first, 'loaded whole at the first tick')
})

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
