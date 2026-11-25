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
import {
  normalizeQuaternion,
  slerpArc,
  slerpOnArc,
} from '../../../../math/src/quaternion/quaternion.ts'
import { distanceVector3 } from '../../../../math/src/vector/vector.ts'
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
 *  its pose before its last frame's (`was`, `wasTurn`) and that one (`now`, `turn`), views of one
 *  array (`poses`); the frame whose time that pose stands at (`moved`), and whether it was written
 *  after that frame's commands went (`late`); the simulated seconds from the pose before to it
 *  (`span`, 0 unknown), and the lead its body was set on its node at as its move began (`lag`,
 *  `driveAlong`); what that move covered, m, and the arc of its turn, rad (`slerpArc`), measured
 *  as its body was driven along it (`covered`, `swept`, NaN till then); the speed of the move
 *  before it and the rate of that one's arc (`speed`, m/s, `spin`, rad/s, 0 over no known
 *  seconds), and what each gained per second of it on the move before (`speedGain`, `spinGain`,
 *  `passMove`); that body's generation, and whether the frames' commands drive it (`listed`). */
type FollowedNode = {
  slot: number
  poses: Float64Array
  was: Float64Array
  wasTurn: Float64Array
  now: Float64Array
  turn: Float64Array
  moved: number
  late: boolean
  span: number
  lag: number
  covered: number
  swept: number
  speed: number
  spin: number
  speedGain: number
  spinGain: number
  generation: number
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
    ...{ moved: -1, late: false, span: 0, lag: 0, generation: -1, listed: false },
    ...{ covered: NaN, swept: NaN, speed: 0, spin: 0, speedGain: 0, spinGain: 0 },
  }
}

/** Where a move carried on from its node's last pose sends its body, its place then its turn, and
 *  that move's arc (`slerpArc`): scratch every world shares, written and read at once. */
const alongPlace = new Float64Array(3),
  alongTurn = new Float64Array(4),
  alongArc = new Float64Array(3)

/** The share of its node's last move a body is driven along, `u` of that move past its last pose
 *  (below 0, short of it): `1 + u` between the move's two poses; out of them, `u` scaled by the
 *  share of that move's speed its node held before it — `held`, what that speed covers over the
 *  move, of `moved`, what the move covered —, all of it unless the move went faster. */
function carried(u: number, held: number, moved: number) {
  if (u <= 0 && u >= -1) return 1 + u
  const k = moved > held ? held / moved : 1
  return u > 0 ? 1 + u * k : (1 + u) * k
}

/** What `span` seconds cover at `rate`, the rate of a node's move before its last, gaining on as
 *  that move gained (`gain` per second), never less. */
const heldOver = (rate: number, gain: number, span: number) =>
  Math.max(rate, rate + gain * span) * span

/** `node`'s body driven where its node's move carries it `lead` simulated seconds past its last
 *  pose, less the lead it was set on its node at (`lag`): on the line through its two places, on
 *  the arc through its two turns, short of the last or past it, out of the move only as fast as
 *  its node went before (`carried`) — a node set far in one frame brings its body onto it, never
 *  past it. A move of no known seconds — its first, or one over a frame that simulated none —
 *  goes onto its node, its lead the lag. */
function driveAlong(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  node: FollowedNode,
  lead: number,
) {
  const span = node.span
  if (!(span > 0)) node.lag = lead
  const ahead = lead - node.lag
  if (ahead === 0) writer.moveKinematic(node.slot, node.now, node.turn)
  else {
    const u = ahead / span
    node.covered = distanceVector3(node.now, node.was)
    node.swept = slerpArc(alongArc, 0, node.wasTurn, 0, node.turn, 0)[1]
    const along = carried(u, heldOver(node.speed, node.speedGain, span), node.covered),
      turning = carried(u, heldOver(node.spin, node.spinGain, span), node.swept)
    for (let k = 0; k < 3; k++) alongPlace[k] = lerp(node.was[k], node.now[k], along)
    slerpOnArc(alongTurn, 0, node.wasTurn, 0, node.turn, 0, turning, alongArc, 0)
    normalizeQuaternion(alongTurn)
    writer.moveKinematic(node.slot, alongPlace, alongTurn)
  }
}

/** `node`'s last move made the move before its next (`framePose`): its speed and its arc's rate
 *  over its seconds (0 over none known), as measured when its body was driven along it or else
 *  now, and what each gained per second of it on the move before. */
function passMove(node: FollowedNode) {
  const span = node.span
  if (!(span > 0)) {
    node.speed = 0
    node.spin = 0
    node.speedGain = 0
    node.spinGain = 0
    return
  }
  const covered = node.covered >= 0 ? node.covered : distanceVector3(node.now, node.was)
  const swept =
    node.swept >= 0 ? node.swept : slerpArc(alongArc, 0, node.wasTurn, 0, node.turn, 0)[1]
  node.speedGain = (covered / span - node.speed) / span
  node.spinGain = (swept / span - node.spin) / span
  node.speed = covered / span
  node.spin = swept / span
}

/** `node` written for the body of generation `body` in its slot, in frame `frame` simulating
 *  `seconds`: its first pose of the frame makes its last the one before (`passMove`), `seconds`
 *  back when the frame before wrote it for that body, still driven — else at no known time
 *  (`span`, 0). */
function framePose(node: FollowedNode, body: number, frame: number, seconds: number) {
  const renewed = node.generation !== body
  if (!renewed && node.moved === frame) return
  passMove(node)
  node.span = !renewed && node.listed && node.moved === frame - 1 ? seconds : 0
  node.poses.copyWithin(0, POSE)
  node.generation = body
  node.moved = frame
}

/** Whether `node`'s last pose reaches the commands of frame `frame`: written in it before they
 *  go, or after the frame before's went. */
const reaches = (node: FollowedNode, frame: number) => node.moved + (node.late ? 1 : 0) === frame

/**
 * THE ONE RULE A KINEMATIC BODY FOLLOWS ITS NODE BY, decided as each frame's commands go
 * (`settle`), whenever the page wrote the node. A pose written in a frame stands at its time —
 * written before its commands go (an animation, the controller) or after them (the page's frame
 * functions, `onFrame`) —, its move from the pose of the frame before made over that frame's
 * simulated seconds (`advanced` of `../step/stepClock.ts`). Its steps taken, the simulation trails
 * the frame's time by what they leave owed (`left`): it stands that far short of a pose written
 * before the commands go, the frame's seconds less that past one written after the frame
 * before's went. Its body is driven over the frame's steps (`moveKinematic`) where its node's move
 * carries it by that lead, less the one it was set on its node at as its move began
 * (`driveAlong`): it never catches up, and a node moving at a steady rate moves its body at that
 * rate at every step, whatever the frames' lengths and the moment the page writes it; a frame of
 * no step leaves it where it was. Out of what its node's last move covered, its body goes only as
 * fast as its node went before (`carried`): a node set far in one frame brings its body onto it,
 * never past it. A move with no pose of the frame before — its first, one after a frame that did
 * not write its node — or of no simulated seconds goes onto its node, the move after it no further
 * than its node's two poses. A body whose node a frame left unwritten is driven onto it once and
 * let go: a node that stops leaves its body still on it, and a body at rest costs nothing. Until a
 * frame tells them its time, and while the page's per-step hooks are held, moves go onto their
 * nodes as written, each on its step (`frame`).
 */
function createKinematicMoves(
  writer: Pick<CommandWriter, 'moveKinematic'>,
  generation: Uint8Array,
) {
  /** By slot, the node of each kinematic body a frame moved, made once a slot (`followedNode`). */
  const followed: (FollowedNode | undefined)[] = []
  /** The nodes whose bodies the frames' commands drive, each listed once. */
  const driven: FollowedNode[] = []
  /** The frames begun (`frame`), whether this one's commands went (`settle`), its simulated
   *  seconds and what its steps leave owed of them, and whether its moves wait for the commands. */
  let frames = 0,
    sent = false,
    advanced = 0,
    owed = 0,
    timed = false
  return {
    /** A frame begins, simulating `seconds`, its steps leaving `left` owed (`advanced`, `left` of
     *  the clock); `held`, the page's per-step hooks held: its moves are written at once. */
    frame(seconds: number, left: number, held = false) {
      frames++
      sent = false
      advanced = seconds
      owed = left
      timed = !held
    },
    /** The kinematic body in slot `index`, its node now at `position` turned `quaternion`: driven
     *  after it as the frame's commands go (`settle`), or onto it at once while untimed. */
    move(index: number, position: ArrayLike<number>, quaternion: ArrayLike<number>) {
      const node = (followed[index] ??= followedNode(index))
      framePose(node, generation[index], frames, advanced)
      for (let k = 0; k < 3; k++) node.now[k] = position[k]
      for (let k = 0; k < 4; k++) node.turn[k] = quaternion[k]
      node.covered = NaN
      node.swept = NaN
      node.late = sent
      if (!timed) writer.moveKinematic(index, position, quaternion)
      else if (!node.listed) {
        node.listed = true
        driven.push(node)
      }
    },
    /** The frame's commands go: each body whose node's pose reaches them driven after it, kept;
     *  any other — all while untimed — driven onto its node and let go, or, taken out, let go. */
    settle() {
      sent = true
      let kept = 0
      for (let i = 0; i < driven.length; i++) {
        const node = driven[i],
          present = node.generation === generation[node.slot]
        if (present && timed && reaches(node, frames)) {
          driveAlong(writer, node, (node.late ? advanced : 0) - owed)
          driven[kept++] = node
          continue
        }
        node.listed = false
        if (present) writer.moveKinematic(node.slot, node.now, node.turn)
      }
      driven.length = kept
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
