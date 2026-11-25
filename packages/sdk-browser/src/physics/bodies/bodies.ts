import { BODY_INDEX, engineId, FLAG, MOTION } from '../../../../sdk-core/src/physics/layout.ts'
import { bodyCollision } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type { PhysicsType } from '../../../../sdk-core/src/physics/options.ts'
import type { ObjectPhysics, PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { physicsMatterOf } from '../../../../sdk-core/src/physics/matter.ts'
import { isSoftType } from '../../../../sdk-core/src/physics/soft/soft.ts'
import { resolveShape } from '../../../../sdk-core/src/physics/shape.ts'
import { TRIANGLE_BYTES, type PhysicsBudget } from '../../../../sdk-core/src/physics/options.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { holdsPush, takeHeldPush } from '../../../../sdk-core/src/physics/pushes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { hangsUnder } from '../../../../sdk-core/src/world/object/hangsUnder.ts'
import { normalizeQuaternion, slerpQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { lerp } from '../../../../math/src/scalar/reals.ts'
import { reachOf, worldPoseOf } from './bodyFrame.ts'
import { assertDirectChild, hasBody, type Bodied } from './bodied.ts'
import { addSoftBody } from '../soft/softBodies.ts'
import { createBodyLedger } from './bodyLedger.ts'
import type { Pace } from '../step/stepClock.ts'
import { createBodySlots, type SlotOwner } from './bodySlots.ts'
import { leaveOf, type Left, type Touching } from '../contacts/contacts.ts'

/** A body's flag bits as its settings ask; a hidden mesh's decorative body is out of view, its
 *  soft body sends no vertices (its rigid body moves for game code as any other). */
export const flagsOf = (mesh: Pick<Bodied, 'physics' | 'visible'>) =>
  physicsFlags(mesh.physics, mesh.visible)

/** `flagsOf` on a body's settings `p` and whether it is `visible`, no mesh made to ask it. */
export function physicsFlags(p: Bodied['physics'], visible: boolean) {
  return (
    (p.sensor ? FLAG.sensor : 0) |
    (p.decorative ? FLAG.decorative : 0) |
    (p.ccd ? FLAG.ccd : 0) |
    (p.listens ? FLAG.events : 0) |
    (visible ? 0 : FLAG.hidden)
  )
}

/** Whether `p`'s body is made moving: the velocities it holds — written before it was made, or its
 *  last step's when it is made again — not both zero. Sent as a write would be: a
 *  static or soft body takes none. */
const launches = (p: ObjectPhysics) =>
  p.velocity.lengthSq() > 0 || p.angularVelocity.lengthSq() > 0 || holdsPush(p)

type BodySlots = ReturnType<typeof createBodySlots>
type BodyLedger = ReturnType<typeof createBodyLedger>

/** The command that adds `mesh`'s rigid body in slot `id`, at `pose`, `asleep` where it starts so
 *  (`startsAsleep`). */
function addCommand(
  mesh: Bodied,
  id: number,
  type: PhysicsType,
  pose: ReturnType<typeof worldPoseOf>,
  shape: ReturnType<typeof resolveShape>,
  filter: number,
  asleep: boolean,
) {
  const p = mesh.physics
  const matter = physicsMatterOf(mesh.material)
  const { position, quaternion, scale } = pose
  const [x, y, z] = p.centerOfMassOffset
  return {
    ...{ id, motion: MOTION[type], filter, position, quaternion },
    flags: flagsOf(mesh) | (asleep ? FLAG.asleep : 0),
    ...{ shape: shape.shape, size: shape.size, mass: p.mass ?? 0, density: matter.density },
    ...{
      friction: p.friction ?? matter.friction,
      restitution: p.restitution ?? matter.restitution,
    },
    ...{
      gravityScale: p.gravityScale,
      damping: [p.damping.linear, p.damping.angular] as [number, number],
    },
    // The offset is the object's before its scale, as the shape's sizes: the body is at its scale.
    ...{ maxAngularVelocity: p.maxAngularVelocity, inertiaScale: p.inertiaScale },
    centerOfMassOffset: [x * scale.x, y * scale.y, z * scale.z] as [number, number, number],
    ...{ vertices: shape.vertices, indices: shape.indices, parts: shape.parts },
  }
}

/** The character's capsule, by its engine id, and the eye it carries (`SessionParts.touched`). */
type Capsule = { readonly id: number; readonly eye: Object3D | null }

/** The contact pairs open, by the `physics` each listening body was made with (`emitContacts`),
 *  whose handlers hear its events (`physicsOf`), the leaves of the bodies let go of waiting to be
 *  told (`tellLeft`), and what they are told an engine id is: the character's capsule the eye it
 *  carries, any other its slot's node. */
function bodyContacts(slots: BodySlots, capsule: Capsule) {
  const touching: Touching = new Map()
  const left: Left[] = []
  const objectOf = (id: number) => (id === capsule.id ? capsule.eye : slots.objectOf(id))
  return { touching, left, objectOf, physicsOf: slots.physicsOf }
}

/** What the claims read: the slots, what they count, the soft bodies' vertex maps, the contacts. */
type ClaimParts = {
  slots: BodySlots
  ledger: BodyLedger
  softMaps: (Uint32Array | null)[]
} & ReturnType<typeof bodyContacts>

/** How a slot's body is released and removed: a mesh's body released queues `leave` of each pair
 *  it has open for the handlers of the `physics` it was made with — whatever the mesh holds
 *  since —, told after the walk or the page's write that let it go (`leaveOf`, `tellLeft`): the
 *  module's own leaves name its engine id, which names no mesh once released. */
function createBodyRelease(writer: CommandWriter, parts: ClaimParts) {
  const { slots, ledger, softMaps } = parts
  const { count } = ledger
  /** A slot's body removed — `made`, it reached the module; `wakes`, it leaves the world for good
   *  and what rested on it is woken —, and the slot freed for the next. */
  const release = (index: number, made = true, wakes = false) => {
    const p = slots.physicsAt(index)
    if (p) leaveOf(p, parts)
    if (made) writer.remove(index, wakes)
    slots.release(index)
    count.bodies--
    ledger.give(index)
    softMaps[index] = null
  }
  /** The body of slot `index` taken out; `wakes`, for good — its mesh out of the scene or its
   *  `physics` changed —, where one retired or a world closing only leaves the simulation. */
  const removeAt = (index: number, wakes = false) => {
    const p = slots.physicsAt(index)
    if (!p) return
    release(index, true, wakes)
    if (p.decorative) count.decorative--
    p._detach()
  }
  return { release, removeAt }
}

/** How a slot is held, claimed against the budget, released and removed (`createBodyRelease`). */
function createBodyClaims(
  writer: CommandWriter,
  parts: ClaimParts,
  host: PhysicsHost,
  state: NonNullable<ObjectPhysics['_state']>,
) {
  const { slots, ledger } = parts
  const { count } = ledger
  /** The bodies made once in this simulation, by their physics. */
  const made = new WeakSet<Bodied['physics']>()
  /** Whether `p`'s body is made asleep: a dynamic one that asks it (`startAwake`) and holds no
   *  velocity (`launches`), at its first making alone — made again for a new scale, mass or parent,
   *  a body falling falls on. */
  const startsAsleep = (p: Bodied['physics']) =>
    p.type === 'dynamic' && !p.startAwake && !made.has(p) && !launches(p)
  /** A slot's body made: the mesh that holds it, asleep where it starts so (`startsAsleep`), awake
   *  otherwise, whatever the slot's last body was, and moving as its physics holds (`launches`). */
  const hold = (mesh: Bodied, index: number) => {
    const p = mesh.physics
    if (p.decorative) count.decorative++
    state.asleep[index] = startsAsleep(p) ? 1 : 0
    made.add(p)
    p._attach(host, index, state)
    if (!launches(p)) return
    writer.velocity(index, p.velocity.elements)
    writer.angularVelocity(index, p.angularVelocity.elements)
    // An impulse pushed before it was made adds to them (`holdPush`).
    const pushed = takeHeldPush(p)
    if (pushed) writer.impulse(index, pushed)
  }
  /** A slot held by `owner`, its engine id: `bytes` of collision, `softVertices` counted too. A
   *  body no tile holds makes room for itself from the farthest tiles, once all else fits
   *  (`admit`, `makeRoom`). */
  const claim = (bytes: number, softVertices: number, owner: SlotOwner) => {
    ledger.admit(owner, bytes, softVertices)
    if (!('tile' in owner)) ledger.makeRoom(bytes)
    const id = slots.take(owner)
    count.bodies++
    ledger.hold(id & BODY_INDEX, bytes, softVertices)
    return id
  }
  const { release, removeAt } = createBodyRelease(writer, parts)
  return { hold, startsAsleep, claim, release, removeAt }
}

/** Makes `mesh`'s body where the page puts it, at its world scale, recorded on its slot (the
 *  scale it is made at: `createNodeFollower`); a soft one going on from the one `carries` names. */
function createBodyAdder(
  writer: CommandWriter,
  root: Object3D,
  pace: Pace,
  parts: {
    ledger: BodyLedger
    softMaps: (Uint32Array | null)[]
    claims: ReturnType<typeof createBodyClaims>
  },
) {
  const { ledger, softMaps, claims } = parts
  const { claim, hold } = claims
  return (mesh: Bodied, carries?: number) => {
    const p = mesh.physics
    if (p._host) return
    assertDirectChild(mesh, root)
    const owner: SlotOwner = { mesh, physics: p }
    // Refused before its shape is built, no tile leaving for it yet.
    ledger.admit(owner, 0, 0)
    // The world pose as the transform tree composes it.
    const pose = worldPoseOf(mesh),
      size = pose.scale
    owner.scale = [size.x, size.y, size.z]
    if (isSoftType(p.type)) {
      const take = (bytes: number, vertices: number) => claim(bytes, vertices, owner)
      const flags = flagsOf(mesh)
      return hold(
        mesh,
        addSoftBody(writer, mesh, pose, size, take, softMaps, flags, pace.fixedStep, carries),
      )
    }
    const shape = resolveShape(mesh.geometry, size, p.type, p.shape, mesh.name)
    if (p.type === 'dynamic') owner.reach = reachOf(shape)
    const id = claim(shape.triangles * TRIANGLE_BYTES, 0, owner)
    const type = p.type // not a soft one: it returned above
    const filter = writer.filter(
      bodyCollision({
        ...{ type, sensor: p.sensor },
        decorative: p.decorative,
        collision: p.collision,
      }),
      type === 'static',
    )
    writer.add(addCommand(mesh, id, type, pose, shape, filter, claims.startsAsleep(p)))
    hold(mesh, id & BODY_INDEX)
  }
}

/** The body in slot `index`, placed off the scale it was made at, made again at its new one:
 *  a soft one before it leaves (its REMOVE after), going on from it, its simulation carried and
 *  scaled (`softPlacement.h`); any other after, its slot given back first, so a rescale needs
 *  none past the budget. Throws, the old body out, when the new one is refused. */
function remakeBody(
  slots: BodySlots,
  count: BodyLedger['count'],
  index: number,
  release: (index: number) => void,
  add: (mesh: Bodied, carries?: number) => void,
) {
  const p = slots.physicsAt(index),
    mesh = slots.meshes[index]
  if (!p || !mesh) return
  if (p.decorative) count.decorative--
  p._detach()
  if (!isSoftType(p.type)) return (release(index), add(mesh))
  try {
    add(mesh, engineId(index, slots.generation[index]))
  } finally {
    release(index)
  }
}

/**
 * Brings the bodies in line with the scene, once per frame that changed it: a body whose mesh
 * left the scene, whose `physics` was replaced or whose shape or matter changed (`stale`) is
 * removed; a mesh under the scene with physics and no body gets one. Which meshes are read: every
 * one of the scene where `arrived` is none — a session's first reconcile —, else those refused
 * before, the stale ones and those that came into the scene since (`arrived`), never by a walk of the scene. A request past a
 * budget is refused and handed to `refused`, the other bodies proceed; it is tried again at each
 * reconcile while it stands in the scene (`waiting`).
 */
function reconcileBodies(
  root: Object3D,
  slots: BodySlots,
  held: { retired: WeakSet<Bodied['physics']>; waiting: Set<Object3D> },
  edit: { removeAt: (index: number, wakes?: boolean) => void; add: (mesh: Bodied) => void },
  changed: { stale: ReadonlySet<Object3D>; arrived?: readonly Object3D[] },
  refused: (error: unknown) => void,
) {
  const { meshes, physicsAt } = slots
  const { retired, waiting } = held
  const { stale, arrived } = changed
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i]
    if (mesh && (!mesh._link || mesh.physics !== physicsAt(i) || stale.has(mesh)))
      edit.removeAt(i, true)
  }
  const add = (node: Object3D) => {
    // One that holds its body, asks none or was taken out waits for nothing.
    if (!hasBody(node) || node.physics._host || retired.has(node.physics))
      return void waiting.delete(node)
    try {
      edit.add(node)
      waiting.delete(node)
    } catch (error) {
      waiting.add(node)
      refused(error)
    }
  }
  if (!arrived) return root.traverse(add)
  for (const node of waiting)
    if (hangsUnder(node, root)) add(node)
    else waiting.delete(node)
  // One refused already in this reconcile is not tried again.
  for (const nodes of [stale, arrived])
    for (const node of nodes) if (!waiting.has(node) && hangsUnder(node, root)) add(node)
}

/** The bodies brought in line with the scene (`reconcileBodies`), the meshes in it whose body was
 *  refused waiting, tried again at each reconcile, as they came: `arrived`, the nodes that came
 *  into it since the last reconcile, none for a read of the whole scene. */
function createBodyReconcile(
  root: Object3D,
  slots: BodySlots,
  retired: WeakSet<Bodied['physics']>,
  edit: { removeAt: (index: number, wakes?: boolean) => void; add: (mesh: Bodied) => void },
) {
  const waiting = new Set<Object3D>()
  return (
    stale: ReadonlySet<Object3D>,
    refused: (error: unknown) => void,
    arrived?: readonly Object3D[],
  ) => reconcileBodies(root, slots, { retired, waiting }, edit, { stale, arrived }, refused)
}

/** Numbers of a pose: a place's three, then a turn's four. */
const POSE = 7

/** What the kinematic moves keep of the node of the body in slot `slot` (`createKinematicMoves`):
 *  its pose as the frame of its last move began (`was`, `wasTurn`) and since (`now`, `turn`),
 *  views of one array (`poses`); the frame that last moved it, the first one its body was moved
 *  in, and that body's generation; whether its last move left it short of its node, and whether
 *  it is listed so. */
type FollowedNode = {
  slot: number
  poses: Float64Array
  was: Float64Array
  wasTurn: Float64Array
  now: Float64Array
  turn: Float64Array
  moved: number
  since: number
  generation: number
  short: boolean
  listed: boolean
}

/** Slot `slot`'s `FollowedNode`, made the first time a kinematic body in it moves. */
function followedNode(slot: number): FollowedNode {
  const poses = new Float64Array(2 * POSE)
  return {
    slot,
    poses,
    was: poses.subarray(0, 3),
    wasTurn: poses.subarray(3, POSE),
    now: poses.subarray(POSE, POSE + 3),
    turn: poses.subarray(POSE + 3),
    ...{ moved: -1, since: -1, generation: -1, short: false, listed: false },
  }
}

/** Where a move short of its node sends its body, its place then its turn: scratch every world
 *  shares, written and sent at once. */
const shortPlace = new Float64Array(3),
  shortTurn = new Float64Array(4)

/** `node`'s body driven where its node stood `behind` of its move since the frame before back from
 *  where it stands now: on the line between its two places, on the shorter arc between its two
 *  turns. */
function driveBehind(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  node: FollowedNode,
  behind: number,
) {
  const along = 1 - behind
  for (let k = 0; k < 3; k++) shortPlace[k] = lerp(node.was[k], node.now[k], along)
  slerpQuaternion(shortTurn, node.wasTurn, 0, node.turn, 0, along)
  normalizeQuaternion(shortTurn)
  writer.moveKinematic(node.slot, shortPlace, shortTurn)
}

/**
 * THE ONE RULE A KINEMATIC BODY FOLLOWS ITS NODE BY. A node the page poses in a frame stands at
 * the frame's time, the simulation short of it by what the frame's steps leave owed: `behind` of
 * the frame's time (`../step/stepClock.ts`). Its body is driven over the frame's steps
 * (`moveKinematic`) to where its node stood at the simulation's time: back from where it stands
 * now along its move since the frame before by that share (`driveBehind`). A node moving at a
 * steady rate then moves its body at that rate at every step, whatever the frames' lengths. A
 * body's first move, and a move of a frame with none behind — one owing no step: the next that
 * owes one moves it on —, go onto the node. A body left short, its node not moved again, is driven
 * onto it with the next frame's commands (`settle`): a node that stops leaves its body still on
 * it. Nothing is kept for a body no frame moves; a move copies its node's pose and, short, blends.
 */
function createKinematicMoves(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  generation: Uint8Array,
) {
  /** By slot, the node of each kinematic body a frame moved, made once a slot (`followedNode`). */
  const followed: (FollowedNode | undefined)[] = []
  /** The nodes whose body a move left short of them, each listed once. */
  const short: FollowedNode[] = []
  /** The frames begun (`frame`), and this one's share behind. */
  let frames = 0,
    behind = 0
  return {
    /** A frame begins, `share` of its time ahead of the simulation (`behind` of the clock): none
     *  while each step's writes land on that step (the page's per-step hooks held). */
    frame(share: number) {
      frames++
      behind = share
    },
    /** The kinematic body in slot `index`, its node now at `position` turned `quaternion`, driven
     *  where that node stood at the simulation's time (the rule above). */
    move(index: number, position: ArrayLike<number>, quaternion: ArrayLike<number>) {
      const node = (followed[index] ??= followedNode(index))
      if (node.generation !== generation[index]) {
        node.generation = generation[index]
        node.since = frames
      }
      // Its first move of the frame: where it stood as the frame began is where it stood last.
      if (node.moved !== frames) node.poses.copyWithin(0, POSE)
      node.moved = frames
      for (let k = 0; k < 3; k++) node.now[k] = position[k]
      for (let k = 0; k < 4; k++) node.turn[k] = quaternion[k]
      node.short = behind > 0 && node.since !== frames
      if (!node.short) writer.moveKinematic(index, position, quaternion)
      else {
        driveBehind(writer, node, behind)
        if (!node.listed) short.push(node)
        node.listed = true
      }
    },
    /** The frame's moves written, before its commands go: each body an earlier frame left short
     *  of its node and this one did not move driven onto it; those this one left short kept. */
    settle() {
      let kept = 0
      for (let i = 0; i < short.length; i++) {
        const node = short[i]
        if (node.moved === frames && node.short) short[kept++] = node
        else {
          node.listed = false
          // A body taken out since — its slot emptied or another's — is moved no more.
          if (node.moved !== frames && node.generation === generation[node.slot])
            writer.moveKinematic(node.slot, node.now, node.turn)
        }
      }
      short.length = kept
    },
  }
}

/**
 * The bodies of a world, by slot: which mesh holds each, and what they count against the budget,
 * simulated in fixed steps of `pace.fixedStep` seconds, the step a soft body is made at read as it
 * is. `retired` holds the bodies taken out — asleep decorative or refused ones, their mesh left
 * where it came to rest — until their `physics` is set again: the world's, kept by the session
 * opened after. Adding and removing write commands; nothing reaches the worker before the frame's
 * flush. `capsule` is the character's, whose contacts name the eye it carries (none by default). A
 * kinematic body is driven after its node by the one rule (`createKinematicMoves`).
 */
export function createPhysicsBodies(
  writer: CommandWriter,
  budget: Readonly<PhysicsBudget>,
  host: PhysicsHost,
  root: Object3D,
  state: NonNullable<ObjectPhysics['_state']>,
  pace: Pace,
  retired = new WeakSet<Bodied['physics']>(),
  capsule: Capsule = { id: -1, eye: null },
) {
  const slots = createBodySlots(budget.bodies)
  /** What the bodies count against the budget (`bodyLedger.ts`); a soft body's vertex map. */
  const ledger = createBodyLedger(budget)
  const softMaps: (Uint32Array | null)[] = []
  const contacts = bodyContacts(slots, capsule)
  const claims = createBodyClaims(writer, { slots, ledger, softMaps, ...contacts }, host, state)
  const { claim, release, removeAt } = claims
  const add = createBodyAdder(writer, root, pace, { ledger, softMaps, claims })
  const edit = { removeAt, add }
  return {
    meshes: slots.meshes,
    /** By slot: compiled nodes moved (`createBodySlots`), last steps (`state`), kinematic moves. */
    ...{ nested: slots.nested, state, kinematic: createKinematicMoves(writer, slots.generation) },
    generation: slots.generation,
    /** What the bodies, and the shapes they share, count against the budget. */
    ledger,
    count: ledger.count,
    add,
    removeAt,
    /** The mesh an engine id names, or `null` once that body left its slot. */
    meshOf: slots.meshOf,
    /** Whether the body an engine id names moves, as the physics made it (`createBodySlots`). */
    moves: slots.moves,
    /** The pairs open, each body's queued to be left with it (`left`), and what names their sides
     *  (`bodyContacts`). */
    ...contacts,
    /** Who holds each slot, by engine id (`createBodySlots`). */
    slots,
    /** Each geometry vertex's simulated vertex, for the soft body in slot `index`. */
    softMap: (index: number) => softMaps[index] ?? null,
    /** A body no mesh holds (a cooked tile or soft body): its slot, then its removal. */
    claim,
    release,
    /** The body in slot `index` made again at its new scale (`remakeBody`). */
    remake: (index: number) => remakeBody(slots, ledger.count, index, release, add),
    /** A body asleep decorative or refused: out of the simulation and budget until its `physics`
     *  is set again. */
    retire(index: number) {
      const p = slots.physicsAt(index)
      removeAt(index)
      if (p) retired.add(p)
    },
    /** The bodies in line with the scene (`createBodyReconcile`). */
    reconcile: createBodyReconcile(root, slots, retired, edit),
    /** Every body the world holds, removed (physics turned off or the world disposed). */
    clear() {
      for (let i = 0; i < slots.meshes.length; i++) removeAt(i)
    },
  }
}
