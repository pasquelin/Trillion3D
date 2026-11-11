import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { WaterSpec } from '../../../../sdk-core/src/fluids/buoyancy.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import { hasBody } from '../bodies/bodied.ts'
import { createNodeFollower } from '../followNode.ts'
import type { SessionParts } from './sessionParts.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { drawnBySoft } from '../soft/softVertices.ts'
import { leaveAll } from '../contacts/contacts.ts'
import { awaitCarry, carryOut } from './sessionCarry.ts'

/** What a query posted as a copy hands over: nothing, one frozen list for every query — none made
 *  per sweep. */
const NO_TRANSFER = Object.freeze([]) as unknown as Transferable[]

/** What a query the session ended before answering is refused with: the physics it asked runs no
 *  more — turned off, or opened again on new envelopes (`reopen`). */
const ended = () =>
  new EngineError(
    'PHYSICS_OFF',
    'The physics session this query asked ended before it answered: ask the running one again.',
  )
/** A query's refusal nobody waits on (`castTo`). */
const unheard = () => {}

/** The query `query` posted to the worker as a `type` message, its hits given to `answer`; handed
 *  over (`transfer`), or copied, which leaves `query` to its owner. It reads the bodies of the last
 *  step the worker took and sends nothing else: the commands written since wait for the frame's
 *  flush, sent with the steps they are for, however many queries a frame asks. One the session
 *  ends before answering — waiting for its worker, or asked of it — is told `refuse` instead,
 *  never left waiting. */
function ask(
  c: SessionParts,
  type: 'cast' | 'overlap',
  query: Uint32Array,
  transfer: boolean,
  answer: (hits: Uint32Array) => void,
  refuse: (error: EngineError) => void = unheard,
) {
  if (c.s.ended) return refuse(ended())
  if (!c.s.ready) {
    const held = transfer ? query : query.slice()
    return void c.started.then(() => ask(c, type, held, transfer, answer, refuse), refuse)
  }
  const id = ++c.s.asked
  c.casts.set(id, { answer, refuse })
  c.worker.postMessage({ type, id, query }, transfer ? [query.buffer] : NO_TRANSFER)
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
      for (const mesh of bodies.meshes)
        if (mesh?.physics.type === 'dynamic') writer.wake(mesh.physics._index)
      for (const slot of bodies.nested.keys()) writer.wake(slot)
    },
    /** The restitution threshold, m/s², from the worker's next step on: posted in order, after
     *  the steps sent before it. */
    setRestitutionThreshold(threshold: number) {
      worker.postMessage({ type: 'restitution', threshold })
    },
    /** The fixed step, s, from the worker's next step on, posted in order after the steps sent
     *  before it (`jolt_fixed_step`), nothing made again: the clock owes the next steps in it, and
     *  the water's waves, re-reckoned at the step the worker stands at, run on unbroken. */
    setStep(seconds: number) {
      const at = clock.steps - s.owed
      s.waterAt = at - ((at - s.waterAt) * clock.pace.fixedStep) / seconds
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
    /** The scene's tree changed, or what joins its bodies: they are reconciled before the next frame. */
    structure: () => void (s.dirty = true),
    /** `node` came into the scene: a mesh with physics or a model is read at the next reconcile. */
    entered(node: Object3D) {
      if (hasBody(node) || isLoadedModel(node)) c.arrived?.push(node)
    },
    /** A model's `collision` changed (its cook taken or let go of) or its ragdoll's: it is read
     *  again, with the scene's bodies, before the next frame. */
    collision(node: Object3D) {
      c.arrived?.push(node)
      s.dirty = true
    },
    /** A mesh's geometry, material or `physics` changed: not a soft body drawn where it is. */
    content(node: Object3D) {
      if (drawnBySoft(node)) return
      if (hasBody(node)) c.stale.add(node)
      s.dirty = true
    },
    /** The page moved or hid a node: its bodies go where the page put them; hidden, no pose. The
     *  walk made once (`createNodeFollower`). */
    pose: createNodeFollower(bodies, writer, tiles, c.poses.follow, c.failed),
    ...sessionQueries(c),
    /** What the session opened in this one's place takes on (`carryOut`), asked of the worker
     *  as this one ends — before `dispose` —; null when there is nothing to ask. */
    carry: () => carryOut(c),
    dispose: () => dispose(c),
  }
}

/** The session's end: every query not answered yet refused (`ended`), every pair its contacts
 *  opened left (`leaveAll`), every kind of body let go —
 *  the ragdolls' before the bodies whose slots their parts hold —, the commands written dropped
 *  and the worker stopped, once it answered the carry asked of it if any (`awaitCarry`). */
function dispose(c: SessionParts) {
  const error = ended()
  c.s.ended = true
  for (const { refuse } of c.casts.values()) refuse(error)
  c.casts.clear()
  c.onEnded(error)
  leaveAll(c)
  c.tiles.clear()
  c.joints.clear()
  c.vehicles.clear()
  c.ragdolls?.clear()
  c.bodies.clear()
  c.poses.clear()
  c.writer.take()
  if (c.kept) awaitCarry(c, c.kept)
  else c.worker.terminate()
}
