// A world's vehicle sounds over a car the tests drive by its state and its tyre words alone, as the
// physics writes them after a tick (`WHEEL_TYRE_AT`): its grounds by engine id — asphalt (0), sand
// (1) —, its body a dynamic one whose contacts a test hands it, the world's clock and the timers
// that run on it, buffers that keep their samples (no audio), a drawing of them run at once, step
// after step (`drawnNow`), and, where a test asks, a world that plays its sounds on a clock the test
// moves (`audioClock`).
import { HALF_PI } from '../../../../../math/src/constants.ts'
import { box, cylinder } from '../../../world/geometry/basic.ts'
import { Material } from '../../../world/material/material.ts'
import { Mesh } from '../../../world/object/mesh.ts'
import { Group } from '../../../world/object/object3d.ts'
import { vehicle, type PhysicsMaterialPreset } from '../../../physics/index.ts'
import { bodyOfNode } from '../../../physics/body/engine.ts'
import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from '../../../physics/vehicle/engine.ts'
import { playSoundsThrough, type Sound } from '../../audio/engine.ts'
import type { SceneLink } from '../../../world/object/sceneLink.ts'
import {
  createVehicleSoundsStore,
  holdVehicleSounds,
  type SampleScheduler,
} from '../store/soundStore.ts'
import { voiceVehicle } from './voiceVehicle.ts'

/** A buffer of no audio: its samples kept, its length in seconds. */
type KeptBuffer = { readonly duration: number; readonly samples: Float32Array }

/** A static ground of `matter`. */
function ground(matter: PhysicsMaterialPreset) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard', { physics: matter }))
  mesh.physics = { type: 'static' }
  return mesh
}

/** A world's sound clock a test moves by hand (`time`, seconds, standing still till it does), and
 *  the last fade each sound was asked, seconds (`fades`): every voice plays. */
export type AudioClock = { time: number; readonly fades: Map<Sound, number> }

/** A world's sound clock at 0, no fade asked (`AudioClock`). */
export const audioClock = (): AudioClock => ({ time: 0, fades: new Map() })

/** `root` a world's scene whose sounds play on `audio`'s clock, each fade asked written down. */
function playOn(root: Group, audio: AudioClock) {
  const link = { pose() {}, posed() {}, structure() {}, content() {} } as SceneLink
  root._link = link
  playSoundsThrough(link, {
    entered() {},
    left() {},
    asked() {},
    stop() {},
    seek: () => true,
    fade: (sound, seconds) => {
      audio.fades.set(sound, seconds)
      return true
    },
    changed() {},
    clock: () => audio.time,
  })
}

/** What a drawing in slices (`Drawing`) ends with, its steps run at once. */
export function drawnNow<T>(steps: Iterator<unknown, T>) {
  for (let step = steps.next(); ; step = steps.next()) if (step.done) return step.value
}

/** The steps `steps` takes to its end. */
export function stepsOf(steps: Iterator<unknown>) {
  let count = 0
  while (!steps.next().done) count++
  return count
}

/** The grounds' engine ids. */
export const GROUND = { asphalt: 0, sand: 1 } as const

/** What a tick says: the engine's revolutions, the accelerator the page asks and the throttle the
 *  physics applied (by default the one asked), the body's mass as the physics weighs it (kg, by
 *  default the 1,470 its body declares), the speed forward (m/s), and each wheel's slide along and
 *  across its tyre (m/s), its load (N) and its ground, all four alike; whether the physics' limiter
 *  cut the engine (1, by default 0). */
export type TickState = {
  rpm?: number
  throttle?: number
  applied?: number
  mass?: number
  speed?: number
  along?: number
  across?: number
  load?: number
  ground?: number
  limiting?: number
}

/** The words of a tick's state (`tickWords`), each figure said or its default. */
const TICK = {
  rpm: 0,
  throttle: 1,
  applied: 2,
  mass: 3,
  speed: 4,
  along: 5,
  across: 6,
  load: 7,
  ground: 8,
  limiting: 9,
} as const

/**
 * `given`'s figures as a tick reads them (`TICK`), each said or its default (`TickState`): what a
 * proof of no allocation writes once and ticks by (`tickBy`). A state's own fields read at each tick
 * are read by loads that met states of every shape the tests hand — a figure left out, another
 * said —: V8 reads them generically there and boxes each fractional figure it loads, 16 bytes of the
 * fixture's own a figure a tick, never the engine's.
 */
export function tickWords(given: TickState) {
  const { rpm = 2000, throttle = 0, speed = 10, along = 0, across = 0, load = 3600 } = given
  return Float64Array.of(
    rpm,
    throttle,
    given.applied ?? throttle,
    given.mass ?? 1470,
    speed,
    along,
    across,
    load,
    given.ground ?? GROUND.asphalt,
    given.limiting ?? 0,
  )
}

/** A car of 1,470 kg on four wheels in a world's vehicle sounds, its drawings run by `schedule` (by
 *  default at once, `drawnNow`), its sounds played on `audio`'s clock where given, in no world's
 *  sound else; `tick` writes its state and its tyres' words and voices it, the
 *  world's clock `dt` on, as `tickBy` does a state written once (`tickWords`); `wait` moves the
 *  clock on with no tick (a parked car); either runs the store's timers (`SoundTimer`) due by then;
 *  `sound` names one of its sounds. */
export function soundRig(schedule: SampleScheduler = drawnNow, audio?: AudioClock) {
  const root = new Group()
  if (audio) playOn(root, audio)
  const body = new Mesh(box(2, 0.5, 4), new Material('meshStandard'))
  body.physics = { type: 'dynamic', mass: 1470 }
  const wheels = [-1.25, 1.25].flatMap((z) =>
    [-0.8, 0.8].map((x) => {
      const wheel = new Mesh(cylinder(0.3, 0.3, 0.2), new Material('meshStandard'))
      wheel.position.set(x, -0.3, z)
      wheel.rotation.z = HALF_PI
      body.add(wheel)
      return wheel
    }),
  )
  root.add(body)
  const grounds = [ground('asphalt'), ground('sand')]
  const car = vehicle.car(body, { wheels })
  car._host = {
    drive() {},
    tune() {},
    meshOf: (id) => grounds[id] ?? null,
    moves: () => false,
    readTyres() {},
  }
  /** The store's timers, each run once the clock reaches its time. */
  const timers: { at: number; run: () => void }[] = []
  const store = createVehicleSoundsStore(
    (samples, rate): KeptBuffer => ({ duration: samples.length / rate, samples }),
    schedule,
    (seconds, run) => void timers.push({ at: store.clock![0] + seconds, run }),
  )
  store.clock = Float64Array.of(0)
  const runTimers = () => {
    for (let k = 0; k < timers.length;)
      if (timers[k].at <= store.clock![0]) timers.splice(k, 1)[0].run()
      else k++
  }
  /** The clock `seconds` on with no tick. */
  const wait = (seconds: number) => {
    store.clock![0] += seconds
    runTimers()
  }
  holdVehicleSounds(root, store)
  const words = new Uint32Array(wheels.length * WHEEL_TYRE_WORDS),
    floats = new Float32Array(words.buffer)
  /** A tick of the state `state` holds (`tickWords`), allocating nothing of its own. */
  const tickBy = (state: Float64Array, dt = 1 / 60) => {
    wait(dt)
    const throttle = state[TICK.throttle]
    car._state(
      state[TICK.speed],
      state[TICK.rpm],
      1,
      state[TICK.applied],
      state[TICK.mass],
      state[TICK.limiting],
    )
    if (car.input.throttle !== throttle)
      car.drive({ throttle, brake: 0, steer: 0, handbrake: false })
    for (let w = 0; w < wheels.length; w++) {
      const t = w * WHEEL_TYRE_WORDS
      floats[t + WHEEL_TYRE_AT.onGround] = 1
      floats[t + WHEEL_TYRE_AT.normalY] = 1
      floats[t + WHEEL_TYRE_AT.load] = state[TICK.load]
      floats[t + WHEEL_TYRE_AT.slideAlong] = state[TICK.along]
      floats[t + WHEEL_TYRE_AT.slideAcross] = state[TICK.across]
      floats[t + WHEEL_TYRE_AT.groundMaterial] = -1
      words[t + WHEEL_TYRE_AT.contactBody] = state[TICK.ground]
    }
    voiceVehicle(car, words, floats, 0)
  }
  const tick = (given: TickState, dt = 1 / 60) => tickBy(tickWords(given), dt)
  /** `n` ticks of `given`. */
  const ticks = (given: TickState, n = 60) => {
    for (let k = 0; k < n; k++) tick(given)
  }
  const sound = (name: string) =>
    body.children.find((node) => node.name === `vehicle-${name}`) as Sound | undefined
  /** The body struck: a contact of `impulse` N·s handed to its listeners at `step`, by default a
   *  step of its own. */
  let steps = 0
  const strike = (impulse: number, step = ++steps) =>
    bodyOfNode(body)!._emit(
      'contact',
      { other: null, impulse, point: { x: 0, y: 0, z: 0 }, step },
      (error) => {
        throw error
      },
    )
  return { store, car, body, tick, tickBy, ticks, wait, sound, strike, words, floats }
}
