/**
 * THE SESSION'S DEBRIS ON THE GPU (`WorldPhysicsOptions.gpuDebris`): the decorative bodies that can
 * behave there as in the module, stepped by the physics library's GPU driver and drawn from its records
 * with no read of them. Such a body keeps its slot and its place in the budget; the module never hears
 * of it. It comes back to the module, where it is and as it moves, as soon as the page asks of it what
 * the driver does not do — a push, a joint, a move —, or the world holds what the driver does not know
 * (`refusal`); at rest, it ends as any decorative body does, at its exact pose.
 */
import type { DebrisDriver } from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import {
  PENETRATION_SLOP,
  RESTITUTION_THRESHOLD,
} from '../../../../physics-jolt-wasm/web/src/settings.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { log } from '../../diagnostic/events/log.ts'
import type { ParentsOnGpu } from '../../placement/compose/gpuParents.ts'
import type { Bodied } from '../bodies/bodied.ts'
import type { MadeBody } from '../bodies/bodies.ts'
import { atRest } from '../placer.ts'
import type { SessionParts } from '../session/sessionParts.ts'
import type { PhysicsTiming } from '../worldPhysicsOptions.ts'
import { fliesAlone, libraryBody } from './debrisBodies.ts'
import { createDebrisFlight } from './debrisFlight.ts'
import { flyingLink, linkRow, unlinkRow, type FlyingLink } from './debrisLinks.ts'
import type { Drawn } from './debrisPlacing.ts'
import { createDebrisStatics } from './debrisStatics.ts'

/** Steps from a look at which bodies came to rest to the next: the driver reads them as often. */
const LOOK_EVERY = 15

/** The world's live settings the GPU driver must agree with. */
export type DebrisWorld = {
  readonly gravity: ArrayLike<number>
  readonly timing: Readonly<PhysicsTiming>
  /** Whether the world holds water. */
  flooded(): boolean
}

/** A body the driver holds: how its row is drawn, what it was made of, the pose its mesh stands at
 *  since (`start`, 7 numbers), and whether a look found it with no row already. */
type Flying = FlyingLink & {
  shape: MadeBody['shape']
  scale: MadeBody['pose']['scale']
  start: readonly number[]
  seen: boolean
}

/** Why the world keeps its debris in the module, the bodies of the page aside; none where it does not. */
function worldRefusal(c: SessionParts, { timing, flooded }: DebrisWorld) {
  if (c.tiles.collides())
    return 'a compiled model collides, and the page holds no triangle of its colliders for the GPU to meet'
  if (flooded()) return 'the world holds water, in which the GPU floats nothing'
  if (
    timing.restitutionThreshold !== RESTITUTION_THRESHOLD ||
    timing.penetrationSlop !== PENETRATION_SLOP
  )
    return 'the world has a restitution threshold or a penetration slop of its own'
  return atRest(c.root) ? undefined : 'the scene itself is moved'
}

export function createSessionDebris(c: SessionParts, world: DebrisWorld) {
  const { bodies } = c,
    flying = new Map<number, Flying>(),
    told = new Set<string>()
  const flight = createDebrisFlight(world.gravity, Math.max(1, c.budget.decorative), () => {
    statics.given()
    c.invalidate()
  })
  const statics = createDebrisStatics(bodies.meshes, flight.driver)
  let parents: ParentsOnGpu | undefined,
    drawn: Drawn[] | undefined,
    epoch = NaN,
    steps = 0
  /** Says once why debris stay in the module. */
  const tell = (why: string) => {
    if (told.has(why)) return
    told.add(why)
    log.warn(`Debris are simulated by the worker, not on the GPU: ${why}.`)
  }
  const refusal = () => worldRefusal(c, world) ?? statics.refusal() ?? flight.stopped()

  /** Slot `index`'s body out of the driver, its mesh at `at`, else where the driver last knew it. */
  function land(index: number, one: Flying, driver: DebrisDriver, at?: readonly number[]) {
    const state = driver.state(index),
      pose = at ?? [...state.position, ...state.rotation]
    flying.delete(index)
    drawn = undefined
    driver.remove(index)
    unlinkRow(parents, one)
    if (!flying.size) parents?.move([], null)
    if (one.mesh._link) c.poses.land(index, bodies, pose, [...state.linear, ...state.angular])
    else {
      one.mesh.position.set(pose[0], pose[1], pose[2])
      one.mesh.quaternion.set(pose[3], pose[4], pose[5], pose[6])
    }
    return { state, pose }
  }
  /** Slot `index`'s body made in the module, at `at`, else where the driver last knew it, moving as it
   *  moved; whether the driver held it. */
  function handOver(index: number, at?: readonly number[]) {
    const one = flying.get(index),
      driver = flight.driver()
    if (!one || !driver) return false
    const { shape, scale } = one,
      { state, pose } = land(index, one, driver, at)
    const position = pose.slice(0, 3),
      quaternion = pose.slice(3, 7)
    const made = { pose: { position, quaternion, scale }, shape, asleep: false }
    bodies.intoModule(index, made, state.linear, state.angular)
    return true
  }
  const handAllOver = () => {
    for (const index of [...flying.keys()]) handOver(index)
  }
  /** The driver follows the device the engine draws on: another one — the engine made again — holds
   *  none of the bodies. */
  function follow(next: ParentsOnGpu | undefined) {
    if (flight.on(next?.device)) return void (parents = next)
    // The composition of the engine that left went with it: nothing is unlinked there.
    parents = undefined
    handAllOver()
    parents = next
    flight.start(next?.device, tell)
  }
  /** The rows follow the bodies: those whose meshes changed rows linked again, each body whose row
   *  cannot follow handed over. */
  function linkAll() {
    const now = c.root._link?.seatEpoch?.() ?? 0
    if (now === epoch) return
    epoch = now
    drawn = undefined
    for (const [index, one] of flying) if (!linkRow(c.root, parents!, one)) handOver(index)
  }
  /** Ends the life of the bodies at rest, and hands over those no row draws. */
  function look(driver: DebrisDriver) {
    steps = 0
    for (const [index, one] of flying)
      if (driver.pose(index).exact) c.retire(index, true)
      else if (!one.linked && one.seen) handOver(index)
      else one.seen = true
    // No tick of the module tells of those that ended here.
    c.stats.bodies = bodies.count.bodies
  }
  function draw(driver: DebrisDriver) {
    const { clock } = c
    drawn ??= [...flying]
      .filter(([, one]) => one.linked)
      .map(([index, { parent }]) => ({ record: driver.slotOf(index)!, parent }))
    flight.place(drawn, clock.left / clock.pace.fixedStep)
    if (
      !parents!.move(
        drawn.map(({ parent }) => parent),
        flight.write(),
      )
    )
      epoch = NaN
  }

  bodies.meshes.forEach((_, index) => statics.joined(index))
  return {
    /** Whether the driver takes `mesh`'s body, made as `made` in slot `index`; any other that stops
     *  debris is one for them to meet. */
    take(mesh: Bodied, index: number, made: MadeBody) {
      statics.joined(index, made)
      const driver = flight.driver()
      if (!driver || !parents || !fliesAlone(mesh, made)) return false
      const why = refusal()
      if (why) return (tell(why), false)
      const body = libraryBody(mesh, made)
      if (!body || body.continuous || driver.serves(body) !== true) return false
      const { position, quaternion, scale } = made.pose,
        { x, y, z } = scale
      const start = [...Array.from(position), ...Array.from(quaternion)]
      const one = flyingLink(mesh, position, quaternion, scale)
      if (!linkRow(c.root, parents, one)) return false
      driver.add(index, body)
      flying.set(index, { ...one, shape: made.shape, scale: { x, y, z }, start, seen: false })
      drawn = undefined
      flight.wake()
      return true
    },
    /** Slot `index`'s body leaves the world; whether the driver held it, and not the module. */
    left(index: number) {
      const one = flying.get(index),
        driver = flight.driver()
      if (one && driver) land(index, one, driver)
      else if (statics.left(index)) flight.wake()
      return !!one
    },
    holds: (index: number) => flying.has(index),
    handOver,
    /** The page wrote slot `index`'s body: one the driver holds is the module's from now on, a static
     *  one is given to the driver again. */
    touched: (index: number) => void (handOver(index) || statics.touched(index)),
    /** The page moved or hid slot `index`'s mesh, which stands at `position` turned by `quaternion`:
     *  whether the driver held its body, now the module's, there — or where it flew, where the page only
     *  hid it, its mesh at the pose it started at. */
    moved(index: number, position: ArrayLike<number>, quaternion: ArrayLike<number>) {
      const one = flying.get(index)
      if (!one) return (statics.touched(index), false)
      const at = [...Array.from(position), ...Array.from(quaternion)]
      return handOver(index, sameValues(at, one.start) ? undefined : at)
    },
    /** The frame's debris: `owed` fixed steps taken, what rests let go of, the others drawn through
     *  `next`, the engine's composition; whether they are still on their way. */
    frame(next: ParentsOnGpu | undefined, owed: number) {
      follow(next)
      const driver = flight.driver()
      if (!driver) return false
      if (statics.settle()) flight.wake()
      const why = flying.size ? refusal() : undefined
      if (why) return (tell(why), handAllOver(), false)
      flight.see(c.view.sent)
      if (!flying.size) return false
      linkAll()
      flight.step(owed, c.clock.pace.fixedStep)
      const stopped = flight.stopped()
      if (stopped) return (tell(stopped), handAllOver(), false)
      steps += owed
      if (steps >= LOOK_EVERY || !flight.awake()) look(driver)
      if (flying.size) draw(driver)
      return flight.awake()
    },
    /** The session ends, its bodies gone already. */
    dispose: () => flight.dispose(),
  }
}

export type SessionDebris = ReturnType<typeof createSessionDebris>
