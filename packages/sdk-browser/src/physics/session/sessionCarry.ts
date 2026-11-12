/**
 * A session's world carried over to the session opened in its place on new envelopes (`reopen`,
 * `../worldPhysicsState.ts`). The whole world comes from one step: every dynamic body — a page's
 * mesh, a model's body that moves its node, a ragdoll's part, a soft body — is read out of the
 * module that ends, as the steps sent to it leave it (`carryOut`), its place, turn, velocities and
 * sleep, a soft body's vertices with theirs, with each vehicle's engine, gearbox, clutch and wheels
 * and the character's drive, and written into the new one by the ids it gives the same things
 * there, after the commands that make them and before its first step (`carryIn`), as Jolt rolls a
 * system back (`StateRecorder`, `carry.cpp`); the page draws each body where the new module's first
 * step puts it. The words go over unread. Until they are in, the new session sends nothing, as
 * while its worker starts; until its first step answers, they are its world, handed on whole to a
 * session opened in its place meanwhile. A world that never opens its session again pays nothing
 * for it: no message, no word.
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { engineId } from '../../../../sdk-core/src/physics/layout.ts'
import { isSoftType } from '../../../../sdk-core/src/physics/soft/soft.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import type { CharacterCarry } from '../character/driverCarry.ts'
import type { FromPhysics } from '../protocol.ts'
import { engineIdOf } from '../simulatedIds.ts'
import type { SessionRagdolls } from './ragdollHook.ts'
import type { SessionParts, WantedPhysics } from './sessionParts.ts'

/** Declared: how long the ended worker is waited for, ms — the steps sent before the ask, its
 *  queries and the ask itself are milliseconds of work —; past it, it is let go and the new session
 *  opens without the carry, said by name. */
const CARRY_WAIT_MS = 2000
/** Declared: how late, ms, the bound may run before it is taken for a page whose thread stood
 *  still (a long task): the answer may then wait in its queue behind the bound, which is set once
 *  more rather than let the queued world go. */
const CARRY_LATE_MS = 100

/** The things whose module state a session hands on, each by what names it in either session — a
 *  mesh or a model's moved node (`rank` 0), a ragdoll and its part's rank —, each with the scale
 *  it was made at, a vehicle by itself; and what the ended module answered. */
export interface Carry {
  bodies: { owner: object; rank: number; scale: readonly number[] | null }[]
  vehicles: Vehicle[]
  /** The ended module's words and the character's drive; null when it failed first. */
  answer: { words: Uint32Array; character: CharacterCarry | null } | null
  /** Whether the ended module answered, or failed: the new session waits until then. */
  answered: boolean
  /** Lets the ended worker go unanswered: the carry is answered with nothing (a world turned off
   *  while it waits). */
  release: () => void
}

/** What of a session the carry reads. */
interface Carried {
  bodies: SessionParts['bodies']
  ragdolls: Pick<SessionRagdolls, 'made'> | null
  wanted: Pick<WantedPhysics, 'vehicles'>
}

/** The world scale `c` made the body in slot `slot` at: a page mesh's, a model body's; null for
 *  one that records none. */
function madeScale(c: Carried, slot: number) {
  const owner = c.bodies.slots.at(slot)
  if (owner && 'mesh' in owner) return owner.scale ?? null
  return owner && 'body' in owner ? owner.body.scale : null
}

/** Each thing of `c` whose module state is carried, by what names it in either session — a dynamic
 *  or soft mesh still holding the physics its body was made with, a model's node a body moves, a
 *  ragdoll —: its engine ids in `c` (a ragdoll's parts by rank) and the scale it was made at — a
 *  body made at another since is another body, whose shape, centre of mass or rest the carried
 *  state is not of. Built once a session ends or opens. */
function ownersOf(c: Carried) {
  const owners = new Map<object, { ids: readonly number[]; scale: readonly number[] | null }>()
  const { meshes, slots } = c.bodies
  for (let slot = 0; slot < meshes.length; slot++) {
    const mesh = meshes[slot],
      made = slots.physicsAt(slot)
    // A mesh whose physics the page cleared or replaced since: its body goes at the next frame,
    // and a new one starts afresh, as it would without the session opened again.
    if (!mesh || !made || mesh.physics !== made) continue
    if (made.type === 'dynamic' || isSoftType(made.type))
      owners.set(mesh, { ids: [engineIdOf(c.bodies, mesh)], scale: madeScale(c, slot) })
  }
  for (const [slot, moves] of c.bodies.nested)
    owners.set(moves.node, {
      ids: [engineId(slot, c.bodies.generation[slot])],
      scale: madeScale(c, slot),
    })
  for (const { ragdoll, engines } of c.ragdolls?.made() ?? [])
    owners.set(ragdoll, { ids: engines, scale: [ragdoll._scale] })
  return owners
}

/** The things of `c` whose module state is carried, and their ids in it. */
function carryKeys(c: Carried) {
  const bodies: Carry['bodies'] = [],
    ids: number[] = []
  for (const [owner, { ids: engines, scale }] of ownersOf(c))
    engines.forEach((engine, rank) => {
      bodies.push({ owner, rank, scale })
      ids.push(engine)
    })
  // One not made (-1) names none in the module: nothing is kept of it.
  const vehicles = [...c.wanted.vehicles]
  return { bodies, vehicles, ids: Uint32Array.from(ids) }
}

/** Whether two scales are one. */
const sameScale = (a: readonly number[] | null, b: readonly number[] | null) =>
  a === b || (!!a && !!b && sameValues(a, b))

/** The ids `c` gives the things `carry` names, in its order: `0xFFFFFFFF` (-1 written into a
 *  word) for one not made here, or made here at another scale — another shape and centre of mass,
 *  a soft body's other rest, which the carried state is not of. */
function carryIds(c: Carried, { bodies }: Pick<Carry, 'bodies'>) {
  const owners = ownersOf(c)
  return Uint32Array.from(bodies, ({ owner, rank, scale }) => {
    const here = owners.get(owner)
    return here && sameScale(here.scale, scale) ? (here.ids[rank] ?? -1) : -1
  })
}

/** The ids of `vehicles` (-1 for one not made). */
const vehicleIds = (vehicles: readonly Vehicle[]) =>
  Uint32Array.from(vehicles, (vehicle) => vehicle._id)

/**
 * The carry asked of `c`'s module as the session ends in another's place, or null when there is
 * none to ask: its worker never ready — nothing stepped there —, or no dynamic body, vehicle nor
 * character. Asked once: asked again, the same. A session whose own carry is not in its module's
 * first step yet hands that one on whole: the things it names are the same, and nothing stepped.
 */
export function carryOut(c: SessionParts): Carry | null {
  if (c.kept) return c.kept
  if (c.carried) return (c.kept = c.carried)
  if (!c.s.ready) return null
  const { bodies, vehicles, ids } = carryKeys(c)
  if (!bodies.length && !vehicles.length && !c.character.hear) return null
  c.worker.postMessage({ type: 'carryOut', bodies: ids, vehicles: vehicleIds(vehicles) })
  c.kept = { bodies, vehicles, answer: null, answered: false, release: () => {} }
  return c.kept
}

/**
 * The ended session's worker heard until it answers the carry asked of it (`carry`, if any) and
 * every query asked of it before (`c.casts`), then stopped: the results of the steps sent before
 * hand their buffers back, so that it reaches them; one that fails first carries nothing and its
 * queries are asked of the session opened in its place. Past `CARRY_WAIT_MS` — set once more
 * when the page's own thread held it past by `CARRY_LATE_MS`, an answer then maybe queued behind
 * it —, or released, it is let go as if it failed, said by name. Either way the world is drawn
 * again.
 */
export function awaitCarry(c: SessionParts, carry: Carry | null, ended: () => EngineError) {
  const { worker } = c
  let settled = false
  const done = () => (!carry || carry.answered) && !c.casts.size
  const settle = (answer: Carry['answer']) => {
    if (settled) return
    settled = true
    clearTimeout(bound)
    if (carry && !carry.answered) [carry.answer, carry.answered] = [answer, true]
    // Those it never answered — none once it answered them all —: asked again of the session
    // opened in its place, refused only when none runs (`ask`).
    for (const query of c.casts.values()) query.refuse(ended())
    c.casts.clear()
    worker.terminate()
    c.invalidate()
  }
  let armed = performance.now(),
    again = true
  const expire = () => {
    const late = performance.now() - armed - CARRY_WAIT_MS > CARRY_LATE_MS
    if (late && again) {
      ;[armed, again] = [performance.now(), false]
      bound = setTimeout(expire, CARRY_WAIT_MS)
      return
    }
    settle(null)
    c.failed(
      new EngineError(
        'PHYSICS_FAILED',
        `Physics: the session ended on new envelopes did not hand its world on within ${CARRY_WAIT_MS} ms; the one opened in its place goes on without it.`,
      ),
    )
  }
  let bound = setTimeout(expire, CARRY_WAIT_MS)
  if (carry) carry.release = () => settle(null)
  worker.onmessage = ({ data }: MessageEvent<FromPhysics>) => {
    if (data.type === 'results')
      worker.postMessage({ type: 'buffer', buffer: data.buffer }, [data.buffer])
    else if (data.type === 'cast' || data.type === 'overlap') {
      c.casts.get(data.id)?.answer(data.hits)
      c.casts.delete(data.id)
    } else if (data.type === 'carried' && carry)
      [carry.answer, carry.answered] = [{ words: data.words, character: data.character }, true]
    else if (data.type === 'error' && data.fatal) return settle(null)
    if (done()) settle(carry?.answer ?? null)
  }
  worker.onerror = () => settle(null)
}

/**
 * The carry `c` waits for taken in, once its worker is ready, the ended one answered and the scene
 * reconciled — the things it names made here, by their ids here —: posted ahead of the frame's
 * commands, then the session is ready and sends as any. Kept (`c.carried`) until the worker's first
 * results: until then it is the world this session would hand on. Called by the frame while one
 * waits.
 */
export function carryIn(c: SessionParts) {
  const carry = c.carried!
  if (!c.s.told || !carry.answered) return
  if (carry.answer) {
    const { words, character } = carry.answer
    const bodies = carryIds(c, carry),
      vehicles = vehicleIds(carry.vehicles)
    c.worker.postMessage({ type: 'carry', words, bodies, vehicles, character })
  } else c.carried = null
  c.s.ready = true
  c.onReady()
}
