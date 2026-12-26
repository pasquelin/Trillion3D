import {
  BODY_INDEX,
  engineId,
  FLAG,
  GENERATION_SHIFT,
  MOTION,
} from '../../../../sdk-core/src/physics/layout.ts'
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
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { hangsUnder } from '../../../../sdk-core/src/world/object/hangsUnder.ts'
import { extentOf, reachOf, worldPoseOf } from './bodyFrame.ts'
import { centreOf } from './shapeCentre.ts'
import { assertDirectChild, hasBody, misplaced, type Bodied } from './bodied.ts'
import { addSoftBody } from '../soft/softBodies.ts'
import { createBodyLedger } from './bodyLedger.ts'
import type { Pace } from '../step/stepClock.ts'
import { createBodySlots, type SlotOwner } from './bodySlots.ts'
import { createKinematicMoves } from './kinematicMoves.ts'
import { leaveOf, type Left, type Touching } from '../contacts/contacts.ts'
import type { SessionDebris } from '../debris/sessionDebris.ts'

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

/** A rigid body as it is made: where, of which shape, and `asleep` where it starts so
 *  (`startsAsleep`). */
export type MadeBody = {
  pose: {
    readonly position: ArrayLike<number>
    readonly quaternion: ArrayLike<number>
    readonly scale: Readonly<XYZLike>
  }
  shape: ReturnType<typeof resolveShape>
  asleep: boolean
}

/** What a rigid body is made from: its physics, and what its mesh gives it. */
type Matter = Pick<Bodied, 'physics' | 'visible' | 'material'>

/** The GPU debris of the session (`../debris/sessionDebris.ts`), which hold some bodies in place of
 *  the module; none in a world that asked for none (`WorldPhysicsOptions.gpuDebris`). */
type OnGpu = { debris: SessionDebris | null }

/** The command that adds `mesh`'s rigid body in slot `id`, as `made` says, answering by `filter`. */
function addCommand(mesh: Matter, id: number, type: PhysicsType, made: MadeBody, filter: number) {
  const { pose, shape, asleep } = made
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

/** Sends `mesh`'s rigid body to the module, in slot `id`, as `made` says: its filter, then itself. */
function addRigid(writer: CommandWriter, mesh: Matter, id: number, made: MadeBody) {
  const p = mesh.physics,
    type = p.type as PhysicsType // not a soft one: `addSoftBody` makes those
  const filter = writer.filter(
    bodyCollision({
      ...{ type, sensor: p.sensor },
      decorative: p.decorative,
      collision: p.collision,
    }),
    type === 'static',
  )
  writer.add(addCommand(mesh, id, type, made, filter))
}

/** A slot, its body as it is made, and the velocities it moves at. */
type Sent = [index: number, made: MadeBody, linear: number[], angular: number[]]

/** Slot `index`'s body, held so far by the GPU debris, made in the module as `made` says, moving at
 *  `linear` and `angular`: as the physics it was made with stands, whatever its mesh holds since. */
function intoModule(
  writer: CommandWriter,
  slots: BodySlots,
  ...[index, made, linear, angular]: Sent
) {
  const mesh = slots.meshes[index],
    physics = slots.physicsAt(index)
  if (!mesh || !physics) return
  const { visible, material } = mesh,
    matter = { physics, visible, material } as Matter
  addRigid(writer, matter, engineId(index, slots.generation[index]), made)
  writer.velocity(index, linear)
  writer.angularVelocity(index, angular)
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
  gpu: OnGpu
} & ReturnType<typeof bodyContacts>

/** How a slot's body is released and removed: a mesh's body released queues `leave` of each pair
 *  it has open for the handlers of the `physics` it was made with — whatever the mesh holds
 *  since —, told after the walk or the page's write that let it go (`leaveOf`, `tellLeft`): the
 *  module's own leaves name its engine id, which names no mesh once released. */
function createBodyRelease(writer: CommandWriter, parts: ClaimParts) {
  const { slots, ledger, softMaps, gpu } = parts
  const { count } = ledger
  /** A slot's body removed — `made`, it reached the module; `wakes`, it leaves the world for good
   *  and what rested on it is woken —, and the slot freed for the next. */
  const release = (index: number, made = true, wakes = false) => {
    const p = slots.physicsAt(index)
    if (p) leaveOf(p, parts)
    // The module never held one the GPU debris did.
    if (made && !gpu.debris?.left(index)) writer.remove(index, wakes)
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
  kinematic: Pick<ReturnType<typeof createKinematicMoves>, 'taken'>,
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
   *  otherwise, whatever the slot's last body was, and moving as its physics holds (`launches`), the
   *  module told so but of one the GPU debris hold (`onGpu`). */
  const hold = (mesh: Bodied, index: number, onGpu = false) => {
    const p = mesh.physics
    if (p.decorative) count.decorative++
    state.asleep[index] = startsAsleep(p) ? 1 : 0
    made.add(p)
    p._attach(host, index, state)
    if (onGpu || !launches(p)) return
    writer.velocity(index, p.velocity.elements)
    writer.angularVelocity(index, p.angularVelocity.elements)
    // An impulse pushed before it was made adds to them (`holdPush`).
    const pushed = takeHeldPush(p)
    if (pushed) writer.impulse(index, pushed)
  }
  /** A slot held by `owner`, its engine id: `bytes` of collision, `softVertices` counted too. A
   *  body no tile holds makes room for itself from the farthest tiles, once all else fits
   *  (`admit`, `makeRoom`). Its velocity is zero until a step or a move writes it: never the one
   *  the slot's last body left, which a body asleep or at rest is never sent, nor one a kinematic
   *  move reads from that body's pose (`kinematic.taken`) — a kinematic one's of its shape's
   *  centre of mass `centre` (`centreOf`). */
  const claim = (
    bytes: number,
    softVertices: number,
    owner: SlotOwner,
    centre?: ArrayLike<number>,
  ) => {
    ledger.admit(owner, bytes, softVertices)
    if (!('tile' in owner)) ledger.makeRoom(bytes)
    const id = slots.take(owner),
      slot = id & BODY_INDEX
    state.velocity.fill(0, slot * 6, slot * 6 + 6)
    kinematic.taken(slot, centre)
    count.bodies++
    ledger.hold(slot, bytes, softVertices)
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
    gpu: OnGpu
  },
) {
  const { ledger, softMaps, claims, gpu } = parts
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
    // A moving body's reach, the tiles a dynamic one loads around, and its box, the grass it bends.
    if (p.type !== 'static') {
      owner.reach = reachOf(shape)
      owner.extent = extentOf(shape)
    }
    const type = p.type // not a soft one: it returned above
    const centre = type === 'kinematic' ? centreOf(shape) : undefined
    const id = claim(shape.triangles * TRIANGLE_BYTES, 0, owner, centre),
      index = id & BODY_INDEX
    const made = { pose, shape, asleep: claims.startsAsleep(p) }
    const onGpu = gpu.debris?.take(mesh, index, made) ?? false
    if (!onGpu) addRigid(writer, mesh, id, made)
    hold(mesh, index, onGpu)
  }
}

/** The body in slot `index`, placed off the scale it was made at, made again at its new one:
 *  a soft one before it leaves (its REMOVE after), going on from it, its simulation carried and
 *  scaled (`softPlacement.h`); any other after, its slot given back first, so a rescale needs
 *  none past the budget. Throws, the old body out, when the new one is refused. */
function remakeBody(
  gpu: OnGpu,
  slots: BodySlots,
  count: BodyLedger['count'],
  index: number,
  release: (index: number) => void,
  add: (mesh: Bodied, carries?: number) => void,
) {
  gpu.debris?.handOver(index)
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
 * Brings the bodies in line with the scene, once per frame that changed it: a body whose mesh left
 * the scene, whose `physics` was replaced, whose shape or matter changed (`stale`) or that stands
 * where none may (`misplaced`) is removed; a mesh under the scene with physics and no body gets
 * one. Which meshes are read: every one of the scene where `arrived` is none — a session's first
 * reconcile —, else those refused before, the stale ones and those that came into the scene since
 * (`arrived`), never by a walk of the scene. A request past a budget is refused and handed to
 * `refused`, the other bodies proceed; it is tried again at each reconcile while it stands in the
 * scene (`waiting`).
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
    if (!mesh) continue
    const kept = mesh._link && mesh.physics === physicsAt(i) && !stale.has(mesh)
    if (!kept || misplaced(mesh, root)) edit.removeAt(i, true)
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

/** What a world's bodies are made of (`createPhysicsBodies`): their slots, what they count against
 *  the budget (`bodyLedger.ts`), each soft body's vertex map, their pairs, their kinematic moves,
 *  their claims and their adder. */
function bodyParts(
  writer: CommandWriter,
  budget: Readonly<PhysicsBudget>,
  host: PhysicsHost,
  root: Object3D,
  state: NonNullable<ObjectPhysics['_state']>,
  pace: Pace,
  capsule: Capsule,
) {
  const slots = createBodySlots(budget.bodies)
  /** What the bodies count against the budget (`bodyLedger.ts`); a soft body's vertex map. */
  const ledger = createBodyLedger(budget)
  const softMaps: (Uint32Array | null)[] = []
  const contacts = bodyContacts(slots, capsule)
  const kinematic = createKinematicMoves(writer, slots.generation, state)
  const gpu: OnGpu = { debris: null }
  const claimParts = { slots, ledger, softMaps, gpu, ...contacts }
  const claims = createBodyClaims(writer, claimParts, host, state, kinematic)
  const add = createBodyAdder(writer, root, pace, { ledger, softMaps, claims, gpu })
  return { slots, ledger, softMaps, contacts, kinematic, claims, add, gpu }
}

/** The body in slot `index` of `slots` taken out (`removeAt`) and kept in `retired`, asleep
 *  decorative or refused, until its `physics` is set again. */
function retireBody(
  slots: ReturnType<typeof createBodySlots>,
  removeAt: (index: number) => void,
  retired: WeakSet<Bodied['physics']>,
  index: number,
) {
  const p = slots.physicsAt(index)
  removeAt(index)
  if (p) retired.add(p)
}

/** The kinematic bodies of `slots` the module added, by engine id (`ids`), their velocity read at
 *  the centre of mass it built each on from then on (`centres`, three numbers a body); a body gone
 *  from its slot since passed over. */
function centredBodies(
  slots: ReturnType<typeof createBodySlots>,
  kinematic: ReturnType<typeof createKinematicMoves>,
  ids: readonly number[],
  centres: readonly number[],
) {
  for (let i = 0; i < ids.length; i++) {
    const slot = ids[i] & BODY_INDEX
    if (slots.generation[slot] === ids[i] >>> GENERATION_SHIFT)
      kinematic.centred(slot, centres.slice(3 * i, 3 * i + 3))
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
  const parts = bodyParts(writer, budget, host, root, state, pace, capsule)
  const { slots, ledger, softMaps, contacts, kinematic, claims, add, gpu } = parts
  const { claim, release, removeAt } = claims
  const edit = { removeAt, add }
  return {
    meshes: slots.meshes,
    /** By slot: compiled nodes moved (`createBodySlots`), last steps (`state`), kinematic moves. */
    nested: slots.nested,
    state,
    kinematic,
    generation: slots.generation,
    /** What the bodies, and the shapes they share, count against the budget. */
    ledger,
    count: ledger.count,
    ...{ add, removeAt, gpu },
    intoModule: (...sent: Sent) => intoModule(writer, slots, ...sent),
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
    remake: (index: number) => remakeBody(gpu, slots, ledger.count, index, release, add),
    /** A body asleep decorative or refused: out of the simulation and budget until its `physics`
     *  is set again. */
    retire: (index: number) => retireBody(slots, removeAt, retired, index),
    /** The bodies in line with the scene (`createBodyReconcile`). */
    reconcile: createBodyReconcile(root, slots, retired, edit),
    /** The kinematic bodies the module added, by engine id (`ids`), and the centre of mass of the
     *  shape it built each on, three numbers a body (`centres`): what each one's velocity is read
     *  at from then on (`kinematic.centred`), in place of the page's estimate (`centreOf`). A
     *  body gone from its slot since is passed over. */
    centred: (ids: readonly number[], centres: readonly number[]) =>
      centredBodies(slots, kinematic, ids, centres),
    /** Every body the world holds, removed (physics turned off or the world disposed). */
    clear() {
      for (let i = 0; i < slots.meshes.length; i++) removeAt(i)
    },
  }
}
