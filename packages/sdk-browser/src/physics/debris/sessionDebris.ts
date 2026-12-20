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
import { reachOf, worldPoseOf } from '../bodies/bodyFrame.ts'
import { placeInWorld, poseQuietly } from '../nodePose.ts'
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

/** A body the driver holds: its row, what it was made of, its mesh's own pose as it was launched
 *  (`own`, 7 numbers), how it was launched (`debrisReach.ts`), and whether a look found it with no row
 *  already. */
type Flying = FlyingLink & {
  shape: MadeBody['shape']
  scale: MadeBody['pose']['scale']
  own: readonly number[]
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

/** A mesh's own pose as 7 numbers. */
const ownPose = ({ position, quaternion }: Bodied) => [...position.elements, ...quaternion.elements]

/** Whether `mesh` stands in the world where `pose` (7 numbers) says, but for the rounding of a change of
 *  parent. */
function standsAt(mesh: Bodied, pose: readonly number[]) {
  const { position, quaternion } = worldPoseOf(mesh),
    far = Math.max(1, Math.abs(pose[0]), Math.abs(pose[1]), Math.abs(pose[2])),
    alike = quaternion.reduce((sum, v, k) => sum + v * pose[3 + k], 0)
  return position.every((v, k) => Math.abs(v - pose[k]) < 1e-5 * far) && Math.abs(alike) > 1 - 1e-6
}

/** Slot `index`'s body out of the driver, its mesh where the driver last knew it, but for the place or
 *  the turn the page wrote since it flies; how the driver left it. */
function land(d: Debris, index: number, one: Flying, driver: DebrisDriver) {
  const { c, parents, flying } = d,
    { mesh, own } = one
  const state = driver.state(index),
    now = ownPose(mesh),
    /** The page's numbers from `from` to `to` where it changed them, else the driver's. */
    kept = (from: number, to: number, flown: readonly number[]) =>
      sameValues(now.slice(from, to), own.slice(from, to)) ? flown : now.slice(from, to),
    pose = [...kept(0, 3, state.position), ...kept(3, 7, state.rotation)]
  flying.delete(index)
  d.drawn = undefined
  driver.remove(index)
  unlinkRow(parents, one)
  if (!flying.size) parents?.move([], null)
  // One the page moved under another node is no body's to draw.
  const drawn = mesh._link && (mesh.parent === c.root || sameValues(now, own))
  c.poses.land(index, c.bodies, drawn ? pose : null, [...state.linear, ...state.angular])
  if (drawn) return state
  // `attach` leaves a mesh where it reads it in the world, which as it flies is where it started.
  if (mesh.parent && mesh.parent !== c.root && !sameValues(now, own) && standsAt(mesh, own))
    placeInWorld(mesh, state.position, state.rotation, one.scale)
  else poseQuietly(mesh, pose, pose.slice(3))
  // The world alone hears of it: the physics would move a body the module does not hold yet.
  mesh._link?.posed([mesh])
  return state
}

/** Slot `index`'s body made in the module where its mesh now stands in the world (`land`), moving as it
 *  moved; whether the driver held it. */
function handOver(d: Debris, index: number) {
  const one = d.flying.get(index),
    driver = d.flight.driver()
  if (!one || !driver) return false
  const { linear, angular } = land(d, index, one, driver),
    pose = { ...worldPoseOf(one.mesh), scale: one.scale }
  d.c.bodies.intoModule(index, { pose, shape: one.shape, asleep: false }, linear, angular)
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
  for (const [index, one] of d.flying)
    // A child the page gave it follows its mesh, which stands where it started.
    if (one.mesh.children.length || !linkRow(root, parents, one)) handOver(d, index)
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
    own: ownPose(mesh),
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
    /** The page moved or hid slot `index`'s mesh, or moved the scene: whether the driver held its body,
     *  now the module's. */
    moved: (index: number) => handOver(d, index) || (statics.touched(index), false),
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
