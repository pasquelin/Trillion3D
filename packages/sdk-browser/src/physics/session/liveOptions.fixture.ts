import { EVENT_WORDS, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { eventsAt, resultWords, type ToPhysics } from '../protocol.ts'
import { fakeWorkers, idleTick, loaded } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'
import type { WorldPhysicsOptions } from '../worldPhysicsOptions.ts'

/** A world's physics on fake workers, on and ready: each message kept with the rank of the worker
 *  it went to; `ended` the ranks of the workers the page ended; `ready` readies the last one;
 *  `start` the start message worker `to` was sent; `frame` a frame `seconds` after the last;
 *  `tick` a tick of worker `to`, the last by default, of no step: its pose `records`, then its contact `events`
 *  (an `EVENT` kind and two engine ids each), the world `resting` after every waking message the
 *  page sent it (its commands: no character here); `handed` the result buffers the page handed
 *  back to its workers; `sentTo` the messages of a type worker `to` was sent. */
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
  const sentTo = <T extends ToPhysics['type']>(to: number, type: T) =>
    sent.flatMap((one) =>
      one.to === to && one.message.type === type
        ? [one.message as Extract<ToPhysics, { type: T }>]
        : [],
    )
  return {
    ...{ physics, scene, workers, sent, sentTo, ready, restore },
    ended: () => workers.flatMap((worker, at) => (worker.ended ? [at] : [])),
    handed: () => sent.filter(({ message }) => message.type === 'buffer').length,
    start: (to: number) => sentTo(to, 'start')[0],
    frame: (seconds: number) => (physics.time(seconds), physics.frame()),
    tick(
      records: Uint32Array[],
      events: number[][] = [],
      resting = false,
      to = workers.length - 1,
    ) {
      const { budget } = physics
      const words = new Uint32Array(resultWords(budget))
      records.forEach((record, r) => words.set(record, r * POSE_WORDS))
      events.forEach((event, e) => words.set(event, eventsAt(budget) + e * EVENT_WORDS))
      const counts = { poses: records.length, events: events.length }
      const heard = sent.filter((one) => one.to === to && one.message.type === 'commands').length
      const rest = { resting, heard }
      workers[to].onmessage({ data: { ...idleTick, buffer: words.buffer, ...counts, ...rest } })
    },
  }
}

/** A crate of 1 m added to `world`'s scene `x` along x, made by its next frame: dynamic and
 *  floating, of no gravity, unless `physics` says otherwise. */
export function crate(
  world: { scene: Group },
  physics: PhysicsOption = { type: 'dynamic', gravityScale: 0 },
  x = 0,
) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  mesh.physics = physics
  mesh.position.x = x
  world.scene.add(mesh)
  return mesh
}
