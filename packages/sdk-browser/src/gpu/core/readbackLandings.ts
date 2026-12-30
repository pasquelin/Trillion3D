import { releaseAll } from '../../../../sdk-core/src/runtime/releasable.ts'
import { oncePerDevice } from './oncePerDevice.ts'
import { sessionDevice } from './sessionHandle.ts'

/**
 * What one session has on its way home, for a reference capture to wait for (`readbacksLanded`,
 * #1573): its rings while each has a mapping in flight (`RingFlight`), and the lone reads that map
 * a buffer of their own (`readbackFlying`). Filed under the session's own device — its handle, a
 * face of it alike (`sessionDevice`) —, apart from another world's on the same device. A frame of
 * a play reads none of it.
 */
type Landings = { rings: Set<RingFlight>; lone: Set<Promise<unknown>> }

const landingsOf = oncePerDevice((): Landings => ({ rings: new Set(), lone: new Set() }))

/** The landings of the session `device` is of. */
const landingsOn = (device: GPUDevice) => landingsOf(sessionDevice(device))

/** A ring's mappings as a capture waits for them: the session's landings it is filed on, how many
 *  it sent, how many fly, the number of each of its buffers' mapping in flight (`seq`, 0 once
 *  home), and the wakes of a capture waiting for one. */
export type RingFlight = {
  readonly landings: Landings
  sent: number
  flying: number
  readonly stagings: readonly { seq: number }[]
  readonly wakes: (() => void)[]
}

/** The flight of a ring made on `device` over its buffers `stagings`: filed on its session's
 *  landings only while a mapping of it flies. */
export const ringFlight = (
  device: GPUDevice,
  stagings: readonly { seq: number }[],
): RingFlight => ({
  landings: landingsOn(device),
  sent: 0,
  flying: 0,
  stagings,
  wakes: [],
})

/** `staging`'s mapping sent on `flight`: numbered, the ring filed while one is in flight. */
export function flightSent(flight: RingFlight, staging: { seq: number }) {
  staging.seq = ++flight.sent
  flight.flying++
  flight.landings.rings.add(flight)
}

/** `staging`'s mapping home on `flight`, a waiting capture woken; with none left in flight, the
 *  ring is no longer filed. */
export function flightLanded(flight: RingFlight, staging: { seq: number }) {
  staging.seq = 0
  if (--flight.flying === 0) flight.landings.rings.delete(flight)
  releaseAll(flight.wakes)
}

/** `flight`'s ring destroyed: no longer filed, a waiting capture woken. */
export function flightDropped(flight: RingFlight) {
  flight.landings.rings.delete(flight)
  releaseAll(flight.wakes)
}

/** `mapping`, the read of a buffer of its own a caller maps outside a ring, counted on `device`'s
 *  session until it lands or is refused: a reference capture waits for it as it does a ring's. Its
 *  refusal stays the caller's: the count is kept on a branch of its own. */
export function readbackFlying(device: GPUDevice, mapping: Promise<unknown>) {
  const { lone } = landingsOn(device)
  const landed = () => void lone.delete(mapping)
  lone.add(mapping)
  mapping.then(landed, landed)
}

/** Whether a mapping of `flight` numbered `upTo` at most is still in flight. */
const flyingUpTo = (flight: RingFlight, upTo: number) =>
  flight.stagings.some(({ seq }) => seq > 0 && seq <= upTo)

/** What tells a wait it is no longer wanted: an `AbortSignal`, or none. */
type Stop = { readonly aborted: boolean } | undefined

/** Held once `flight`'s mappings numbered `upTo` at most are home, in whatever order, or at the
 *  first landing after `stop` is set. */
async function homeUpTo(flight: RingFlight, upTo: number, stop: Stop) {
  while (!stop?.aborted && flyingUpTo(flight, upTo))
    await new Promise<void>((resolve) => flight.wakes.push(resolve))
}

/**
 * Held once every readback `device`'s session sent — a ring's mappings, chained ones once their
 * caller has read them, and lone reads (`readbackFlying`) — has landed, whatever the order and the
 * time the device answers them in, those a landing sends while it waits included: it waits in
 * rounds, each for what flies as it starts (its rings' numbers then), until one finds none.
 * Another session's are never waited for; a stream that never stops is the caller's bound to
 * refuse (`ReferenceStand.landed`), which sets `stop` once it no longer waits: the wait gives up at
 * its next round or landing, never left running in a play. A reference capture waits for it after each frame it draws:
 * the next frame reads every answer the frames before it asked for, never some of them by the
 * machine's timing (#1573). None without a device. A play never waits for it.
 */
export async function readbacksLanded(device: GPUDevice | undefined, stop?: Stop) {
  if (!device) return
  const { rings, lone } = landingsOn(device)
  while (!stop?.aborted) {
    const waits: Promise<unknown>[] = [...lone]
    for (const flight of rings) waits.push(homeUpTo(flight, flight.sent, stop))
    if (!waits.length) return
    await Promise.allSettled(waits)
  }
}
