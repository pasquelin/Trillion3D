import { cpuNow, msSince } from '../diagnostic/time/stopwatch.ts'
import { WaterSurface } from '../../../sdk-core/src/fluids/waterSurface.ts'
import type { WaterSpec } from '../../../sdk-core/src/fluids/buoyancy.ts'
import type { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { joined } from '../../../sdk-core/src/runtime/joined.ts'
import { listen } from '../../../sdk-core/src/world/observed.ts'
import type { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { Engine } from '../session/engine/types.ts'
import type { PhysicsLife } from '../session/world/worldModules.ts'
import { physicsLink } from './physicsLink.ts'
import { physicsOverlap, type OverlapOptions } from './overlap.ts'
import type { OverlapShape } from './raycast.ts'
import { createViewOriginCast, type ViewOriginCast } from './viewOriginCast.ts'
import { stepHookControls } from './step/stepHooks.ts'
import type { ViewTargetEyes } from './session/sessionFrame.ts'
import { emptyPhysicsStats, type PhysicsStats } from './protocol.ts'
import {
  simulationRangeOf,
  timeScaleOf,
  type GravityInput,
  type WorldPhysicsOptions,
} from './worldPhysicsOptions.ts'
import type { WaterSight } from './water/waterCarry.ts'
import type { PhysicsBudget } from '../../../sdk-core/src/physics/options.ts'
import {
  clock,
  clocked,
  drawWater,
  enable,
  physicsState,
  runWater,
  setBudget,
  setFixedStep,
  setGravity,
  setPenetrationSlop,
  setRestitutionThreshold,
  stands,
  type PhysicsState,
} from './worldPhysicsState.ts'

/** The handle's simulation controls: whether bodies are simulated, gravity and the clock;
 *  `switchTo` writes the switch's word (`createWorldPhysics`). */
const simulationControls = (s: PhysicsState, switchTo: (on: boolean) => void) => ({
  /** Whether bodies are simulated: off unless `createWorld(…, { physics })` turned it on. Written,
   *  the page's word on the physics module (`world.modules.set('physics', on)`, the same word):
   *  turning it on fetches the physics the first time. A stronger source's word holds over it
   *  (the editor's): under its "off", `true` reads false and starts nothing. Read, whether the
   *  simulation runs or is on its way: false after a failure that stopped it (`error`), its module
   *  still on, and written `true` again, it is asked again. @defaultValue false */
  get enabled() {
    return s.wanted
  },
  set enabled(on: boolean) {
    switchTo(on)
  },
  /** Gravity in m/s², a live vector; set a preset (`'earth'`, `'moon'`, `'mars'`, `'none'`)
   *  or a vector. The Earth's by default, (0, −9.8, 0). @defaultValue "earth" */
  get gravity(): Vector3 {
    return s.gravity
  },
  set gravity(g: GravityInput) {
    setGravity(s, g)
  },
  /** Whether time stands still; writes still reach the bodies. @defaultValue false */
  get paused() {
    return s.paused
  },
  set paused(on: boolean) {
    s.paused = on
    clock(s)
  },
  /**
   * Advances the simulation by `steps` fixed steps, then stands it still: a running one is paused
   * first. The next frames take them, as many as a
   * frame catches up at most each; a world at rest takes none, nothing in it moving.
   * @param steps - Whole fixed steps (`fixedStep` seconds each), 1 or more.
   * @throws RangeError for a count that is not a whole number from 1.
   */
  step(steps = 1) {
    if (!(Number.isInteger(steps) && steps >= 1))
      throw new RangeError(`physics.step takes a whole number of steps from 1, not ${steps}.`)
    s.paused = true
    s.stepping += steps
    clock(s)
  },
  /** Simulated seconds per real second: 0.25 is slow motion, 0 stands still like `paused`.
   *  @defaultValue 1 */
  get timeScale() {
    return s.timeScale
  },
  set timeScale(scale: number) {
    s.timeScale = timeScaleOf(scale)
    clock(s)
  },
})

/**
 * The handle's options read when a session starts (`WorldPhysicsOptions`), written live: the
 * restitution threshold and the fixed step from the next step, in place; the envelopes, which size the module, by
 * the session opened again on them (`reopen`), the world carried over.
 */
const sessionOptions = (s: PhysicsState) => ({
  /** Seconds of one fixed step (`WorldPhysicsOptions.step`, which `step()` advances by): the
   *  simulation's clock, whatever the display's rate. Written live, the next step takes it, in
   *  place: nothing made again, every body, wheel and engine moving on as it moved.
   *  @defaultValue 0.016666666666666666 @unit seconds */
  get fixedStep() {
    return s.timing.step
  },
  set fixedStep(seconds: number) {
    setFixedStep(s, seconds)
  },
  /** The acceleration below which a contact does not bounce, m/s²
   *  (`WorldPhysicsOptions.restitutionThreshold`): a landing slower than it times the step
   *  rebounds not at all. Written live, the next step reads it, no body made again.
   *  @defaultValue 10 @unit metresPerSecondSquared */
  get restitutionThreshold() {
    return s.timing.restitutionThreshold
  },
  set restitutionThreshold(acceleration: number) {
    setRestitutionThreshold(s, acceleration)
  },
  /** How far bodies sink into each other before their contacts push them apart, m
   *  (`WorldPhysicsOptions.penetrationSlop`): a ragdoll's part, a fast body moved by a cast and a
   *  body pressed on another rest this deep in what bears them. Written live, the next step reads
   *  it, no body made again. @defaultValue 0.005 @unit metres */
  get penetrationSlop() {
    return s.timing.penetrationSlop
  },
  set penetrationSlop(metres: number) {
    setPenetrationSlop(s, metres)
  },
  /** The fixed envelopes, live (`world.budget.physics`, the same object), each bounded
   *  (`PHYSICS_BUDGET_RULES`, a `RangeError` past them — `memoryBytes` from the module's own 32
   *  MiB): a key written that differs opens the session again at once, sized by them, the world
   *  carried over from one step of the old simulation — every dynamic body's place, turn,
   *  velocities and sleep, the soft bodies' vertices and their velocities, the ragdolls' parts,
   *  the vehicles' engines, gears, clutches and wheels and the character's drive, taken on before
   *  the new one's first step; every contact pair left first and found again, the steps asked and
   *  the water's time handed on, a scene query asked meanwhile answered. Written again before the
   *  new one stepped, the same world goes on. Not carried: the contacts' and joints' last
   *  impulses, a ragdoll's reflexes and balance, a body frozen beyond the simulation range, a body
   *  made at another scale since, a body not made yet. Written whole, the given keys over the
   *  current ones, one session opened for them all.
   *  @defaultValue {"bodies": 16384, "decorative": 1024, "ragdolls": 8, "memoryBytes": 134217728,
   *  "bodyPairs": 65536, "contactConstraints": 32768, "contactEvents": 4096, "threads": 8,
   *  "softVertices": 16384} */
  get budget(): PhysicsBudget {
    return s.budget
  },
  set budget(budget: Partial<PhysicsBudget>) {
    setBudget(s, budget)
  },
})

/** The handle's world: the simulated range, the water, the counts and the last error. */
function worldControls(s: PhysicsState) {
  const stopped = emptyPhysicsStats()
  return {
    /** Metres around the camera within which bodies are simulated (frozen past it, as they were,
     *  and no collision tile fetched); `null` follows `camera.far`. @defaultValue null
     *  @unit metres */
    get simulationRange(): number | null {
      return s.range
    },
    set simulationRange(metres: number | null) {
      s.range = simulationRangeOf(metres)
      s.invalidate()
    },
    /** The water the bodies float in: its level, its waves, its density and drags. A body
     *  lighter than the water floats, pushed by the weight of the water it displaces. None by
     *  default. @defaultValue null */
    get water(): WaterSpec | null {
      return s.water
    },
    set water(spec: WaterSpec | null) {
      // Resolved here once, so a wrong wave throws on the page, not in the worker. The surface is
      // the same one set again: what holds it (`mesh.waves`) is carried by the new waves.
      if (spec) s.surface = s.surface?._declare(spec) ?? new WaterSurface(spec)
      s.water = spec
      s.waterRun = 0
      s.carry.water()
      s.session?.setWater(spec)
      s.invalidate()
    },
    /** The water's surface at the simulation's time: the waves buoyancy reads, the same numbers
     *  (`height`, `point`, `normal`). Its time runs with the world's while the physics is off too,
     *  and stands while `world.physics.paused` or the world's clock does. A mesh whose `mesh.waves`
     *  the page set to this surface is the water's drawn surface: carried by it, on the GPU. None
     *  without water. @defaultValue null */
    get waterSurface(): WaterSurface | null {
      return clocked(s)
    },
    /** Counts and both clocks: worker milliseconds per step, page milliseconds per frame. */
    get stats(): Readonly<PhysicsStats> {
      return s.session?.stats ?? stopped
    },
    /** The last error the physics raised (`PHYSICS_BUDGET`, `PHYSICS_NESTED`, `PHYSICS_FAILED`,
     *  `PHYSICS_DIVERGED`, `RESOURCE_HTTP_ERROR`, `RESOURCE_BLOCKED_BY_POLICY`,
     *  `FAMILY_LOAD_FAILED`), or `null`. One that stopped the simulation turns `enabled` off. */
    get error() {
      return s.error
    },
  }
}

/** Hears the scene's changes for the session; without water, nothing is carried: a change is no
 *  mesh to read again. */
function linkPhysics(s: PhysicsState) {
  const hear = (node: Object3D) => s.water && s.carry.heard(node)
  const hold = (node: Object3D) => void (s.carry.hold(node as Mesh) && s.invalidate())
  s.root._link = physicsLink(s.root._link, {
    flatWater: {
      surface: s.flat,
      get sea() {
        return s.water && s.surface
      },
      hold,
    },
    structure: (node) => (hear(node), s.session?.structure(node)),
    entered: (node) => s.session?.entered(node),
    content: (node) => (hear(node), s.session?.content(node)),
    pose: (node) => (hear(node), s.session?.pose(node)),
    // A model's cook or a group's body read again or let go of, as the scene is reconciled: at a
    // frame asked now, so a resting world lets its bodies go (and its rays through them) without
    // another redraw.
    collision: (node) => s.session && (s.session.collision(node), s.invalidate()),
  })
}

/** What the physics asks of the engine that draws. */
type PhysicsEngine = Pick<Engine, 'cpuStep' | 'setViewOriginCast' | 'drawnCamera' | 'parentsOnGpu'>

/** The water of a frame, `moving` whether a body moves in it:
 *  its time run on where no session runs it (`runWater`), its surface clocked, at each frame the world
 *  lives, whatever a view shows: the page reads its height too. What is drawn of it follows while a view shows
 *  it alone (`drawWater`): moved unseen, it would draw the images again without end. Returns whether the next frame is asked: a body on its way,
 *  or water a view shows move. */
function waterFrame(s: PhysicsState, moving: boolean) {
  const held = s.carry.frame(s.water && s.surface)
  if (!s.water && !held) return moving
  const runs = !stands(s) && s.timeScale > 0
  if (runs) runWater(s)
  const water = clocked(s) ?? s.flat,
    seen = !held || s.carry.seen(water, s.sight)
  if (seen) drawWater(s, water)
  return moving || (runs && held && seen)
}

/** Runs the frame's physics, timed into the `physics` CPU stage of `engine`, then finds the meshes
 *  that hold the water's surface (`water/waterCarry.ts`) and clocks it (`waterFrame`); returns
 *  whether a body is still on its way, or a view shows the water move (`WaterSight`). An orthographic camera's view
 *  is the engine's drawn one (`Engine.drawnCamera`). The engine is handed the
 *  cast of the view origin while a session runs (`ViewOriginCast`) at each frame, not once: it may
 *  open after the session, or be made again. */
function physicsFrame(
  s: PhysicsState,
  camera: Camera,
  engine: PhysicsEngine | undefined,
  viewOriginCast: ViewOriginCast,
  eyes?: ViewTargetEyes,
) {
  const { session } = s
  let moving = false
  engine?.setViewOriginCast(session ? viewOriginCast : null)
  if (session) {
    const start = cpuNow()
    const parents = s.gpuDebris ? engine?.parentsOnGpu?.() : undefined
    moving = session.frame(camera, s.range, engine?.drawnCamera(), eyes, parents)
    // The frame's own work, plus the ticks received since the last one (`session.frame`).
    session.stats.mainMs += msSince(start)
    engine?.cpuStep('physicsMs', session.stats.mainMs)
  }
  return waterFrame(s, moving)
}

/** The session a query asks (`physicsRaycast`, `physicsOverlap`): the running one, none while the
 *  physics is off; in a headless world, none ever, its read refused for that reason. */
const queriedOf = (s: PhysicsState, headless?: { refusal: () => Error }) =>
  headless
    ? (): never => {
        throw headless.refusal()
      }
    : () => s.session

/** What the world's physics reads of its runtime: the frame it asks, and the session drawing now,
 *  whose engine takes the physics step's CPU bound. */
type PhysicsRuntime = {
  invalidate(): void
  readonly explorer: { readonly engine: PhysicsEngine } | null
}

/** The handle of `world.physics` on the state `s`: its switch (`switchTo`), clock, options, world,
 *  joints, step hooks, and the overlap queries asked of the session `queried` gives. */
const physicsHandle = (
  s: PhysicsState,
  switchTo: (on: boolean) => void,
  queried: ReturnType<typeof queriedOf>,
) =>
  joined(
    { ...s.joints.methods },
    simulationControls(s, switchTo),
    sessionOptions(s),
    worldControls(s),
    stepHookControls(s.hooks, s.invalidate),
    {
      /**
       * What a sphere, box or capsule meets at a place, between two steps: the bodies it overlaps or
       * touches, met by the rule two bodies meet by (`PhysicsBodyOptions.collision`). The physics
       * must be on.
       * @example
       * const { hits, stops } = await world.physics.overlap(
       *   { type: 'box', halfExtents: { x: 1, y: 1, z: 1 } },
       *   { at: door.position, collision: { channel: 'avatar' }, mode: 'stopping' },
       * )
       */
      overlap: async (shape: OverlapShape, options: OverlapOptions) =>
        physicsOverlap(queried(), shape, options),
    },
  )

/**
 * The world's physics, `world.physics`: off until enabled, and then the physics engine in a worker. The
 * worker and its WebAssembly are fetched on first use; bodies set before are queued. Every body
 * is an ordinary node with `physics` set: a mesh (`mesh.physics`) or a group of a declared shape
 * (`group.physics`). A `headless` world's physics starts no
 * session: on or off, it holds its fields and simulates nothing, and a query asked of it is refused
 * for its reason (`headless.refusal`): the session is the simulation, Jolt in a worker,
 * so a world that simulates nothing starts none, its fields its own.
 * Its life (`PhysicsLife`) is the physics module's: `bind` hands it to the world's modules, whose
 * hooks alone start and stop it, and gives back the switch `enabled` writes, the page's word on
 * the module (`WorldModules.bindPhysics`); `options` given, that word is written at once. `sight`
 * says whether a view shows the water move.
 */
export function createWorldPhysics(
  runtime: PhysicsRuntime,
  root: Object3D,
  camera: () => Camera,
  options: boolean | WorldPhysicsOptions | undefined,
  headless: { refusal: () => Error } | undefined,
  bind: (life: PhysicsLife) => (on: boolean) => void,
  sight?: WaterSight,
) {
  const settings = typeof options === 'object' ? options : {}
  const s = physicsState(() => runtime.invalidate(), root, settings, !headless, sight)
  const queried = queriedOf(s, headless)
  listen(s.gravity, () => {
    s.session?.writer.gravity(s.gravity.elements)
    s.invalidate()
  })
  const life: PhysicsLife = { start: () => enable(s, true), stop: () => enable(s, false) }
  const handle = physicsHandle(s, bind(life), queried)
  setGravity(s, settings.gravity ?? 'earth')
  const viewOriginCast = createViewOriginCast(() => s.session)
  if (options) handle.enabled = true
  linkPhysics(s)
  return {
    handle,
    /** The fixed envelopes, `world.budget.physics`, live (`world.physics.budget`). */
    budget: s.budget,
    /** Sets the frame's time, `seconds` of the world's time after the last frame
     *  (`FrameInfo.delta`), at its start: what the frame draws reads it (`frames/frames.ts`). */
    time(seconds: number) {
      s.span = seconds
      s.session?.time(seconds)
    },
    /** The world's clock paused or resumed (`world.clock.paused`): the simulation stands as a pause
     *  of its own stands it — only the steps a page asks (`step`) taken, what was written run in
     *  place. */
    hold(held: boolean) {
      s.held = held
      clock(s)
    },
    /** Runs the frame's physics (`physicsFrame`), its tiles streamed around the view target's
     *  `eyes` where `world.controls` give them: whether a body is still on its way, or a view
     *  shows the water move. */
    frame: (eyes?: ViewTargetEyes) =>
      physicsFrame(s, camera(), runtime.explorer?.engine, viewOriginCast, eyes),
    character: characterSource(s),
    /** The physics ends with its world: its session ended, its module's word left as it stands
     *  (the module stopping with the world's modules ends nothing more), every hook (`onStep`) let
     *  go of. */
    dispose() {
      s.hooks.clear()
      life.stop()
    },
    /** The running session. */
    session: () => s.session,
    /** The running session, for the queries asked of it (`physicsRaycast`): none in a headless
     *  world, whose read is refused. */
    queried,
  }
}

/** The character's body in the running session, for `world.controls`, and the sweep of a possessed
 *  avatar's arm through its body; `watch` is told each time a session starts or ends. */
const characterSource = (s: PhysicsState) => ({
  body: () => s.session?.characterBody ?? null,
  probe: (node: Object3D) => s.session?.armProbe(node) ?? null,
  unprobe: (node: Object3D) => s.session?.unprobe(node),
  watch(listener: () => void) {
    s.watcher = listener
  },
})

/** The world's physics (`world.physics`): off until enabled; its gravity, clock (`paused`,
 *  `timeScale`), the options its session starts with (`fixedStep`, `restitutionThreshold`,
 *  `budget`), simulated range, water, joints and vehicles, per-step hooks (`onStep`), stats and
 *  last error. */
export type WorldPhysics = ReturnType<typeof createWorldPhysics>['handle']
