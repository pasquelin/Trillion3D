import { lerp } from '../../../../../math/src/scalar/reals.ts'
import { bodyOfNode, type ObjectPhysics } from '../../../physics/body/engine.ts'
import { markInternal } from '../../../world/object/internalNode.ts'
import type { Vehicle } from '../../../physics/vehicle/engine.ts'
import { Sound, type SoundBuffer } from '../../audio/engine.ts'
import {
  heardWheelGrounds,
  resolveVehicleMarks,
  WHEEL_GROUND,
  WHEEL_GROUND_WORDS,
  type VehicleMarks,
} from '../../marks/laying/engine.ts'
import type { HeldVoices, VehicleSoundsStore } from '../store/soundStore.ts'
import { resolveVehicleSound, type VehicleSound } from './vehicleSound.ts'
import {
  engineBuffers,
  engineKey,
  sharedBuffers,
  type EngineBuffers,
  type SharedBuffers,
} from './buffers.ts'
import type { Drawing } from './synth.ts'

/** The class every vehicle sound is mixed in (`world.listener.mixClass('vehicle', …)`): the overall
 *  level of the world's vehicles, which a game's menu quiets them by; the settings hold their
 *  engines', tyres' and knocks' apart. */
const VEHICLE_CLASS = 'vehicle'

/** The most an engine's redline is read over its idle (`idleRPM`, 0 accepted): sixteen, the square
 *  of the factor of four the audio's pitch spans either side of 1 (0.125 to 4) — its loops drawn at
 *  the geometric mean, a quarter of its redline at the least. */
const IDLE_SPAN = 16

/** The longest tick read, seconds: a world clock that jumped (a page hidden) eases nothing past
 *  it. */
const LONGEST_TICK = 0.25

/** Seconds an engine's loops cross-fade over where its drawing changed (its cylinders, strokes or
 *  timbre set): a loop swapped in place would start again at its first sample, a click. A tenth of
 *  a second, a few of its cycles at idle; the old loops taken off the vehicle once their fade ended
 *  on the audio's clock. */
const SWAP_FADE = 0.1
/** The most drawings whose old loops fade at once: past it, the oldest pair is cut short — a burst
 *  of drawings within a fade, each drawn over several slices of a task, comes at most from a slider
 *  dragged. */
const MOST_FADING = 4
/** Seconds a pair of old loops cut short fades out over (`MOST_FADING`): 5 ms, a ramp no ear hears
 *  click, taken off at the timer's next pass (`faded`). */
const CUT_FADE = 0.005

/** Seconds after a drawing that threw its loops are drawn once again: a buffer the page could not
 *  make for a moment is heard a second later, never asked in a loop. */
const RETRY_AFTER = 1

/** An engine's level off load, a share of its level on load at the same speed: some 12 dB under
 *  it, the exhaust of a closed throttle. */
const OFF_LOAD = 0.25

/** How an engine's level grows with its speed: its noise rises some 30 dB a decade of revolutions
 *  (combustion noise measured on engines, 30 to 50 dB a decade; the lower end taken), so its
 *  pressure as the speed to the power 1.5, full at the redline. */
const ENGINE_EXPONENT = 1.5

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

/** The loops a vehicle plays, each its slot in the levels and pitches asked and written. */
const LOOP = { engineOn: 0, engineOff: 1, squeal: 2, hard: 3, loose: 4 } as const
const LOOPS = Object.keys(LOOP).length

/** A pair of an engine's old loops fading out (`VehicleVoices.fading`): its sounds, the audio
 *  clock's time its fade ends (`Sound.clock`), and whether it was cut short (`CUT_FADE`). */
type FadingPair = { readonly sounds: readonly Sound[]; endsAt: number; cut: boolean }

/** Each vehicle's voices, whatever world they stand in: what finds them once its body left its
 *  world, which the physics' removal of it names none of (`dropVehicleVoices`). */
const voicing = new WeakMap<Vehicle, VehicleVoices>()

/** The voices `vehicle` has now, in whatever world: none before its first tick and once let go. */
export const voicesOf = (vehicle: Vehicle) => voicing.get(vehicle)

/**
 * ONE VEHICLE'S SOUNDS in its world (`VehicleSoundsStore`): its engine's two loops, on load and
 * off it, crossed by its load; its tyres' squeal and roll on hard and loose ground; its body's
 * knock — each a `Sound` hung under its body, made once their loops are drawn
 * (`./buffers.ts`, in the slices the store schedules), so the audio module places it, fades it with
 * the distance and shifts it by the Doppler effect. Each tick (`tick`) writes the levels and pitches
 * its state asks — only those moved past what the ear tells apart —, allocating nothing: as a
 * mixer's update (`world/animation/handOver.ts`), no fractional number goes into a call or out of
 * one — each carried in the voices' own words, a sound's level and pitch written into its number
 * fields (`Sound._volume`, `_pitch`) —, and the scalar helpers are written as their expressions.
 */
export class VehicleVoices implements HeldVoices {
  readonly store: VehicleSoundsStore
  readonly vehicle: Vehicle
  /** The spec its sound and marks were last read from. */
  private spec: Vehicle['spec'] | undefined
  private sound!: VehicleSound
  /** Its marks, the slide and load its tyres squeal by, as they mark (`heardWheelGrounds`). */
  private marks!: VehicleMarks
  /** The store's revision its Doppler and attenuation were last read at. */
  private revision = -1
  /** The engine's loops it plays, the drawing they were drawn for, whether a drawing waits, and
   *  whether one that threw was asked again since the last spec read or drawing done (`retry`). */
  private engine: EngineBuffers | null = null
  private drawn = ''
  private pending = false
  private retried = false
  /** Its loops (`LOOP`) and its knock, once drawn. */
  private loops: Sound[] | null = null
  private knock: Sound | null = null
  /** What each loop is asked (`aimLevel`, `aimPitch`) and was last written (`saidLevel`,
   *  `saidPitch`). */
  private readonly aimLevel = new Float64Array(LOOPS)
  private readonly aimPitch = new Float64Array(LOOPS)
  private readonly saidLevel = new Float64Array(LOOPS)
  private readonly saidPitch = new Float64Array(LOOPS)
  /** The world's time last read. Made a number where it is declared: a field declared bare is made
   *  `undefined` first (a class field), and one that held another kind than a number keeps every
   *  number written to it boxed, a new number object at each tick. */
  private time = 0
  /** The limiter's bounce: half periods (`LIMITER_HZ`) gone by since its last turn, and whether it
   *  cuts now — turned at most once a tick, so heard at any tick rate. */
  private limiter = 0
  private cut = false
  /** The physics its body's contacts are listened for on, its mass as a knock weighs it — the
   *  physics' (`Vehicle.mass`) —, the least impulse a knock is heard at (`leastImpulse`), and what
   *  stops listening. */
  private heard: ObjectPhysics | null = null
  private heardMass = 1
  private heardLeast = 0
  /** The step of the last knock played and the impulse it was played for: a step's contacts play
   *  one knock, the hardest's. */
  private knockStep = -1
  private knockImpulse = 0
  private unhear: (() => void) | undefined
  private released = false
  /** The engine's loops new drawings replaced, fading out: a pair a drawing (`FadingPair`), oldest
   *  first, `MOST_FADING` at most but those cut short; a timer is set to take them off (`faded`)
   *  while any is left. */
  private readonly fading: FadingPair[] = []
  /** The audio clock's time the timer last read (`faded`), or the first pair's fade began at. */
  private fadedClock = 0
  /** Its vehicle's voices from now, in `store`'s world: held by it (`VehicleSoundsStore.held`) and
   *  found by its vehicle (`voicesOf`) until let go (`release`). */
  constructor(store: VehicleSoundsStore, vehicle: Vehicle) {
    this.store = store
    this.vehicle = vehicle
    this.time = store.clock ? store.clock[0] : 0
    store.held.add(this)
    voicing.set(vehicle, this)
    this.readSpec()
  }

  /** The vehicle's sound and marks read again from its spec: its engine's loops drawn again where
   *  their drawing changed. */
  private readSpec() {
    const { spec, kind } = this.vehicle
    this.spec = spec
    this.sound = resolveVehicleSound(spec.sound, kind)
    this.marks = resolveVehicleMarks(spec.marks, kind === 'tracked')
    this.retried = false
    if (!this.pending && this.wanted() !== this.drawn) this.redraw()
  }
  /** Its loops drawn again, off the tick (`drawing`). */
  private redraw() {
    this.pending = true
    this.store.schedule(this.drawing())
  }
  /** The drawing its engine's loops are asked for (`engineKey`): its cylinders, strokes and
   *  timbre, at the geometric mean of its idle and its redline, its idle read at a sixteenth of its
   *  redline at least (`IDLE_SPAN`), so the pitch stays within a factor of four of 1 from one to
   *  the other — the audio's range, 0.125 to 4 —, an engine idling at 0 too; in whole revolutions a
   *  minute (`loopRpm`), the key's and the drawing's. */
  private wanted() {
    const { cylinders, strokes, timbre } = this.sound
    return engineKey(cylinders, strokes, timbre, this.loopRpm())
  }
  private loopRpm() {
    const { idleRPM, maxRPM } = this.vehicle.spec
    return Math.round(Math.sqrt(Math.max(idleRPM, maxRPM / IDLE_SPAN) * maxRPM))
  }

  /** Draws the loops it lacks (`./buffers.ts`), step by step off the tick (`SampleScheduler`): its
   *  sounds made and hung under its body the first time (`hang`), its engine's loops cross-faded
   *  in after (`swapEngine`); drawn again at its end where its spec asked another drawing
   *  meanwhile. Stopped at its first step after it was let go (`whileHeld`) — its vehicle taken
   *  out, its world's module stopped —, nothing drawn past it; nothing either where the page makes
   *  no buffer. One that throws waits no more: drawn once again `RETRY_AFTER` on (`retry`), then
   *  at the next spec read. */
  private *drawing(): Generator<void, void, void> {
    const make = this.store.makeBuffer,
      key = this.wanted(),
      { cylinders, strokes, timbre } = this.sound,
      rpm = this.loopRpm()
    let shared: SharedBuffers | null = null,
      engine: EngineBuffers | null = null
    try {
      shared = yield* this.whileHeld(sharedBuffers(make))
      engine = shared
        ? yield* this.whileHeld(engineBuffers(make, cylinders, strokes, timbre, rpm))
        : null
    } catch (error) {
      this.retry()
      throw error
    } finally {
      this.pending = false
    }
    if (this.released || !shared || !engine) return
    this.retried = false
    if (this.loops) this.swapEngine(this.loops, engine)
    else this.hang(engine, shared)
    this.engine = engine
    this.drawn = key
    if (this.wanted() !== key) this.redraw()
  }
  /** A drawing that threw asked once again `RETRY_AFTER` on, where none was since the last spec
   *  read or drawing done: drawn then if still wanted, held and not drawn meanwhile. */
  private retry() {
    if (this.retried) return
    this.retried = true
    this.store.after(RETRY_AFTER, () => {
      if (!this.released && !this.pending && this.wanted() !== this.drawn) this.redraw()
    })
  }
  /** The steps of `steps` while the voices are held, its end what they end with; `null` at the
   *  first step after they were let go, the rest left undrawn — a shared loop left so is drawn
   *  whole by the next vehicle that asks it (`sharedBuffers`). */
  private *whileHeld<T>(steps: Drawing<T>): Generator<void, T | null, void> {
    for (;;) {
      if (this.released) return null
      const step = steps.next()
      if (step.done) return step.value
      yield
    }
  }
  /** Its sounds made, hung under its body and its contacts listened for: its loops starting
   *  silent, its knock. */
  private hang(engine: EngineBuffers, shared: SharedBuffers) {
    const loops = [
      this.made('engine', engine.on, PRIORITY.engine),
      this.made('engine-off-load', engine.off, PRIORITY.engine),
      this.made('tyre-squeal', shared.squeal, PRIORITY.squeal),
      this.made('tyre-roll', shared.hard, PRIORITY.roll),
      this.made('tyre-roll-loose', shared.loose, PRIORITY.roll),
    ]
    this.loops = loops
    this.knock = this.made('knock', shared.knock, PRIORITY.knock, false)
    this.saidLevel.fill(0)
    this.saidPitch.fill(1)
    this.revision = this.store.revision
    this.vehicle.body.add(...loops, this.knock)
    this.listen()
  }
  /** Its body's contacts listened for on the physics the body holds now — a page's write of
   *  `body.physics` makes another (a kit's park) —, from the least impulse a knock is heard at, its
   *  mass as the physics weighs it after the last step (`Vehicle.mass`: the page's, or its shape's
   *  by its density) times `vehicleSoundsImpactMinSpeed`: a lighter contact is made into no event
   *  (`ObjectPhysics.on`'s `leastImpulse`); none listened for while the physics has weighed none.
   *  Listened to again from the next tick where the physics, its mass or that speed changed. */
  private listen() {
    const mass = this.vehicle._mass,
      physics = mass > 0 ? bodyOfNode(this.vehicle.body) : null
    const least = mass * this.store.settings.vehicleSoundsImpactMinSpeed
    if (physics === this.heard && least === this.heardLeast) return
    this.unhear?.()
    this.heard = physics
    this.heardMass = mass
    this.heardLeast = least
    this.unhear = physics?.on('contact', this.knocked, { leastImpulse: least })
  }
  /** The engine's loops of a new drawing cross-faded in over `SWAP_FADE`: the playing ones faded
   *  out — named `-fading`, taken off the vehicle once their fade ended on the audio's clock
   *  (`faded`), whether the vehicle ticks or not —, new ones made in their slots at the level the
   *  old ones were written and their pitch, the revolutions over those the old loops held (the
   *  drawing still held, `engine`) as over those the new ones hold, fading in from silence: a parked
   *  car whose sound is set is heard on as it was, its next tick none needed. A timer is set where
   *  none fades yet (`faded`), which sets itself again while any does. */
  private swapEngine(loops: Sound[], engine: EngineBuffers) {
    // The oldest pairs past the most that fade at once cut short, the pairs before them so already.
    for (let k = 0; this.fading.length - k >= MOST_FADING; k++) this.cutShort(this.fading[k])
    const fading = [loops[LOOP.engineOn], loops[LOOP.engineOff]]
    for (const sound of fading) {
      sound.name += '-fading'
      sound.fadeOut(SWAP_FADE)
    }
    if (!this.fading.length) {
      this.fadedClock = fading[0].clock
      this.store.after(SWAP_FADE, this.faded)
    }
    this.fading.push({ sounds: fading, endsAt: fading[0].clock + SWAP_FADE, cut: false })
    const wasRpm = this.engine!.rpm
    const on = this.made('engine', engine.on, PRIORITY.engine, true, false),
      off = this.made('engine-off-load', engine.off, PRIORITY.engine, true, false)
    loops[LOOP.engineOn] = on
    loops[LOOP.engineOff] = off
    on._volume = fading[0]._volume
    off._volume = fading[1]._volume
    const pitch = engine.rpm > 0 ? (fading[0]._pitch * wasRpm) / engine.rpm : 1
    on._pitch = off._pitch = pitch
    this.saidPitch[LOOP.engineOn] = this.saidPitch[LOOP.engineOff] = pitch
    this.vehicle.body.add(on, off)
    on.fadeIn(SWAP_FADE)
    off.fadeIn(SWAP_FADE)
  }
  /** Each pair of fading loops taken off the vehicle once the audio's clock passed its fade's end,
   *  oldest first — every pair where that clock stood still since the timer's last pass: a page
   *  whose audio is suspended (no gesture yet) renders nothing, so a pair taken off then clicks
   *  nothing, where waiting on its fade would wait for ever —; the timer set again while any is
   *  left, a later drawing's. */
  private readonly faded = () => {
    const { fading } = this
    const clock = fading.length ? fading[0].sounds[0].clock : 0,
      still = clock === this.fadedClock
    this.fadedClock = clock
    let ended = 0
    while (ended < fading.length) {
      const { sounds, endsAt } = fading[ended]
      if (!still && sounds[0]._player && sounds[0].clock < endsAt) break
      ended++
    }
    this.dropFading(ended)
    if (fading.length) this.store.after(SWAP_FADE, this.faded)
  }
  /** `pair` of fading loops cut short, once: faded out over `CUT_FADE` from where its fade stands,
   *  its fade's end brought to then. */
  private cutShort(pair: FadingPair) {
    if (pair.cut) return
    pair.cut = true
    for (const sound of pair.sounds) if (sound._alive) sound.fadeOut(CUT_FADE)
    pair.endsAt = Math.min(pair.endsAt, pair.sounds[0].clock + CUT_FADE)
  }
  /** The `count` oldest pairs of fading loops taken off the vehicle, but those its body's destroy
   *  took. */
  private dropFading(count: number) {
    const { fading } = this
    for (let k = 0; k < count; k++)
      for (const sound of fading[k].sounds) if (sound._alive) sound.removeFromParent()
    fading.splice(0, count)
  }
  /** A sound of the vehicle named `vehicle-<name>` playing `buffer`: a loop that starts silent at
   *  once (or, `autoplay` false, once told), or the knock, played at each blow; heard through the
   *  store's attenuation and Doppler.
   *  Made by the vehicle for itself (`markInternal`): no save nor export writes it, no clone of its
   *  body carries it — the vehicle voiced makes its own. */
  private made(name: string, buffer: SoundBuffer, priority: number, loop = true, autoplay = loop) {
    const sound = new Sound(buffer, {
      loop,
      autoplay,
      volume: 0,
      priority,
      doppler: this.store.settings.vehicleSoundsDoppler,
      soundClass: VEHICLE_CLASS,
      attenuation: this.store.attenuation,
    })
    sound.name = `vehicle-${name}`
    return markInternal(sound)
  }

  /** A contact of the vehicle's body: its knock played as loud as the blow changed the body's
   *  speed (its impulse over its mass), none under `vehicleSoundsImpactMinSpeed`, full at
   *  `vehicleSoundsImpactFullSpeed` — a knock's pressure grows with the speed of the blow. Played
   *  once a step (`ContactEvent.step`): a harder contact of the same step raises the knock played
   *  to its level and pitch, a lighter one changes nothing. */
  private readonly knocked = (event: { readonly impulse: number; readonly step: number }) => {
    const knock = this.knock,
      store = this.store
    if (!knock || !store.on || this.released) return
    const settings = store.settings,
      speed = event.impulse / this.heardMass,
      least = settings.vehicleSoundsImpactMinSpeed
    if (!(speed >= least)) return
    const again = event.step === this.knockStep
    if (again && !(event.impulse > this.knockImpulse)) return
    this.knockStep = event.step
    this.knockImpulse = event.impulse
    const share = Math.min(1, speed / Math.max(settings.vehicleSoundsImpactFullSpeed, least))
    knock.volume = share * settings.vehicleSoundsImpactVolume * this.sound.volume
    knock.pitch = lerp(KNOCK_PITCH.soft, KNOCK_PITCH.hard, share)
    if (!again) knock.play()
  }

  /**
   * The tick after a physics step: the vehicle's state read — its revolutions, the throttle its
   * engine applied, its mass, its speed, and its wheels' words from word `first` of `words`
   * (`floats` the same words, `WHEEL_TYRE_AT`) — into each loop's level and pitch, written where
   * they moved past what the ear tells apart. Nothing allocated: each figure is carried in the
   * voices' own words. A write of the settings since the last tick is heard at this one: the
   * store's revision reads them first (`VehicleSoundsStore.revision`).
   */
  tick(words: Uint32Array, floats: Float32Array, first: number) {
    if (this.vehicle.spec !== this.spec) this.readSpec()
    const loops = this.loops
    if (!loops) return
    if (this.revision !== this.store.revision) this.reread(loops)
    this.listen()
    const now = this.store.clock ? this.store.clock[0] : 0
    const dt = Math.min(LONGEST_TICK, Math.max(0, now - this.time))
    this.time = now
    this.limiter += dt * 2 * LIMITER_HZ
    this.engineAims()
    this.tyreAims(words, floats, first)
    this.write(loops)
  }

  /** The store's Doppler and attenuation read again into each sound. */
  private reread(loops: Sound[]) {
    const doppler = this.store.settings.vehicleSoundsDoppler,
      attenuation = this.store.attenuation
    this.revision = this.store.revision
    for (const sound of loops) {
      sound.doppler = doppler
      sound.attenuation = attenuation
    }
    this.knock!.doppler = doppler
    this.knock!.attenuation = attenuation
  }

  /** The engine's two loops' aims: their pitch the revolutions over those the loops hold (heard
   *  clamped by the audio module); their level the engine's speed's (`ENGINE_EXPONENT`), crossed by
   *  its load at equal power from off load (`OFF_LOAD`) to on — the throttle the physics applied
   *  over the last step (`Vehicle.throttle`: the pedal as the foot pressed it, less what a shift,
   *  the traction limit and the limiter cut, a shift's blip added) —; while the physics' limiter
   *  cuts it (`Vehicle._limiting`: it holds the engine at its redline, REDLINE `vehicleSpec.ts`,
   *  by a steady cut of its torque, the bounce is the sound's), the fuel the accelerator asks
   *  restored and cut whole in turn (`LIMITER_HZ`), its cut turned each half period gone by, at
   *  most once a tick — at 15 ticks a second and fewer, every tick; silent while the engine
   *  stands. */
  private engineAims() {
    const { vehicle, aimLevel, aimPitch } = this,
      settings = this.store.settings
    const rpm = vehicle._rpm,
      { maxRPM } = vehicle.spec,
      throttle = vehicle.input.throttle
    const level =
      rpm > 0 && this.engine
        ? this.sound.volume *
          settings.vehicleSoundsEngineVolume *
          Math.pow(Math.min(rpm / maxRPM, 1.2), ENGINE_EXPONENT)
        : 0
    const limited = vehicle._limiting
    if (!limited) {
      this.limiter = 0
      this.cut = false
    } else if (this.limiter >= 1) {
      this.cut = !this.cut
      this.limiter -= Math.floor(this.limiter)
    }
    const load = this.cut ? 0 : Math.min(1, Math.max(0, limited ? throttle : vehicle._throttle))
    aimLevel[LOOP.engineOn] = level * Math.sqrt(load)
    aimLevel[LOOP.engineOff] = level * OFF_LOAD * Math.sqrt(1 - load)
    aimPitch[LOOP.engineOn] = aimPitch[LOOP.engineOff] = this.engine ? rpm / this.engine.rpm : 1
  }

  /**
   * The tyres' loops' aims, read from their wheels' grounds as the tyre marks read them, once a step
   * for both (`heardWheelGrounds`): each wheel on the ground its ground's shares; its squeal the
   * rubber it would lay, by the tyre's law the marks lay by (its slide's smooth step from the marks'
   * `slideStart` to their `slideFull`, times its load's share and the share of rubber its ground
   * keeps — a road squeals, sand and mud hardly —, at most 1); their energy's mean over
   * the wheels the squeal's level, every tyre
   * sliding fully at full level, its pitch rising with the loudest tyre's slide. The roll's level by
   * the vehicle's speed (`ROLL_EXPONENT`), none in the air, split between hard and loose ground by
   * the mean print of the grounds, its pitch rising with the speed (`ROLL_PITCH`).
   */
  private tyreAims(words: Uint32Array, floats: Float32Array, first: number) {
    const { vehicle, aimLevel, aimPitch } = this,
      count = vehicle.wheels.length,
      ground = heardWheelGrounds(vehicle, this.marks, words, floats, first).state
    let energy = 0,
      loudest = 0,
      slide = 0,
      print = 0,
      on = 0
    for (let w = 0; w < count; w++) {
      const at = w * WHEEL_GROUND_WORDS
      if (!ground[at + WHEEL_GROUND.on]) continue
      on++
      print += ground[at + WHEEL_GROUND.print]
      const amp = ground[at + WHEEL_GROUND.rubber]
      energy += amp * amp
      if (amp > loudest) {
        loudest = amp
        slide = ground[at + WHEEL_GROUND.slide]
      }
    }
    const settings = this.store.settings,
      level = this.sound.volume * settings.vehicleSoundsTyreVolume
    aimLevel[LOOP.squeal] = count ? level * SQUEAL_LEVEL * Math.sqrt(energy / count) : 0
    aimPitch[LOOP.squeal] = SQUEAL_PITCH.start + (SQUEAL_PITCH.full - SQUEAL_PITCH.start) * slide
    const speed = Math.abs(this.vehicle._speed) / ROLL_SPEED
    const roll = on > 0 ? level * ROLL_LEVEL * Math.pow(speed, ROLL_EXPONENT) : 0
    const loose = on > 0 ? Math.min(1, print / on / LOOSE_PRINT) : 0
    aimLevel[LOOP.hard] = roll * (1 - loose)
    aimLevel[LOOP.loose] = roll * LOOSE_LEVEL * loose
    aimPitch[LOOP.hard] = aimPitch[LOOP.loose] = Math.min(
      2,
      Math.max(0.5, Math.pow(speed, ROLL_PITCH)),
    )
  }

  /** Each loop's level and pitch written where it moved past what the ear tells apart
   *  (`LEVEL_STEP`, `PITCH_STEP`), into its number fields, the sound told once (`Sound._written`):
   *  each a finite number of 0 or more. */
  private write(loops: Sound[]) {
    const { aimLevel, aimPitch, saidLevel, saidPitch } = this
    for (let k = 0; k < LOOPS; k++) {
      const sound = loops[k],
        level = aimLevel[k],
        was = saidLevel[k],
        pitch = aimPitch[k]
      const levelMoved =
        Math.abs(level - was) > LEVEL_STEP.least + LEVEL_STEP.share * was ||
        (level === 0 && was > 0)
      const pitchMoved = Math.abs(pitch - saidPitch[k]) > PITCH_STEP * saidPitch[k]
      if (levelMoved) sound._volume = saidLevel[k] = level
      if (pitchMoved) sound._pitch = saidPitch[k] = pitch
      if (levelMoved || pitchMoved) sound._written()
    }
  }

  /** Lets go at once: its sounds taken off the vehicle — their voices stopped —, but those its
   *  body's destroy took already, its knocks no longer listened for, the store holding it no more.
   *  Once. */
  release() {
    if (this.released) return
    this.released = true
    this.unhear?.()
    this.unhear = undefined
    this.heard = null
    // A sound destroyed with its body (`destroy` before the physics let the vehicle go) is off it.
    for (const sound of this.loops ?? []) if (sound._alive) sound.removeFromParent()
    if (this.knock?._alive) this.knock.removeFromParent()
    this.dropFading(this.fading.length)
    this.loops = this.knock = null
    this.store.held.delete(this)
    if (voicing.get(this.vehicle) === this) voicing.delete(this.vehicle)
  }
}
