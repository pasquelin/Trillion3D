// What the proofs of a running cut's slots grown in place share (`slotGrowth.ts`): a growth played
// between the frames, and a device that refuses one.
import type { TestContext } from 'node:test'
import { yieldToEventLoop } from '../../frame/scheduling.ts'
import { CLUSTER_INFO_BYTES } from './info/clusterInfoLayout.ts'
import { SLOT_CLUSTERS } from './pack/packSlots.ts'
import type { seatsOf } from './runtime/runtimeSeats.fixture.ts'

/** A world's cut of a few slots, running (`seatsOf`). */
export type Run = Awaited<ReturnType<typeof seatsOf>>

/** Every step of a growth takes a task of its own: the clock moves on at each read. */
export function slowly(t: TestContext) {
  let now = performance.now()
  t.mock.method(performance, 'now', () => (now += 2))
}

/** The next image asks the slots owed; `meanwhile` runs between each two steps of their making. The
 *  steps it ran between. */
export async function made({ dispatch, selection }: Run, meanwhile = () => {}) {
  dispatch()
  let steps = 0,
    growing = true
  void selection.growing?.then(() => (growing = false))
  while (selection.growing && growing) {
    meanwhile()
    steps++
    await yieldToEventLoop()
  }
  await yieldToEventLoop()
  return steps
}

/** The device takes no cluster records past `room` slots more than the cut holds, from now on; how
 *  many it was asked. */
export function refusing({ gpu, selection }: Run, room = 0) {
  const { device } = gpu,
    make = device.createBuffer.bind(device),
    size = selection.info.size + room * SLOT_CLUSTERS * CLUSTER_INFO_BYTES,
    asked = { count: 0 }
  device.createBuffer = (descriptor) => {
    if (descriptor.label === selection.info.label && descriptor.size > size) {
      asked.count++
      throw new Error('no room')
    }
    return make(descriptor)
  }
  return asked
}
