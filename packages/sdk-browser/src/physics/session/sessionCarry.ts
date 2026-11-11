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
import { engineId } from '../../../../sdk-core/src/physics/layout.ts'
import { isSoftType } from '../../../../sdk-core/src/physics/soft/soft.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import type { Bodied } from '../bodies/bodied.ts'
import type { CharacterCarry } from '../character/driverCarry.ts'
import type { FromPhysics } from '../protocol.ts'
import { engineIdOf } from '../simulatedIds.ts'
import type { SessionRagdolls } from './ragdollHook.ts'
import type { SessionParts, WantedPhysics } from './sessionParts.ts'

/** Declared: how long the ended worker is waited for, ms — the steps sent before the ask, its
 *  queries and the ask itself are milliseconds of work —; past it, it is let go and the new session
 *  opens without the carry, said by name. */
const CARRY_WAIT_MS = 2000

/** The things whose module state a session hands on, each by what names it in either session — a
 *  mesh or a model's moved node (`rank` 0), a ragdoll and its part's rank —, a soft body with the
 *  scale it was made at, a vehicle by itself; and what the ended module answered. */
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

/** The scale the soft body of `mesh` was made at in `c`; null for any other body. */
function softScale(c: Carried, mesh: Bodied) {
  const owner = c.bodies.slots.at(mesh.physics._index)
  return isSoftType(mesh.physics.type) && owner && 'mesh' in owner ? (owner.scale ?? null) : null
}

/** Each thing of `c` whose module state is carried, by what names it in either session — a dynamic
 *  or soft mesh, a model's node a body moves, a ragdoll —: its engine ids in `c` (a ragdoll's
 *  parts by rank) and the scale a soft body was made at. Built once a session ends or opens. */
function ownersOf(c: Carried) {
  const owners = new Map<object, { ids: readonly number[]; scale: readonly number[] | null }>()
  for (const mesh of c.bodies.meshes)
    if (mesh && (mesh.physics.type === 'dynamic' || isSoftType(mesh.physics.type)))
      owners.set(mesh, { ids: [engineIdOf(c.bodies, mesh)], scale: softScale(c, mesh) })
  for (const [slot, moves] of c.bodies.nested)
    owners.set(moves.node, { ids: [engineId(slot, c.bodies.generation[slot])], scale: null })
  for (const { ragdoll, engines } of c.ragdolls?.made() ?? [])
    owners.set(ragdoll, { ids: engines, scale: null })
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
  a === b || (!!a && !!b && a.every((value, axis) => value === b[axis]))

/** The ids `c` gives the things `carry` names, in its order: `0xFFFFFFFF` (-1 written into a
 *  word) for one not made here, or a soft body made here at another scale — another rest shape,
 *  whose vertices the carried ones are not. */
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
 * queries are refused. Past `CARRY_WAIT_MS`, or released, it is let go as if it failed, said by
 * name. Either way the world is drawn again.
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
    // Those it never answered: none once it answered them all.
    for (const query of c.casts.values()) query.refuse(ended())
    c.casts.clear()
    worker.terminate()
    c.invalidate()
  }
  const bound = setTimeout(() => {
    settle(null)
    c.failed(
      new EngineError(
        'PHYSICS_FAILED',
        `Physics: the session ended on new envelopes did not hand its world on within ${CARRY_WAIT_MS} ms; the one opened in its place goes on without it.`,
      ),
    )
  }, CARRY_WAIT_MS)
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
