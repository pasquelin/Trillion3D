/**
 * A session's world carried over to the session opened in its place on new envelopes (`reopen`,
 * `../worldPhysicsState.ts`). A body the page makes again from its mesh, where its last step left
 * it and moving as it moved; what the page holds no state of is read out of the module that ends,
 * as the steps sent to it leave it (`carryOut`) — a soft body's vertices and their velocities, a
 * ragdoll's parts with theirs, a vehicle's engine, gearbox, clutch and wheels, the character's
 * drive —, and written into the new one by the ids it gives the same things there, after the
 * commands that make them and before its first step (`carryIn`), as Jolt rolls a system back
 * (`StateRecorder`, `carry.cpp`). The words go over unread. Until they are in, the new session
 * sends nothing, as while its worker starts. A world that never opens its session again pays
 * nothing for it: no message, no word.
 */
import { isSoftType } from '../../../../sdk-core/src/physics/soft/soft.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import type { Bodied } from '../bodies/bodied.ts'
import type { CharacterCarry } from '../character/driverCarry.ts'
import type { FromPhysics } from '../protocol.ts'
import { engineIdOf } from '../simulatedIds.ts'
import type { SessionRagdolls } from './ragdollHook.ts'
import type { SessionParts, WantedPhysics } from './sessionParts.ts'

/** The things whose module state a session hands on, each by what names it in either session — a
 *  soft body by its mesh (`rank` -1), a ragdoll's part by its ragdoll and rank, a vehicle by
 *  itself —, and what the ended module answered. */
export interface Carry {
  bodies: { owner: object; rank: number }[]
  vehicles: Vehicle[]
  /** The ended module's words and the character's drive; null when it failed first. */
  answer: { words: Uint32Array; character: CharacterCarry | null } | null
  /** Whether the ended module answered, or failed: the new session waits until then. */
  answered: boolean
}

/** What of a session the carry reads. */
interface Carried {
  bodies: SessionParts['bodies']
  ragdolls: Pick<SessionRagdolls, 'made'> | null
  wanted: Pick<WantedPhysics, 'vehicles'>
}

/** The things of `c` whose module state is carried, and their ids in it. */
function carryKeys(c: Carried) {
  const bodies: Carry['bodies'] = [],
    ids: number[] = []
  for (const mesh of c.bodies.meshes)
    if (mesh && isSoftType(mesh.physics.type)) {
      bodies.push({ owner: mesh, rank: -1 })
      ids.push(engineIdOf(c.bodies, mesh))
    }
  for (const { ragdoll, engines } of c.ragdolls?.made() ?? [])
    engines.forEach((engine, rank) => {
      bodies.push({ owner: ragdoll, rank })
      ids.push(engine)
    })
  // One not made (-1) names none in the module: nothing is kept of it.
  const vehicles = [...c.wanted.vehicles]
  const vehicleIds = Uint32Array.from(vehicles, (vehicle) => vehicle._id)
  return { bodies, vehicles, ids: Uint32Array.from(ids), vehicleIds }
}

/** The ids `c` gives the things `carry` names, in its order: `0xFFFFFFFF` (-1 written into a
 *  word) for one not made here. */
function carryIds(c: Carried, { bodies, vehicles }: Pick<Carry, 'bodies' | 'vehicles'>) {
  const made = new Map(c.ragdolls?.made().map(({ ragdoll, engines }) => [ragdoll, engines]))
  return {
    bodies: Uint32Array.from(bodies, ({ owner, rank }) =>
      rank < 0 ? engineIdOf(c.bodies, owner as Bodied) : (made.get(owner)?.[rank] ?? -1),
    ),
    vehicles: Uint32Array.from(vehicles, (vehicle) => vehicle._id),
  }
}

/**
 * The carry asked of `c`'s module as the session ends in another's place, or null when there is
 * none to ask: its worker never ready — nothing stepped there —, or nothing of the kinds the page
 * cannot make again. A session still waiting for its own carry hands that one on whole: the things
 * it names are the same.
 */
export function carryOut(c: SessionParts): Carry | null {
  if (c.carried) return c.carried
  if (!c.s.ready) return null
  const { bodies, vehicles, ids, vehicleIds } = carryKeys(c)
  if (!bodies.length && !vehicles.length && !c.character.hear) return null
  c.worker.postMessage({ type: 'carryOut', bodies: ids, vehicles: vehicleIds })
  c.kept = { bodies, vehicles, answer: null, answered: false }
  return c.kept
}

/** The ended session's worker heard until it answers the carry asked of it, then stopped: the
 *  results of the steps sent before the ask hand their buffers back, so that it reaches the ask;
 *  one that fails first carries nothing. Either way the world is drawn again. */
export function awaitCarry(c: SessionParts, carry: Carry) {
  const { worker } = c
  const settle = (answer: Carry['answer']) => {
    ;[carry.answer, carry.answered] = [answer, true]
    worker.terminate()
    c.invalidate()
  }
  worker.onmessage = ({ data }: MessageEvent<FromPhysics>) => {
    if (data.type === 'results')
      worker.postMessage({ type: 'buffer', buffer: data.buffer }, [data.buffer])
    else if (data.type === 'carried') settle({ words: data.words, character: data.character })
    else if (data.type === 'error' && data.fatal) settle(null)
  }
  worker.onerror = () => settle(null)
}

/**
 * The carry `c` waits for taken in, once its worker is ready, the ended one answered and the scene
 * reconciled — the things it names made here, by their ids here —: posted ahead of the frame's
 * commands, then the session is ready and sends as any. Called by the frame while one waits.
 */
export function carryIn(c: SessionParts) {
  const carry = c.carried!
  if (!c.s.told || !carry.answered) return
  c.carried = null
  if (carry.answer) {
    const { words, character } = carry.answer
    c.worker.postMessage({ type: 'carry', words, ...carryIds(c, carry), character })
  }
  c.s.ready = true
  c.onReady()
}
