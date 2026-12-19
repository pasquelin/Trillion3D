import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { emitContacts } from '../contacts/contacts.ts'
import { eventsAt, eventStepsAt, type FromPhysics, type PhysicsResults } from '../protocol.ts'
import type { SessionParts } from './sessionParts.ts'

type Message<T extends FromPhysics['type']> = Extract<FromPhysics, { type: T }>

/** What a tick's contacts are told through (`emitContacts`): made once a session. */
type Contacts = Parameters<typeof emitContacts>[3]

/** The states one tick delivered (`readResults`), read whole whatever a body's contact handlers or
 *  a joint's break handlers throw (`reportThrown`); a throw that gets out — the engine's own, or a
 *  ragdoll's handler's, which ends the reading where its event is told — still hands the buffer
 *  back to the worker and asks for the frame, so the worker never waits for its buffer for ever. */
function receiveResults(
  c: SessionParts,
  posed: SessionParts['bodies'],
  contacts: Contacts,
  m: PhysicsResults,
) {
  const { s, worker, writer } = c,
    began = cpuNow()
  let changed = true
  try {
    changed = readResults(c, posed, contacts, m)
  } finally {
    worker.postMessage({ type: 'buffer', buffer: m.buffer }, [m.buffer])
    writer.recycle(m.spent)
    s.received += msSince(began)
    if (changed) c.invalidate()
  }
}

/** What one tick delivered, read: the poses, the contacts, the character, the wheels, and the
 *  counts a frame reads; whether it changed what a frame shows. */
function readResults(
  c: SessionParts,
  posed: SessionParts['bodies'],
  contacts: Contacts,
  m: PhysicsResults,
) {
  const { s, stats, bodies } = c,
    words = new Uint32Array(m.buffer)
  // A step ran: the world carried in is the module's now, and this session's to hand on.
  c.carried = null
  s.reached = Math.max(s.reached, m.step)
  const moved = c.poses.receive(words, m.poses, posed, m.steps) + c.soft.receive(m.soft, m.steps)
  s.redraw = true
  emitContacts(words, eventsAt(c.budget), m.events, contacts, eventStepsAt(c.budget), m.step)
  c.character.hear?.(m.character, m.feet, m.steps)
  c.vehicles.receive(m.vehicles, m.steps)
  // What the page reads of the tick: now, or held for the per-step hooks' delay.
  c.reads.receive(words, m.poses, m.vehicles, m.step)
  const ragdolls = c.ragdolls?.receive(m.ragdolls, m.steps, m.heard) ?? false
  // The world a scene query tells moves with a body that moved and with the page's commands the
  // tick ran (`spent`: a body added, moved or removed, a tile streamed in), which a query asked
  // before they ran did not see; a tick of neither leaves it, and one that rests says so itself.
  if (m.resting) c.link.rested(m.heard, m.step)
  else if (moved > 0 || m.spent.length > 0) s.revision++
  // The last tick before sleep changes the count even when it moves nothing: a frame shows it.
  const changed =
    moved > 0 || m.active !== stats.active || !!m.character || !!m.feet || !!m.vehicles || ragdolls
  stats.active = m.active
  stats.poses = m.poses
  stats.events = m.events
  stats.droppedEvents += m.dropped
  stats.bodies = bodies.count.bodies
  if (m.steps) {
    stats.stepMs = m.stepMs / m.steps
    stats.stepMaxMs = m.stepMaxMs
  }
  return changed
}

/** The worker refused or lost bodies: refused shapes leave, tiles and cooked soft bodies by their
 *  owner; diverged, joints break. */
function receiveRefused(c: SessionParts, data: Message<'error'>) {
  for (const id of data.bodies ?? []) c.tiles.refused(id)
  if (data.bodies) c.ragdolls?.refused(data.bodies)
  // A page's body retired by its engine id's slot, named by its mesh: whatever `physics` the mesh
  // holds since — `null`, or another not made yet —, the body refused is the slot's.
  const names: string[] = []
  for (const id of data.bodies ?? []) {
    const mesh = c.bodies.meshOf(id)
    if (!mesh) continue
    names.push(mesh.name)
    c.retire(id & BODY_INDEX, data.code === 'PHYSICS_DIVERGED')
  }
  c.failed(new EngineError(data.code, data.message, names.length ? { names } : {}), data.fatal)
}

/** The page listens to its worker. */
export function listenToWorker(c: SessionParts) {
  // A body asleep or diverged for good breaks its joints.
  const posed = { ...c.bodies, retire: (index: number) => c.retire(index, true) }
  const { physicsOf, objectOf, touching, left, slots } = c.bodies
  const { partOf, struck } = slots
  const contacts: Contacts = { physicsOf, objectOf, partOf, struck, touching, left }
  c.worker.onmessage = ({ data }: MessageEvent<FromPhysics>) => {
    if (data.type === 'ready') {
      c.s.told = true
      // A session opened in another's place is ready once that one's world is in (`carryIn`).
      if (!c.carried) {
        c.s.ready = true
        c.onReady()
      }
      c.invalidate()
    } else if (data.type === 'results') receiveResults(c, posed, contacts, data)
    else if (data.type === 'rest') c.link.rested(data.heard, data.step)
    else if (data.type === 'broken') c.joints.broke(data.joints)
    else if (data.type === 'centred') c.bodies.centred(data.bodies, data.centres)
    else if (data.type === 'cast' || data.type === 'overlap') {
      c.casts.get(data.id)?.answer(data.hits)
      c.casts.delete(data.id)
    } else if (data.type === 'error') receiveRefused(c, data)
    else if (data.type === 'triangles') c.bodies.gpu.debris?.tileRead(data.handle, data.corners)
    // A `carried` reply goes to an ended session's worker alone (`awaitCarry`).
  }
  c.worker.onerror = (event) =>
    c.failed(new EngineError('PHYSICS_FAILED', `Physics worker: ${event.message}`), true)
}
