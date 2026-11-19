import { clamp, smoothstep } from '../../../../../math/src/scalar/reals.ts'
import { bodyOfNode } from '../../../physics/body/engine.ts'
import {
  VEHICLE_MASSES,
  WHEEL_TYRE_AT,
  WHEEL_TYRE_WORDS,
  type Vehicle,
} from '../../../physics/vehicle/engine.ts'
import { Sound, type SoundBuffer } from '../../audio/engine.ts'
import {
  readGround,
  readGroundShares,
  resolveVehicleMarks,
  TRACK,
  TRACK_WORDS,
} from '../../marks/laying/engine.ts'
import type { HeldVoices, VehicleSoundsStore } from '../store/soundStore.ts'
import { resolveVehicleSound, type VehicleSound } from '../options/vehicleSoundOptions.ts'
import { engineBuffers, sharedBuffers, type EngineBuffers } from './buffers.ts'

/** The class every vehicle sound is mixed in (`world.listener.mixClass('vehicle', …)`): a game's
 *  menu quiets its vehicles by it. */
const VEHICLE_CLASS = 'vehicle'

/** The pitch a sound is heard at, at most and at least (`Sound.pitch`, heard clamped there). */
const PITCH = { least: 0.125, most: 4 } as const

/** Seconds the engine's load follows the accelerator over: a throttle opened fills the intake
 *  manifold in about a tenth of a second, and its sound swells with it. */
const LOAD_TIME = 0.1

/** The longest tick read, seconds: a world clock that jumped (a page hidden) eases nothing past
 *  it. */
const LONGEST_TICK = 0.25

/** An engine's level off load, a share of its level on load at the same speed: some 12 dB under
 *  it, the exhaust of a closed throttle. */
const OFF_LOAD = 0.25

/** How an engine's level grows with its speed: its noise rises some 30 dB a decade of revolutions
 *  (combustion noise measured on engines, 30 to 50 dB a decade; the lower end taken), so its
 *  pressure as the speed to the power 1.5, full at the redline. */
const ENGINE_EXPONENT = 1.5

/** The limiter heard: within this share of the redline, the accelerator pressed past half, the
 *  fuel is cut and restored `LIMITER_HZ` times a second — the physics holds the engine at its
 *  redline (REDLINE, `vehicleSpec.ts`), the limiter's bounce is the sound's. */
const LIMITER_AT = 0.98
/** The bounce of a fuel-cut limiter, cuts a second: the 10 to 20 Hz stutter heard from a
 *  production engine held on its limiter; the middle taken. */
const LIMITER_HZ = 15

/** A full squeal's level, against an engine's at its redline on load: declared as a game's choice,
 *  a slide heard over the engine of a car driven hard. */
const SQUEAL_LEVEL = 0.6
/** The squeal's pitch as its tyre starts sliding and as it slides fully: its note rises with the
 *  speed of the slide, declared as a game's choice. */
const SQUEAL_PITCH = { start: 0.9, full: 1.15 } as const

/** A tyre's roll: its level at `ROLL_SPEED` against an engine's at its redline on load, so it
 *  covers an engine cruising from some 50 km/h, as a car's tyre/road noise does. */
const ROLL_LEVEL = 0.25
/** Metres a second the roll's level and pitch are read from: 100 km/h. */
const ROLL_SPEED = 27.8
/** How the roll's level grows with the speed: tyre/road noise rises 30 to 40 dB a decade of speed
 *  (close-proximity measurements); 35 taken, the pressure as the speed to the power 1.75. */
const ROLL_EXPONENT = 1.75
/** How the roll's pitch follows the speed: its band rises about a third of an octave each time
 *  the speed doubles, the pitch as the speed to the power 1/3. */
const ROLL_PITCH = 1 / 3
/** Loose ground's crunch against a road's roll: a gravel road is heard louder than asphalt, some
 *  3.5 dB declared as a game's choice. */
const LOOSE_LEVEL = 1.5
/** The print share past which a ground is heard wholly loose: sand's (`PHYSICS_MATERIALS`, 0.5). */
const LOOSE_PRINT = 0.5

/** A knock's pitch at the least speed change heard and at the full one: a harder blow rings lower,
 *  declared as a game's choice. */
const KNOCK_PITCH = { soft: 1.15, hard: 0.85 } as const

/** Each sound's priority when the world's voices run short (`Sound.priority`): the knock first,
 *  then the engine, the squeal, the roll. */
const PRIORITY = { knock: 4, engine: 3, squeal: 2, roll: 1 } as const

/** A written level moved by less than this, plus this share of it, is not written again: a level
 *  changed by 2 % is under the 1 dB the ear tells apart. */
const LEVEL_STEP = { least: 0.002, share: 0.02 } as const
/** A written pitch moved by less than this share is not written again: 0.2 %, some 3.5 cents, under
 *  the 5 cents the ear tells apart. */
const PITCH_STEP = 0.002

/** The loops a vehicle plays, each its slot in `aim` and `said` (a level, then a pitch). */
const LOOP = { engineOn: 0, engineOff: 1, squeal: 2, hard: 3, loose: 4 } as const
const LOOPS = 5

/** What a vehicle's voices keep from one tick to the next, by word (`VehicleVoices.state`): the
 *  engine's load as it follows the accelerator, the world's time last read, and the squeal's and
 *  the roll's figures as the tyres' read writes them. */
const STATE = { load: 0, time: 1, squeal: 2, slide: 3, onGround: 4, print: 5 } as const
const STATE_WORDS = 6

/** A body that touches no ground and no body: what a wheel's ground holds before its first read. */
const UNREAD = -1

/**
 * ONE VEHICLE'S SOUNDS in its world (`VehicleSoundsStore`): its engine's two loops, on load and
 * off it, crossed by its load; its tyres' squeal and roll on hard and loose ground; its body's
 * knock — each a `Sound` hung under its body, made once their loops are drawn
 * (`./buffers.ts`, in the task the store schedules), so the audio module places it, fades it with
 * the distance and shifts it by the Doppler effect. Each tick (`tick`) writes the levels and pitches
 * its state asks — only those moved past what the ear tells apart —, allocating nothing.
 */
export class VehicleVoices implements HeldVoices {
  readonly store: VehicleSoundsStore
  readonly vehicle: Vehicle
  /** The spec its sound and marks were last read from. */
  private spec: Vehicle['spec'] | undefined
  private sound!: VehicleSound
  private slideStart = 0
  private slideFull = 1
  /** The store's revision its settings were last read at. */
  private revision = -1
  /** The engine's loops it plays, and the drawing they were drawn for. */
  private engine: EngineBuffers | null = null
  private drawn = ''
  /** Its loops (`LOOP`) and its knock, once drawn. */
  private loops: Sound[] | null = null
  private knock: Sound | null = null
  /** What each loop is asked (`aim`) and was last written (`said`): a level, then a pitch. */
  private readonly aim = new Float64Array(LOOPS * 2)
  private readonly said = new Float64Array(LOOPS * 2)
  private readonly state = new Float64Array(STATE_WORDS)
  /** Each wheel's ground, in a marks' track's words (`TRACK`): its body, rank and shares. */
  private readonly ground: Float64Array
  private unhear: (() => void) | undefined
  private released = false
  /** Told when the vehicle is let go, once. */
  private readonly gone: (voices: VehicleVoices) => void

  constructor(store: VehicleSoundsStore, vehicle: Vehicle, gone: (voices: VehicleVoices) => void) {
    this.store = store
    this.vehicle = vehicle
    this.gone = gone
    this.ground = new Float64Array(vehicle.wheels.length * TRACK_WORDS)
    for (let at = 0; at < this.ground.length; at += TRACK_WORDS)
      this.ground[at + TRACK.body] = this.ground[at + TRACK.rank] = UNREAD
    this.state[STATE.time] = store.clock ? store.clock[0] : 0
    store.held.push(this)
    store.byOwner.set(vehicle, this)
    this.readSpec()
  }

  /** The vehicle's sound and marks read again from its spec: its engine's loops drawn again where
   *  their drawing changed. */
  private readSpec() {
    const { spec, kind } = this.vehicle
    this.spec = spec
    this.sound = resolveVehicleSound(spec.sound, kind)
    const marks = resolveVehicleMarks(spec.marks, kind === 'tracked')
    this.slideStart = marks.slideStart
    this.slideFull = marks.slideFull
    if (this.wanted() !== this.drawn) this.store.schedule(this.draw)
  }
  /** The drawing its engine's loops are asked for: its cylinders, strokes and timbre, at the
   *  geometric mean of its idle and its redline, so the pitch stays within a factor of four of 1
   *  from one to the other for any engine whose redline is under sixteen times its idle. */
  private wanted() {
    const { cylinders, strokes, timbre } = this.sound
    return `${cylinders} ${strokes} ${timbre} ${Math.round(this.loopRpm())}`
  }
  private loopRpm() {
    const { idleRPM, maxRPM } = this.vehicle.spec
    return Math.sqrt(Math.max(idleRPM, 1) * Math.max(maxRPM, idleRPM, 1))
  }

  /** Draws the loops it lacks (`./buffers.ts`), off the tick: its sounds made and hung under its
   *  body the first time, its engine's loops swapped in after. Nothing once it was let go, nor
   *  where the page makes no buffer. */
  private readonly draw = () => {
    const make = this.store.makeBuffer
    if (this.released || !make) return
    const { cylinders, strokes, timbre } = this.sound
    const shared = sharedBuffers(make),
      engine = engineBuffers(make, cylinders, strokes, timbre, this.loopRpm())
    if (!shared || !engine) return
    this.engine = engine
    this.drawn = this.wanted()
    if (this.loops) {
      this.loops[LOOP.engineOn].buffer = engine.on
      this.loops[LOOP.engineOff].buffer = engine.off
      return
    }
    const loops = [
      this.made('engine', engine.on, PRIORITY.engine),
      this.made('engine-off-load', engine.off, PRIORITY.engine),
      this.made('tyre-squeal', shared.squeal, PRIORITY.squeal),
      this.made('tyre-roll', shared.hard, PRIORITY.roll),
      this.made('tyre-roll-loose', shared.loose, PRIORITY.roll),
    ]
    this.loops = loops
    this.knock = this.made('knock', shared.knock, PRIORITY.knock, false)
    for (let k = 0; k < LOOPS; k++) {
      this.said[k * 2] = 0
      this.said[k * 2 + 1] = 1
    }
    this.vehicle.body.add(...loops, this.knock)
    this.unhear = bodyOfNode(this.vehicle.body)?.on('contact', this.knocked)
  }
  /** A sound of the vehicle named `vehicle-<name>` playing `buffer`: a loop that starts silent at
   *  once, or the knock, played at each blow; heard through the store's attenuation and Doppler. */
  private made(name: string, buffer: SoundBuffer, priority: number, loop = true) {
    const sound = new Sound(buffer, {
      loop,
      autoplay: loop,
      volume: 0,
      priority,
      doppler: this.store.doppler,
      soundClass: VEHICLE_CLASS,
      attenuation: this.store.attenuation,
    })
    sound.name = `vehicle-${name}`
    return sound
  }

  /** A contact of the vehicle's body: its knock played as loud as the blow changed the body's
   *  speed (its impulse over its mass), none under `vehicleSoundsImpactMinSpeed`, full at
   *  `vehicleSoundsImpactFullSpeed` — a knock's pressure grows with the speed of the blow. */
  private readonly knocked = (event: { readonly impulse: number }) => {
    const knock = this.knock,
      store = this.store
    if (!knock || !store.on || this.released) return
    const given = bodyOfNode(this.vehicle.body)?.mass
    const mass = given !== undefined && given > 0 ? given : VEHICLE_MASSES[this.vehicle.kind]
    const speed = event.impulse / mass,
      least = store.impactMinSpeed
    if (!(speed >= least)) return
    const share = Math.min(1, speed / Math.max(store.impactFullSpeed, least))
    knock.volume = share * store.impactVolume * store.volume * this.sound.volume
    knock.pitch = KNOCK_PITCH.soft + (KNOCK_PITCH.hard - KNOCK_PITCH.soft) * share
    knock.play()
  }

  /**
   * The tick after a physics step: the vehicle's state read — its revolutions, its accelerator,
   * its speed, and its wheels' words from word `first` of `words` (`floats` the same words,
   * `WHEEL_TYRE_AT`) — into each loop's level and pitch, written where they moved past what the ear
   * tells apart. Nothing allocated: each figure is carried in the voices' own words.
   */
  tick(words: Uint32Array, floats: Float32Array, first: number) {
    if (this.vehicle.spec !== this.spec) this.readSpec()
    const loops = this.loops
    if (!loops) return
    if (this.revision !== this.store.revision) this.reread(loops)
    const state = this.state,
      now = this.store.clock ? this.store.clock[0] : 0
    const dt = clamp(now - state[STATE.time], 0, LONGEST_TICK)
    state[STATE.time] = now
    state[STATE.load] +=
      (this.vehicle.input.throttle - state[STATE.load]) * (1 - Math.exp(-dt / LOAD_TIME))
    this.engineAims()
    this.readTyres(words, floats, first)
    this.tyreAims()
    this.write(loops)
  }

  /** The store's settings read again: each sound's Doppler and attenuation. */
  private reread(loops: Sound[]) {
    this.revision = this.store.revision
    for (const sound of [...loops, this.knock!]) {
      sound.doppler = this.store.doppler
      sound.attenuation = this.store.attenuation
    }
  }

  /** The engine's two loops' aims: their pitch the revolutions over those the loops hold; their
   *  level the engine's speed's (`ENGINE_EXPONENT`), crossed by the load at equal power from off
   *  load (`OFF_LOAD`) to on; the load cut while the limiter bounces (`LIMITER_HZ`); silent while
   *  the engine stands. Read at the world's time the tick wrote. */
  private engineAims() {
    const { vehicle, store, aim, state } = this
    const now = state[STATE.time]
    const rpm = vehicle.rpm,
      { maxRPM } = vehicle.spec,
      throttle = vehicle.input.throttle
    const level =
      rpm > 0 && this.engine
        ? store.volume *
          this.sound.volume *
          store.engineVolume *
          Math.pow(Math.min(rpm / maxRPM, 1.2), ENGINE_EXPONENT)
        : 0
    const limited = throttle > 0.5 && rpm >= LIMITER_AT * maxRPM
    const cut = limited && Math.floor(now * LIMITER_HZ * 2) % 2 === 1
    const load = cut ? 0 : clamp(state[STATE.load], 0, 1)
    const pitch = this.engine ? clamp(rpm / this.engine.rpm, PITCH.least, PITCH.most) : 1
    aim[LOOP.engineOn * 2] = level * Math.sqrt(load)
    aim[LOOP.engineOff * 2] = level * OFF_LOAD * Math.sqrt(1 - load)
    aim[LOOP.engineOn * 2 + 1] = aim[LOOP.engineOff * 2 + 1] = pitch
  }

  /**
   * The tyres read from their words: each wheel on the ground its ground read as the tyre marks
   * read it (`readGround` where its body or rank changed, `readGroundShares` each tick); its squeal
   * the smooth step of its slide — the hypotenuse of `slideAlong` and `slideAcross` — from the
   * vehicle's marks' `slideStart` to their `slideFull`, as a mark's rubber, times the share its load
   * gives (`2k / (1 + k)` of `k` its load over the mean of its wheels on the ground) and the share
   * of rubber its ground keeps — a road squeals, sand and mud hardly —; their energy's mean over
   * the wheels written into the state, every tyre sliding fully at full level, with the slide of
   * the loudest, the wheels on the ground and the mean print of their grounds.
   */
  private readTyres(words: Uint32Array, floats: Float32Array, first: number) {
    const { state, ground, slideStart, slideFull } = this,
      host = this.vehicle._host,
      count = this.vehicle.wheels.length
    let rest = 0,
      on = 0
    for (let w = 0; w < count; w++) {
      const t = first + w * WHEEL_TYRE_WORDS
      if (floats[t + WHEEL_TYRE_AT.onGround] !== 1) continue
      rest += floats[t + WHEEL_TYRE_AT.load]
      on++
    }
    rest = on ? rest / on : 0
    let energy = 0,
      loudest = 0,
      slide = 0,
      print = 0
    for (let w = 0; w < count; w++) {
      const t = first + w * WHEEL_TYRE_WORDS,
        at = w * TRACK_WORDS
      if (floats[t + WHEEL_TYRE_AT.onGround] !== 1) continue
      const body = words[t + WHEEL_TYRE_AT.contactBody],
        word = floats[t + WHEEL_TYRE_AT.groundMaterial],
        rank = word >= 0 ? Math.round(word) : -1
      if (body !== ground[at + TRACK.body] || rank !== ground[at + TRACK.rank])
        readGround(host, body, rank, ground, at)
      readGroundShares(host, ground, at)
      print += ground[at + TRACK.groundPrint]
      const along = floats[t + WHEEL_TYRE_AT.slideAlong],
        across = floats[t + WHEEL_TYRE_AT.slideAcross],
        sliding = Math.sqrt(along * along + across * across)
      const load = floats[t + WHEEL_TYRE_AT.load],
        k = load > 0 && rest > 0 ? load / rest : 0
      const u = smoothstep(clamp((sliding - slideStart) / (slideFull - slideStart), 0, 1))
      const amp = u * ((2 * k) / (1 + k)) * ground[at + TRACK.groundRubber]
      energy += amp * amp
      if (amp > loudest) {
        loudest = amp
        slide = u
      }
    }
    state[STATE.squeal] = count ? Math.sqrt(energy / count) : 0
    state[STATE.slide] = slide
    state[STATE.onGround] = on
    state[STATE.print] = on ? print / on : 0
  }

  /** The tyres' loops' aims from the state `readTyres` wrote: the squeal's level and its pitch,
   *  rising with the loudest tyre's slide; the roll's level by the vehicle's speed
   *  (`ROLL_EXPONENT`), none in the air, split between hard and loose ground by the grounds' print,
   *  its pitch rising with the speed (`ROLL_PITCH`). */
  private tyreAims() {
    const { store, aim, state } = this
    const level = store.volume * this.sound.volume * store.tyreVolume
    aim[LOOP.squeal * 2] = level * SQUEAL_LEVEL * state[STATE.squeal]
    aim[LOOP.squeal * 2 + 1] =
      SQUEAL_PITCH.start + (SQUEAL_PITCH.full - SQUEAL_PITCH.start) * state[STATE.slide]
    const speed = Math.abs(this.vehicle.speed) / ROLL_SPEED
    const roll = state[STATE.onGround] > 0 ? level * ROLL_LEVEL * Math.pow(speed, ROLL_EXPONENT) : 0
    const loose = clamp(state[STATE.print] / LOOSE_PRINT, 0, 1)
    aim[LOOP.hard * 2] = roll * (1 - loose)
    aim[LOOP.loose * 2] = roll * LOOSE_LEVEL * loose
    aim[LOOP.hard * 2 + 1] = aim[LOOP.loose * 2 + 1] = clamp(Math.pow(speed, ROLL_PITCH), 0.5, 2)
  }

  /** Each loop's level and pitch written where it moved past what the ear tells apart
   *  (`LEVEL_STEP`, `PITCH_STEP`). */
  private write(loops: Sound[]) {
    const { aim, said } = this
    for (let k = 0; k < LOOPS; k++) {
      const level = aim[k * 2],
        was = said[k * 2]
      const step = LEVEL_STEP.least + LEVEL_STEP.share * was
      if (Math.abs(level - was) > step || (level === 0 && was > 0))
        loops[k].volume = said[k * 2] = level
      const pitch = aim[k * 2 + 1]
      if (Math.abs(pitch - said[k * 2 + 1]) > PITCH_STEP * said[k * 2 + 1])
        loops[k].pitch = said[k * 2 + 1] = pitch
    }
  }

  /** Lets go at once: its sounds taken off the vehicle — their voices stopped —, its knocks no
   *  longer listened for, the store holding it no more. Once. */
  release() {
    if (this.released) return
    this.released = true
    this.unhear?.()
    this.unhear = undefined
    for (const sound of this.loops ?? []) sound.removeFromParent()
    this.knock?.removeFromParent()
    this.loops = this.knock = null
    const held = this.store.held,
      at = held.indexOf(this)
    if (at >= 0) {
      const last = held.pop()!
      if (last !== this) held[at] = last
    }
    this.store.byOwner.delete(this.vehicle)
    this.gone(this)
  }
}
