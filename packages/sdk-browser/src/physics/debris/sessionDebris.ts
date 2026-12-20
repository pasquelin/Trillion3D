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
import { reachOf } from '../bodies/bodyFrame.ts'
import { atRest } from '../placer.ts'
import type { SessionParts } from '../session/sessionParts.ts'
import type { PhysicsTiming } from '../worldPhysicsOptions.ts'
import { fliesAlone, libraryBody } from './debrisBodies.ts'
import { createDebrisFlight } from './debrisFlight.ts'
import { flyingLink, linkRow, unlinkRow, type FlyingLink } from './debrisLinks.ts'
import type { Drawn } from './debrisPlacing.ts'
import { createDebrisReach, type Launched } from './debrisReach.ts'
import { createDebrisStatics } from './debrisStatics.ts'
import { createDebrisTiles } from './debrisTiles.ts'
import type { TreeAnswer } from './tileTrees.ts'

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
 *  since (`start`, 7 numbers), how it was launched (`debrisReach.ts`), and whether a look found it with no row already. */
type Flying = FlyingLink & {
  shape: MadeBody['shape']
  scale: MadeBody['pose']['scale']
  start: readonly number[]
  launched: Launched
  seen: boolean
}

/** Why the world keeps its debris in the module, the bodies of the page aside; none where it does not. */
function worldRefusal(c: SessionParts, { timing, flooded }: DebrisWorld) {
  if (flooded()) return 'the world holds water, in which the GPU floats nothing'
  if (
    timing.restitutionThreshold !== RESTITUTION_THRESHOLD ||
    timing.penetrationSlop !== PENETRATION_SLOP
  )
    return 'the world has a restitution threshold or a penetration slop of its own'
  return atRest(c.root) ? undefined : 'the scene itself is moved'
}

/** The session's debris as its functions share them. */
function debrisOf(c: SessionParts, world: DebrisWorld) {
  const flight = createDebrisFlight(world.gravity, Math.max(1, c.budget.decorative), () => {
    statics.given()
    tiles.given()
    c.invalidate()
  })
  const tiles = createDebrisTiles(flight.driver, (message) => c.worker.postMessage(message))
  const statics = createDebrisStatics(c.bodies.meshes, flight.driver)
  return {
    ...{ c, world, flight, statics, tiles, flying: new Map<number, Flying>() },
    reach: createDebrisReach(world.gravity),
    /** What was said of why debris stay in the module. */
    told: new Set<string>(),
    parents: undefined as ParentsOnGpu | undefined,
    /** The flying ones whose row follows them, and their parents, listed anew as one comes, goes or
     *  is linked. */
    drawn: undefined as { bodies: Drawn[]; parents: object[] } | undefined,
    /** The rows' epoch the bodies were linked at, and the steps since the last look at rests. */
    ...{ epoch: NaN, steps: 0 },
  }
}
type Debris = ReturnType<typeof debrisOf>

/** Says `why` debris stay in the module, once. */
function tell({ told }: Debris, why: string) {
  if (told.has(why)) return
  told.add(why)
  log.warn(`Debris are simulated by the worker, not on the GPU: ${why}.`)
}

/** Why no debris may fly now; none where they may. */
const refusal = ({ c, world, statics, tiles, flight }: Debris) =>
  worldRefusal(c, world) ?? statics.refusal() ?? tiles.refusal() ?? flight.stopped()

/** Slot `index`'s body out of the driver, its mesh at `at`, else where the driver last knew it. */
function land(d: Debris, index: number, one: Flying, driver: DebrisDriver, at?: readonly number[]) {
  const { c, parents, flying } = d,
    { mesh } = one
  const state = driver.state(index),
    pose = at ?? [...state.position, ...state.rotation]
  flying.delete(index)
  d.drawn = undefined
  driver.remove(index)
  unlinkRow(parents, one)
  if (!flying.size) parents?.move([], null)
  if (mesh._link) c.poses.land(index, c.bodies, pose, [...state.linear, ...state.angular])
  else {
    mesh.position.set(pose[0], pose[1], pose[2])
    mesh.quaternion.set(pose[3], pose[4], pose[5], pose[6])
  }
  return { state, pose }
}

/** Slot `index`'s body made in the module, at `at`, else where the driver last knew it, moving as it
 *  moved; whether the driver held it. */
function handOver(d: Debris, index: number, at?: readonly number[]) {
  const one = d.flying.get(index),
    driver = d.flight.driver()
  if (!one || !driver) return false
  const { shape, scale } = one,
    { state, pose } = land(d, index, one, driver, at)
  const placed = { position: pose.slice(0, 3), quaternion: pose.slice(3, 7), scale }
  d.c.bodies.intoModule(index, { pose: placed, shape, asleep: false }, state.linear, state.angular)
  return true
}
const handAllOver = (d: Debris) => {
  for (const index of [...d.flying.keys()]) handOver(d, index)
}

/** The driver follows the device the engine draws on: another one — the engine made again — holds none
 *  of the bodies. */
function follow(d: Debris, next: ParentsOnGpu | undefined) {
  const same = d.flight.on(next?.device)
  if (!same) {
    // The composition of the engine that left went with it: nothing is unlinked there.
    d.parents = undefined
    handAllOver(d)
  }
  d.parents = next
  if (!same) d.flight.start(next?.device, (why) => tell(d, why))
}

/** The rows follow the bodies: linked again where the meshes changed rows, each body whose row cannot
 *  follow handed over. */
function linkAll(d: Debris, parents: ParentsOnGpu) {
  const { root } = d.c,
    now = root._link?.seatEpoch?.() ?? 0
  if (now === d.epoch) return
  d.epoch = now
  d.drawn = undefined
  for (const [index, one] of d.flying) if (!linkRow(root, parents, one)) handOver(d, index)
}

/** Ends the life of the bodies at rest, and hands over those no row draws. */
function look(d: Debris, driver: DebrisDriver) {
  const { c, flying } = d
  d.steps = 0
  for (const [index, one] of flying)
    if (driver.pose(index).exact) c.retire(index, true)
    else if (!one.linked && one.seen) handOver(d, index)
    else one.seen = true
  // No tick of the module tells of those that ended here.
  c.stats.bodies = c.bodies.count.bodies
}

/** The flying bodies whose row follows them, as the next images draw them, and their parents. */
function listDrawn({ flying }: Debris, driver: DebrisDriver) {
  const bodies = [...flying]
    .filter(([, one]) => one.linked)
    .map(([index, { parent }]) => ({ record: driver.slotOf(index)!, parent }))
  return { bodies, parents: bodies.map(({ parent }) => parent) }
}

/** The next image draws the flying bodies, at the time the frame draws. */
function draw(d: Debris, driver: DebrisDriver, parents: ParentsOnGpu) {
  const { clock } = d.c
  const drawn = (d.drawn ??= listDrawn(d, driver))
  d.flight.place(drawn.bodies, clock.left / clock.pace.fixedStep)
  // One the composition let go of: all are linked again at the next frame.
  if (!parents.move(drawn.parents, d.flight.write())) d.epoch = NaN
}

/** How `mesh`'s body, made as `made`, starts (`debrisReach.ts`). */
function launchOf({ reach }: Debris, { physics }: Bodied, { pose, shape }: MadeBody) {
  const { velocity, angularVelocity, gravityScale } = physics
  return reach.launch(
    Array.from(pose.position),
    velocity.elements,
    angularVelocity.elements,
    gravityScale,
    reachOf(shape),
  )
}

/** The debris that `seconds` more may carry to a tile not on the GPU yet, handed over: in the module it
 *  is there already. */
function clearOfTiles(d: Debris, seconds: number) {
  d.reach.pass(seconds)
  if (!d.tiles.waits()) return
  for (const [index, { launched }] of d.flying)
    if (d.tiles.waitsNear(launched.at, d.reach.of(launched))) handOver(d, index)
}

/** The static world as the frame finds it: what the page moved given again, then the tiles built since.
 *  The restore of a tile asked for goes to the worker ahead of the question. Whether tiles wait for
 *  nothing but the next frame. */
function settleWorld({ c, statics, tiles, flight }: Debris) {
  if (statics.settle()) flight.wake()
  if (!c.s.ready || !tiles.waits()) return false
  c.link.flush()
  return tiles.settle()
}

/** Whether the driver takes `mesh`'s body, made as `made` in slot `index`. */
function take(d: Debris, mesh: Bodied, index: number, made: MadeBody) {
  const { flight, parents, c } = d,
    driver = flight.driver()
  if (!driver || !parents || !fliesAlone(mesh, made)) return false
  const why = refusal(d)
  if (why) return (tell(d, why), false)
  const body = libraryBody(mesh, made)
  if (!body || body.continuous || driver.serves(body) !== true) return false
  const { position, quaternion } = made.pose,
    { x, y, z } = made.pose.scale,
    launched = launchOf(d, mesh, made)
  if (d.tiles.waitsNear(launched.at, d.reach.of(launched))) return false
  const one: Flying = {
    ...flyingLink(mesh, position, quaternion, made.pose.scale),
    ...{ shape: made.shape, scale: { x, y, z }, seen: false, launched },
    start: [...Array.from(position), ...Array.from(quaternion)],
  }
  if (!linkRow(c.root, parents, one)) return false
  driver.add(index, body)
  d.flying.set(index, one)
  d.drawn = undefined
  flight.wake()
  return true
}

/** The frame of the flying bodies: `owed` fixed steps taken, what rests let go of, the others drawn;
 *  whether they are still on their way. */
function fly(d: Debris, driver: DebrisDriver, parents: ParentsOnGpu, owed: number) {
  const { flight, flying, c } = d
  const halted = () => {
    const why = refusal(d)
    if (!why) return false
    tell(d, why)
    handAllOver(d)
    return true
  }
  if (halted()) return false
  linkAll(d, parents)
  clearOfTiles(d, owed * c.clock.pace.fixedStep)
  flight.step(owed, c.clock.pace.fixedStep)
  if (halted()) return false
  d.steps += owed
  if (d.steps >= LOOK_EVERY || !flight.awake()) look(d, driver)
  if (flying.size) draw(d, driver, parents)
  return flight.awake()
}

/** The debris of the session of parts `c`, in `world`. */
export function createSessionDebris(c: SessionParts, world: DebrisWorld) {
  const d = debrisOf(c, world),
    { flying, flight, statics, tiles } = d
  c.bodies.meshes.forEach((_, index) => {
    statics.joined(index)
    const owner = c.bodies.slots.at(index)
    if (owner && 'tile' in owner) tiles.joined(index, owner.tile)
  })
  return {
    /** Whether the driver takes `mesh`'s body, made as `made` in slot `index`; any other that stops
     *  debris is one for them to meet. */
    take(mesh: Bodied, index: number, made: MadeBody) {
      statics.joined(index, made)
      return take(d, mesh, index, made)
    },
    /** Slot `index`'s body leaves the world; whether the driver held it, and not the module. */
    left(index: number) {
      const one = flying.get(index),
        driver = flight.driver()
      if (one && driver) land(d, index, one, driver)
      else if (statics.left(index) || tiles.left(index)) flight.wake()
      return !!one
    },
    holds: (index: number) => flying.has(index),
    handOver: (index: number) => handOver(d, index),
    /** The page wrote slot `index`'s body: one the driver holds is the module's from now on, a static
     *  one is given to the driver again. */
    touched: (index: number) => void (handOver(d, index) || statics.touched(index)),
    /** A compiled tile's body is in the module, in slot `index`; or moved there with its model. */
    tileIn: tiles.joined,
    tileMoved: tiles.moved,
    /** The worker built the tree of a tile. */
    tileBuilt(answer: TreeAnswer) {
      tiles.answered(answer)
      c.invalidate()
    },
    /** The page moved or hid slot `index`'s mesh, which stands at `position` turned by `quaternion`:
     *  whether the driver held its body, now the module's, there — or where it flew, where the page only
     *  hid it, its mesh at the pose it started at. */
    moved(index: number, position: ArrayLike<number>, quaternion: ArrayLike<number>) {
      const one = flying.get(index)
      if (!one) return (statics.touched(index), false)
      const at = [...Array.from(position), ...Array.from(quaternion)]
      return handOver(d, index, sameValues(at, one.start) ? undefined : at)
    },
    /** The frame's debris (`fly`), drawn through `next`, the engine's composition. */
    frame(next: ParentsOnGpu | undefined, owed: number) {
      follow(d, next)
      const driver = flight.driver()
      if (!driver || !next) return false
      const more = settleWorld(d)
      flight.see(c.view.sent)
      return (flying.size > 0 && fly(d, driver, next, owed)) || more
    },
    /** The session ends, its bodies gone already. */
    dispose: () => flight.dispose(),
  }
}

export type SessionDebris = ReturnType<typeof createSessionDebris>
