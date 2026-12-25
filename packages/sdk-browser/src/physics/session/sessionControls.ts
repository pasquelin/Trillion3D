import { nothing } from '../../../../sdk-core/src/runtime/nothing.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { WaterSpec } from '../../../../sdk-core/src/fluids/buoyancy.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { hasBody } from '../bodies/bodied.ts'
import { createNodeFollower } from '../followNode.ts'
import type { AskQuery, SessionParts } from './sessionParts.ts'
import type { SessionDebris } from '../debris/sessionDebris.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { drawnBySoft } from '../soft/softVertices.ts'
import { leaveAll } from '../contacts/contacts.ts'
import { awaitCarry, carryOut } from './sessionCarry.ts'
import { wavesFrom } from '../water/water.ts'

/** Whether a body made is shaped by nothing of its mesh's but its matter: a static height field,
 *  whose samples are its own and whose density weighs nothing. */
const matterAlone = (body: ObjectPhysics) =>
  body.type === 'static' && body.shape?.type === 'heightField'

/** What a query posted as a copy hands over: nothing, one frozen list for every query — none made
 *  per sweep. */
const NO_TRANSFER = Object.freeze([]) as unknown as Transferable[]

/** What a query the session ended before answering is refused with: the physics it asked runs no
 *  more — turned off, or its worker let go unanswered as the session opened again (`awaitCarry`). */
const ended = () =>
  new EngineError(
    'PHYSICS_OFF',
    'The physics session this query asked ended before it answered: ask the running one again.',
  )

/** The query `query` posted to the worker as a `type` message, its hits given to `answer`; handed
 *  over (`transfer`: kept, the worker sent a copy), or copied, which leaves `query` to its owner.
 *  It reads the bodies of the last step the worker took and sends nothing else: the commands
 *  written since wait for the frame's flush, sent with the steps they are for, however many queries
 *  a frame asks. One the session ends before answering is told `refuse` instead, never left
 *  waiting — but for a session opened again in its place (`next`): one asked of the worker is
 *  answered by it as it hands its world on (`awaitCarry`), or, handed over, asked of the new
 *  session should that worker end unanswered; one still waiting for it, or asked after, is asked
 *  of the new session. */
function ask(
  c: SessionParts,
  type: 'cast' | 'overlap',
  query: Uint32Array,
  transfer: boolean,
  answer: (hits: Uint32Array) => void,
  // A refusal nobody waits on (`castTo`).
  refuse: (error: EngineError) => void = nothing,
) {
  if (c.s.ended) return askNext(c, ended(), type, query, transfer, answer, refuse)
  if (!c.s.ready) {
    const held = transfer ? query : query.slice()
    return void c.started.then(
      () => ask(c, type, held, transfer, answer, refuse),
      (error: EngineError) => askNext(c, error, type, held, transfer, answer, refuse),
    )
  }
  const id = ++c.s.asked
  // A query handed over stays whole here: its worker ending unanswered, it is asked again of the
  // session opened in its place, refused only when none runs (`askNext`).
  const again = transfer
    ? (error: EngineError) => askNext(c, error, type, query, transfer, answer, refuse)
    : refuse
  c.casts.set(id, { answer, refuse: again })
  c.worker.postMessage({ type, id, query }, NO_TRANSFER)
}

/** The scene queries a session answers against its last step, and what a body's id names. */
function sessionQueries(c: SessionParts) {
  const { s, bodies, tiles } = c
  return {
    /** Scene queries (`CAST_WORDS` each), answered against the last step: hits in order. */
    cast: (queries: Uint32Array) =>
      new Promise<Uint32Array>((resolve, reject) => ask(c, 'cast', queries, true, resolve, reject)),
    /** One scene query (`CAST_WORDS`) like `cast`, posted copied — the caller may write it again —
     *  and answered to `answer`, with no promise made: for the query asked again and again. */
    castTo: (query: Uint32Array, answer: (hits: Uint32Array) => void) =>
      ask(c, 'cast', query, false, answer),
    /** An overlap query (`OVERLAP_WORDS`), answered against the last step: the bodies it meets. */
    overlap: (query: Uint32Array) =>
      new Promise<Uint32Array>((resolve, reject) =>
        ask(c, 'overlap', query, true, resolve, reject),
      ),
    /** The world's revision: it moves when what a scene query tells could (`SessionState.revision`). */
    revision: () => s.revision,
    /** The node an engine id names (`SessionParts.objectOf`). */
    objectOf: c.objectOf,
    /** The ragdoll part an engine id names, `null` for any other body (`BodySlots.partOf`). */
    partOf: bodies.slots.partOf,
    /** The engine id of `node`'s body, the character's inner capsule for the camera it carries; -1
     *  while it is not simulated. */
    engineIdOf(node: Object3D) {
      const id = engineIdOf(bodies, node)
      return id < 0 && node === c.touched.eye && c.character.hear ? c.touched.id : id
    },
    /** The glTF material of a tile body's triangles, `-1` for any other body. */
    materialOf: tiles.materialOf,
  }
}

/** `query`, asked of an ended session, asked of the one opened in its place (`next`), or refused
 *  `error` when it ended for good. */
function askNext(c: SessionParts, error: EngineError, ...query: Parameters<AskQuery>) {
  const next = c.next?.()
  if (next) next.ask(...query)
  else query[4]?.(error)
}

/** The session's time and water as the world sets them: its clock, the steps asked of it, its
 *  fixed step and restitution threshold written live, its water and the time its waves ran. */
function createClockControls(c: SessionParts) {
  const { s, clock, worker, writer, bodies } = c
  return {
    /** Pauses or scales the simulation's time; a scale of 0 stands still, like a pause. */
    setClock(paused: boolean, timeScale: number) {
      Object.assign(clock, { paused: paused || timeScale === 0, timeScale })
    },
    /** Asks the paused simulation for `count` whole steps, taken by the next frames. */
    step: (count: number) => clock.step(count),
    /** The whole steps asked of the paused simulation its frames have not taken yet: what a
     *  session opened in its place takes on. */
    asked: () => clock.asked,
    /** The water, or none (buoyancy in the worker): each dynamic body woken, to float or fall.
     *  Its waves start at `elapsed` seconds — 0, or the time they ran in the session this one
     *  takes over from — at the page's step now. */
    setWater(water: WaterSpec | null, elapsed = 0) {
      // The step the worker stands at when it reads this: the steps this frame owes come after.
      s.waterAt = clock.steps - s.owed - elapsed / clock.pace.fixedStep
      worker.postMessage({ type: 'water', water, at: s.waterAt })
      // Each body as it was made: its mesh may hold no physics since, or another not made yet.
      for (let slot = 0; slot < bodies.meshes.length; slot++)
        // One the GPU debris hold is made awake in the module as they let go of it for the water.
        if (bodies.slots.physicsAt(slot)?.type === 'dynamic' && !bodies.gpu.debris?.holds(slot))
          writer.wake(slot)
      for (const slot of bodies.nested.keys()) writer.wake(slot)
    },
    /** The restitution threshold, m/s², from the worker's next step on: posted in order, after
     *  the steps sent before it. */
    setRestitutionThreshold(threshold: number) {
      worker.postMessage({ type: 'restitution', threshold })
    },
    /** The penetration slop, m, from the worker's next step on: posted in order, after the steps
     *  sent before it. */
    setPenetrationSlop(slop: number) {
      worker.postMessage({ type: 'penetrationSlop', slop })
    },
    /** The fixed step, s, from the worker's next step on, posted in order after the steps sent
     *  before it (`jolt_fixed_step`), nothing made again: the clock owes the next steps in it, and
     *  the water's waves, re-reckoned at the step the worker stands at, run on unbroken. */
    setStep(seconds: number) {
      const at = clock.steps - s.owed
      s.waterAt = wavesFrom(at, s.waterAt, clock.pace.fixedStep, seconds)
      clock.pace.restep(seconds, at)
      worker.postMessage({ type: 'fixedStep', step: seconds, at })
    },
    /** Simulated seconds the water's waves have run at the time the last frame drew: the
     *  waves buoyancy met there. */
    waterTime: () => clock.pace.since(s.waterAt),
    /** Simulated seconds the water's waves have run at the step the worker stands at: what a
     *  session opened in its place starts them at (`setWater`), so that they run on unbroken. */
    waterRun: () => (clock.steps - s.owed - s.waterAt) * clock.pace.fixedStep,
  }
}

/** What the world asks of a session between its frames: its clock, its water, the scene's changes,
 *  its queries and its end. */
export function createSessionControls(c: SessionParts) {
  const { s, writer, bodies, tiles } = c
  return {
    ...createClockControls(c),
    /** The session's decorative bodies go to the GPU from now on, where they may, through the debris
     *  `make` makes of its parts (`WorldPhysicsOptions.gpuDebris`). */
    flyDebris: (make: (parts: SessionParts) => SessionDebris) => void (bodies.gpu.debris = make(c)),
    /** The scene's tree changed, or what joins its bodies: they are reconciled before the next frame. */
    structure: () => void (s.dirty = true),
    /** `node` came into the scene: a mesh with physics or a model is read at the next reconcile. */
    entered(node: Object3D) {
      if (hasBody(node) || isLoadedModel(node)) c.arrived?.push(node)
    },
    /** A model's `collision` changed (its cook taken or let go of) or its ragdoll's, or a group's
     *  `physics`: it is read again, with the scene's bodies, before the next frame. */
    collision(node: Object3D) {
      c.arrived?.push(node)
      s.dirty = true
    },
    /** A mesh's geometry, material or `physics` changed: not a soft body drawn where it is. A
     *  static height field made is its own samples, its density weighing nothing: what changed is
     *  its matter alone, sent in place (`tune`) — never the body made again with every sample —,
     *  but for one already to be made again: its `physics` set again (`Mesh.physics`). */
    content(node: Object3D) {
      if (drawnBySoft()) return
      if (hasBody(node) && node.physics._host && !c.stale.has(node) && matterAlone(node.physics))
        return void node.physics._host.tune(node.physics)
      if (hasBody(node)) c.stale.add(node)
      s.dirty = true
    },
    /** The page moved or hid a node: its bodies go where the page put them; hidden, no pose. The
     *  walk made once (`createNodeFollower`). */
    pose: createNodeFollower(bodies, writer, tiles, c.poses.follow, c.failed, c.root),
    ...sessionQueries(c),
    /** A scene query of either kind (`ask`): what the session ended before it hands on. */
    ask: (...query: Parameters<AskQuery>) => ask(c, ...query),
    /** What the session opened in this one's place takes on (`carryOut`), asked of the worker
     *  as this one ends — before `dispose` —; null when there is nothing to ask. */
    carry: () => carryOut(c),
    /** Ends the session; `next`, when given, names the one opened in its place, which its
     *  queries go on with (`ask`). */
    dispose: (next?: SessionParts['next']) => dispose(c, next),
  }
}

/** The session's end: every query not answered yet refused (`ended`) — but for one opened again
 *  in its place (`next`), which its queries go on with —, the leaves queued and every pair its
 *  contacts opened told (`leaveAll`), every kind of body let go — the ragdolls' before the bodies whose slots their
 *  parts hold —, the commands written dropped and the worker stopped, once it answered the carry
 *  asked of it and the queries asked of it if any (`awaitCarry`); the carry it waited for, if not
 *  handed on, let go. */
function dispose(c: SessionParts, next: SessionParts['next'] = null) {
  const error = ended()
  ;[c.s.ended, c.next] = [true, next]
  const handed = c.kept !== null && c.kept === c.carried
  if (c.carried && !handed) c.carried.release()
  if (!next) {
    for (const { refuse } of c.casts.values()) refuse(error)
    c.casts.clear()
  }
  c.onEnded(error)
  leaveAll(c.bodies, c.clock.steps)
  c.tiles.clear()
  c.joints.clear()
  c.vehicles.clear()
  c.ragdolls?.clear()
  c.bodies.clear()
  c.bodies.gpu.debris?.dispose()
  c.poses.clear()
  c.writer.take()
  const carry = handed ? null : c.kept
  if (carry || c.casts.size) awaitCarry(c, carry, ended)
  else c.worker.terminate()
}
