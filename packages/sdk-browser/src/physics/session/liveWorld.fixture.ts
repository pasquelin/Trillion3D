import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { ToPhysics } from '../protocol.ts'
import { fakeWorkers, loaded, workerInThread } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'

/** A static floor of 40 m a side, its top at y = 0. */
export function ground() {
  const mesh = new Mesh(box(40, 1, 40), new Material('meshStandard'))
  mesh.position.y = -0.5
  mesh.physics = 'static'
  return mesh
}

/**
 * A scene and its world physics whole, page and worker: the session's own code on the page side,
 * the worker's own code (`physicsWorker.ts`) on the committed module, in this one thread — each
 * side's messages delivered after the other's turn, as two threads that keep up with each other.
 * `frame` runs a frame as the world's frames do (`frames/frames.ts`): the time set, the physics'
 * frame, then the page's hooks (`beforeFrame`), then both sides' messages. `camera` is the view.
 * Once per file: the worker's code keeps its state in its module.
 */
export async function liveWorld(camera = new Camera('perspective')) {
  const toWorker: ToPhysics[] = [],
    toPage: unknown[] = []
  const { workers, restore } = fakeWorkers((message) => toWorker.push(message as ToPhysics))
  const receive = await workerInThread((message) => toPage.push(message))
  const scene = new Group()
  const physics = worldPhysicsAlone({ invalidate() {}, explorer: null }, scene, () => camera, true)
  await loaded()
  const [page] = workers
  let ready = false
  const toWorkerAll = () => {
    for (const data of toWorker.splice(0)) receive(data)
  }
  const toPageAll = () => {
    for (const data of toPage.splice(0)) {
      ready ||= (data as { type: string }).type === 'ready'
      page.onmessage({ data })
    }
  }
  const deliver = () => {
    while (toWorker.length || toPage.length) {
      toWorkerAll()
      toPageAll()
    }
  }
  // The worker starts in a few turns: a second of them without its word is a failure.
  for (let turn = 0; !ready; turn++) {
    if (physics.handle.error) throw physics.handle.error
    if (turn === 1000) throw new Error('The physics worker never said it was ready.')
    deliver()
    await new Promise((done) => setTimeout(done, 1))
  }
  return {
    scene,
    physics,
    camera,
    restore,
    /** Whether the worker's results reach the page a frame late, as a worker behind the page. */
    late: false,
    /** A frame `seconds` after the last; `before` runs as the page's `beforeFrame` hooks do. */
    frame(seconds = PHYSICS_STEP, before?: () => void) {
      if (this.late) toPageAll()
      physics.time(seconds)
      const moving = physics.frame()
      before?.()
      if (this.late) toWorkerAll()
      else deliver()
      return moving
    },
    /** `count` frames of `seconds`, `before` run in each. */
    frames(count: number, before?: () => void, seconds = PHYSICS_STEP) {
      for (let n = 0; n < count; n++) this.frame(seconds, before)
    },
  }
}
