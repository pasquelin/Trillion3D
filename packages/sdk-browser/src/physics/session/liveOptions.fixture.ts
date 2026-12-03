import { EVENT_WORDS, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { eventsAt, resultWords, type ToPhysics } from '../protocol.ts'
import { fakeWorkers, idleTick, loaded } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'
import type { WorldPhysicsOptions } from '../worldPhysicsOptions.ts'

/** A world's physics on fake workers, on and ready: each message kept with the rank of the worker
 *  it went to; `ended` the ranks of the workers the page ended; `ready` readies the last one;
 *  `start` the start message worker `to` was sent; `frame` a frame `seconds` after the last;
 *  `tick` a tick of the last worker, of no step: its pose `records`, then its contact `events`
 *  (an `EVENT` kind and two engine ids each), the world `resting` after every waking message the
 *  page sent it (its commands: no character here); `handed` the result buffers the page handed
 *  back to its workers. */
export async function liveOptions(options: WorldPhysicsOptions = {}) {
  const sent: { to: number; message: ToPhysics }[] = []
  const { workers, restore } = fakeWorkers((message) =>
    sent.push({ to: workers.length - 1, message: message as ToPhysics }),
  )
  const scene = new Group()
  const runtime = { invalidate() {}, explorer: null }
  const physics = worldPhysicsAlone(runtime, scene, () => new Camera('perspective'), options)
  const ready = () => workers.at(-1)!.onmessage({ data: { type: 'ready' } })
  await loaded()
  ready()
  return {
    ...{ physics, scene, workers, sent, ready, restore },
    ended: () => workers.flatMap((worker, at) => (worker.ended ? [at] : [])),
    handed: () => sent.filter(({ message }) => message.type === 'buffer').length,
    start: (to: number) =>
      sent.find((one) => one.to === to && one.message.type === 'start')!.message as Extract<
        ToPhysics,
        { type: 'start' }
      >,
    frame: (seconds: number) => (physics.time(seconds), physics.frame()),
    tick(records: Uint32Array[], events: number[][] = [], resting = false) {
      const { budget } = physics
      const words = new Uint32Array(resultWords(budget))
      records.forEach((record, r) => words.set(record, r * POSE_WORDS))
      events.forEach((event, e) => words.set(event, eventsAt(budget) + e * EVENT_WORDS))
      const counts = { poses: records.length, events: events.length }
      const last = workers.length - 1
      const heard = sent.filter((one) => one.to === last && one.message.type === 'commands').length
      const rest = { resting, heard }
      workers[last].onmessage({ data: { ...idleTick, buffer: words.buffer, ...counts, ...rest } })
    },
  }
}
