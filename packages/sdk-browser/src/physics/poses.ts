import {
  ASLEEP_BIT,
  BODY_INDEX,
  GENERATION_SHIFT,
  GENERATIONS,
  POSE_WORDS,
} from '../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { slerpArc } from '../../../math/src/quaternion/quaternion.ts'
import { sameRange } from '../../../math/src/matrix/matrixElements.ts'
import type { ObjectPhysics } from '../../../sdk-core/src/physics/objectPhysics.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { Bodied } from './bodies/bodied.ts'
import type { NodeMove } from './cooked/cookedBodies.ts'
import { extrapolateAll, interpolateAll, landAll } from './drawnPoses.ts'
import { createPosePlacer } from './placer.ts'
import { beforesAt, keptBefore } from './protocol.ts'
import { createTwoSteps, FROM } from './step/twoSteps.ts'
import type { Pace } from './step/stepClock.ts'

/** The bodies a tick's records name, by slot: meshes, moved compiled nodes, generations, and the
 *  physics each mesh's body was made with (`slots.physicsAt`), whatever the mesh holds since. */
export interface PosedBodies {
  readonly meshes: readonly (Bodied | null)[]
  readonly nested: ReadonlyMap<number, NodeMove>
  readonly generation: Uint8Array
  readonly slots: { physicsAt(index: number): ObjectPhysics | null }
  retire(index: number): void
}

/** The bodies' state as a step left them, by slot (`ObjectPhysics._state`): asleep, the velocities,
 *  and the tick that last wrote each. */
const bodyStates = (maxBodies: number) => ({
  asleep: new Uint8Array(maxBodies),
  velocity: new Float32Array(maxBodies * 6),
  stamp: new Uint32Array(maxBodies),
})
type BodyStates = ReturnType<typeof bodyStates>

/** Copies the 7 numbers of a pose (`x, y, z`, then the turn) from `src` at `s` into `into` at `o`. */
function copyPose(into: Float32Array, o: number, src: ArrayLike<number>, s: number) {
  for (let k = 0; k < 7; k++) into[o + k] = src[s + k]
}

/** The slots' two states and arcs, the last step's state, the slots on their way and the placer
 *  that writes the drawn poses (`createPhysicsPoses`). */
function createPoseStore(maxBodies: number, root: Object3D, pace: Pace) {
  /** Each slot's state a step before the newest, and its newest (7 numbers a slot), and the arc
   *  between their turns (`slerpArc`, 3 a slot). */
  const from = new Float32Array(maxBodies * 7),
    to = new Float32Array(maxBodies * 7),
    arcs = new Float64Array(maxBodies * 3)
  /** The bodies' last step: what a body late is drawn moved on by (`extrapolateAll`). */
  const newest = bodyStates(maxBodies)
  /** What a body's `physics.velocity` and `asleep` read (`ObjectPhysics._state`): the newest step's
   *  arrays, or, while the page's per-step hooks lag the reads, arrays of their own (`lag`). */
  const state: BodyStates = { ...newest }
  const { velocity } = newest
  /** The slots on their way, and the tick that last wrote each (`state.stamp`). */
  const steps2 = createTwoSteps(maxBodies)
  const placer = createPosePlacer(maxBodies, root)
  const { position, quaternion } = placer
  /** Copies the pose slot `index` is drawn at into `into`, 7 numbers a slot. */
  const drawnInto = (into: Float32Array, index: number) => {
    copyPose(into, index * 7, position, index * 3)
    for (let k = 0; k < 4; k++) into[index * 7 + 3 + k] = quaternion[index * 4 + k]
  }
  return {
    ...{ from, to, arcs, newest, state, steps2, placer, drawnInto, tick: 0 },
    /** The arrays the reads lag in, made as they first do. */
    lagged: null as BodyStates | null,
    decorative: new Uint8Array(maxBodies),
    befores: beforesAt({ bodies: maxBodies }),
    /** Slot `index` holds where it is drawn now, until its body's next tick. */
    hold(index: number) {
      drawnInto(to, index)
      copyPose(from, index * 7, to, index * 7)
      slerpArc(arcs, index * 3, from, index * 7 + 3, to, index * 7 + 3)
    },
    /** The slots on their way drawn at `t` in one pass: between the two states; else on the newest,
     *  or moved on from it by its velocities while it is late. */
    drawAll(moving: Readonly<Int32Array>, count: number, t: number) {
      placer.begin()
      if (t < 1) interpolateAll(moving, count, from, to, arcs, t, position, quaternion)
      else if (t > 1)
        extrapolateAll(moving, count, to, velocity, (t - 1) * pace.fixedStep, position, quaternion)
      else landAll(moving, count, to, position, quaternion)
      placer.commit(moving, count)
      placer.end()
    },
  }
}
type PoseStore = ReturnType<typeof createPoseStore>

/** Whether the record at `at` holds exactly the pose `places` at `p` and `turns` at `q`: the
 *  pose a slot is drawn at, or its newest state. */
const posedAt = (
  places: ArrayLike<number>,
  p: number,
  turns: ArrayLike<number>,
  q: number,
  floats: Float32Array,
  at: number,
) => sameRange(places, floats, 3, p, at + 1) && sameRange(turns, floats, 4, q, at + 4)

/** A body new to its slot starts from its own pose, whatever the slot listed before it;
 *  decorative as the `physics` it was made with is — its mesh may hold none since, or another. */
function bindSlot(
  store: PoseStore,
  index: number,
  g: number,
  mesh: Bodied | null | undefined,
  made: NodeMove | undefined,
  physics: ObjectPhysics | null,
) {
  if (mesh) store.placer.bind(index, g, mesh)
  else if (made) store.placer.bindNode(index, g, made.node, made.scale)
  store.decorative[index] = physics?.decorative ? 1 : 0
}

/** The stamps of a state no tick wrote: each in turn, so that a body reads the state of its own
 *  landing though its slot's last one ended by one too. */
const NO_TICKS = [0xffffffff, 0xfffffffe]

/** A slot, the bodies it is among, its pose (7 numbers; none: its mesh is not drawn from here) and its
 *  velocities (6). */
type Landed = [
  index: number,
  bodies: PosedBodies,
  pose: ArrayLike<number> | null,
  velocity: ArrayLike<number>,
]

/** Slot `index`'s body, which no record of the module's places, drawn at `pose` at once, moving as
 *  `velocity` says: where the GPU debris let go of it. */
function landAt(store: PoseStore, ...[index, bodies, pose, velocity]: Landed) {
  const { state, placer } = store,
    g = bodies.generation[index]
  state.velocity.set(velocity, index * 6)
  // No tick is this one: the page reads the velocity anew, and the body's next record after it.
  state.stamp[index] = state.stamp[index] === NO_TICKS[0] ? NO_TICKS[1] : NO_TICKS[0]
  if (!pose) return
  placer.begin()
  if (placer.bound[index] !== g)
    bindSlot(store, index, g, bodies.meshes[index], undefined, bodies.slots.physicsAt(index))
  placer.place(index, pose, 0)
  placer.end()
}

/** The record's sleep, tick `tick` and velocities into the state `into`; whether it is asleep. */
function noteState(
  into: BodyStates,
  tick: number,
  floats: Float32Array,
  at: number,
  head: number,
  index: number,
) {
  const { velocity, asleep: sleeping, stamp } = into
  const asleep = (head & ASLEEP_BIT) !== 0,
    v = index * 6
  sleeping[index] = asleep ? 1 : 0
  stamp[index] = tick
  // An asleep body is not extrapolated.
  const moves = asleep ? 0 : 1
  for (let k = 0; k < 6; k++) velocity[v + k] = floats[at + 8 + k] * moves
  return asleep
}

/** While `on` — the page's per-step hooks held (`step/stepReads.ts`) —, what the bodies' physics
 *  reads (`state`) lags in arrays of its own, the newest's to begin with, moved on by `noteHeld`
 *  alone; off, it is the newest's again, taking what it held (a body made meanwhile is told asleep
 *  there alone). */
function lagStates(store: PoseStore, on: boolean) {
  const { state, newest } = store
  const into = on ? (store.lagged ??= bodyStates(newest.asleep.length)) : newest,
    from = on ? newest : state
  into.asleep.set(from.asleep)
  into.velocity.set(from.velocity)
  into.stamp.set(from.stamp)
  Object.assign(state, into)
}

/** `count` pose records of `words` (`floats` the same words) read into what the bodies' physics
 *  reads, stamped as a tick of their own, a record of a body that left its slot since
 *  (`generation`, its slots' now) skipped: a tick held for the hooks' delay. */
function noteHeld(
  store: PoseStore,
  words: Uint32Array,
  floats: Float32Array,
  count: number,
  generation: Uint8Array,
) {
  const tick = ++store.tick
  for (let r = 0; r < count; r++) {
    const at = r * POSE_WORDS,
      head = words[at],
      index = head & BODY_INDEX
    if (generation[index] === (head >>> GENERATION_SHIFT) % GENERATIONS)
      noteState(store.state, tick, floats, at, head, index)
  }
}

/** Slot `index`'s earlier state taken from where `earlier` says, its newest from the record
 *  at `at`, and the arc between their turns. */
function shiftStates(
  store: PoseStore,
  earlier: number,
  index: number,
  floats: Float32Array,
  at: number,
  before: number,
) {
  const { from, to, arcs } = store
  const o = index * 7
  if (earlier === FROM.newest) copyPose(from, o, floats, at + 1)
  else if (earlier === FROM.before) copyPose(from, o, floats, before + 1)
  else if (earlier === FROM.last) copyPose(from, o, to, o)
  else store.drawnInto(from, index)
  copyPose(to, o, floats, at + 1)
  slerpArc(arcs, index * 3, from, o + 3, to, o + 3)
}

/** The record at `at` of a tick: 1 when it moved a body from where it is drawn, else 0. */
function receiveRecord(
  store: PoseStore,
  words: Uint32Array,
  floats: Float32Array,
  at: number,
  bodies: PosedBodies,
  steps: number,
) {
  const { generation, meshes, nested } = bodies
  const { placer, steps2, to } = store
  const { bound, place, position, quaternion } = placer
  const head = words[at],
    index = head & BODY_INDEX,
    g = generation[index],
    mesh = meshes[index],
    made = mesh ? undefined : nested.get(index)
  // A body that left its slot, or a model's moving no node (`bodies/bodySlots.ts`), draws nothing.
  if (g !== (head >>> GENERATION_SHIFT) % GENERATIONS || !(mesh || made)) return 0
  const fresh = bound[index] !== g
  if (fresh) bindSlot(store, index, g, mesh, made, bodies.slots.physicsAt(index))
  const asleep = noteState(store.newest, store.tick, floats, at, head, index)
  if (asleep && store.decorative[index]) {
    place(index, floats, at + 1)
    // Its generation moves on: the next frame takes it off the moving list, and a body
    // that takes the slot before then is listed once, not twice.
    bodies.retire(index)
    return 1
  }
  // A listed body is on its way: its record is its next state, whatever it holds.
  if (!steps2.listed(index) && posedAt(position, index * 3, quaternion, index * 4, floats, at))
    return 0
  const o = index * 7,
    before = store.befores + at,
    same = steps === 0 && !fresh && posedAt(to, o, to, o + 3, floats, at),
    earlier = steps2.take(index, keptBefore(head, words[before]), fresh, same)
  if (earlier === FROM.kept) return 0
  shiftStates(store, earlier, index, floats, at, before)
  return 1
}

/**
 * The drawn poses of the moving bodies. A frame draws each body at the frame's time, the fraction
 * `t` of a step the session reads once for everything the physics draws (`along`), between its
 * two states (`step/twoSteps.ts`): the newest record a tick brought, and its state a step before — its
 * earlier pose in that tick (`step/tickResults.ts`), else its record before, else the pose it is drawn
 * at, at rest. Places are drawn on the line between the two, as a step moves a body, turns on the
 * arc between them, as a step turns it; the same frames draw the same poses, whenever the ticks
 * came. A time past the newest state — the worker is late — is drawn moved on from it by each
 * body's velocity (none asleep), a ceiling of catch-up steps at most, while the page waits for
 * that state: once it comes, the body is on its simulated trajectory again. Nothing is drawn once
 * there: a world whose bodies all sleep sends no tick.
 *
 * Every write is a flat one (`placer.ts`): the node's position, quaternion and transform tree,
 * and the world matrix straight into the row the renderer reads; no per-body listener runs.
 */
export function createPhysicsPoses(
  maxBodies: number,
  root: Object3D,
  pace: Pace = { fixedStep: PHYSICS_STEP },
) {
  const store = createPoseStore(maxBodies, root, pace)
  const { state, placer, steps2, hold, drawAll } = store
  const { bound, place } = placer
  /** The generations of the frame being drawn (`apply`): a slot whose body left, or went to
   *  another mesh, is no longer alive. One closure for every frame. */
  let generationNow: Uint8Array = new Uint8Array(0)
  const alive = (index: number) => bound[index] === generationNow[index]
  return {
    state,
    /** Every mesh keeps its own pose numbers again (the physics stops). */
    clear: placer.clear,
    /** The page moved `node`: a compiled node posed under it is drawn where it now stands. */
    follow: (node: Object3D) => placer.follow(node, hold),
    /**
     * A tick's pose records arrived, after `steps` fixed steps; returns how many moved a body from
     * where it is drawn (a pose sent again unchanged asks for no frame). A tick of no step —
     * commands run while paused, or before a query — moved its bodies in place: those it moved
     * are drawn there at once. A record of a body that left its slot is skipped. A decorative body
     * that fell asleep is placed at its last pose at once and retired, out of the simulation.
     * Typed arrays only, but for a mesh met for the first time in its slot.
     */
    receive(words: Uint32Array, records: number, bodies: PosedBodies, steps: number) {
      const { generation } = bodies
      const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
      let moved = 0
      store.tick++
      steps2.begin(steps)
      placer.begin()
      for (let r = 0; r < records; r++)
        moved += receiveRecord(store, words, floats, r * POSE_WORDS, bodies, steps)
      steps2.end((index) => {
        if (bound[index] === generation[index]) place(index, store.to, index * 7)
      })
      placer.end()
      return moved
    },
    /** Draws every moving body at `t` of its step (`along`), `waiting` while the page waits for
     *  the worker's next state; whether any is still on its way (and asks for the next frame). */
    apply({ generation }: PosedBodies, t: number, waiting: boolean) {
      // A slot whose body left, or went to another mesh, leaves the list: it waits for that
      // mesh's own record, which lists it again. The rest is drawn in one pass.
      generationNow = generation
      return steps2.apply(t, waiting, alive, drawAll)
    },
    /** `landAt`. */
    land: (...landed: Landed) => landAt(store, ...landed),
    /** What the bodies' physics reads lags while `on` (`lagStates`). */
    lag: (on: boolean) => lagStates(store, on),
    /** A held tick's pose records read into what the bodies' physics reads (`noteHeld`). */
    note: (words: Uint32Array, floats: Float32Array, count: number, generation: Uint8Array) =>
      noteHeld(store, words, floats, count, generation),
  }
}
