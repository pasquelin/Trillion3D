// What a vehicle is heard making, read without audio, by the levels and pitches its sounds are
// written and the samples they play: its engine's firing note follows its revolutions, louder on
// load; its tyres squeal from the marks' slideStart on, louder as they slide; a harder knock is
// louder; a tick allocates nothing once its sounds are made; the module's stop lets them go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VEHICLE_SPECS } from '../../../physics/index.ts'
import { VEHICLE_SOUNDS_RULES } from '../../../contracts/vehicleSoundsOptions.ts'
import { VEHICLE_SOUNDS_MODULE } from '../descriptor.ts'
import type { Sound } from '../../audio/engine.ts'
import { engineBuffers, sharedBuffers } from './buffers.ts'
import { drawEngine, SAMPLE_RATE } from './synth.ts'
import { audioClock, drawnNow, soundRig, stepsOf } from './vehicleSounds.fixture.ts'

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

/** Whether the engine's loaded loop is heard (1) or not (0) over thirty ticks at the redline
 *  floored, the limiter cutting where `limiting`, once the engine settled there. */
function loadedLoopLevels(limiting: number) {
  const { tick, ticks, sound } = soundRig()
  const frame = { rpm: maxRPM, throttle: 1, limiting }
  ticks(frame)
  const levels = new Set<number>()
  for (let k = 0; k < 30; k++) {
    tick(frame)
    levels.add(sound('engine')!.volume > 0 ? 1 : 0)
  }
  return [...levels].sort()
}

test('the limiter is heard while the physics says it cuts: the loaded loop cuts in and out', () => {
  assert.deepEqual(loadedLoopLevels(1), [0, 1])
})

test('at the redline floored, no limiter is heard where the physics cuts none', () => {
  assert.deepEqual(loadedLoopLevels(0), [1], 'the loaded loop never cut')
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
