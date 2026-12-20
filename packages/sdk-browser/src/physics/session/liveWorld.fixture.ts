import { PHYSICS_STEP, type PhysicsBodyOptions } from '../../../../sdk-core/src/physics/options.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { rounded } from '../bodyPushes.fixture.ts'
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
    /** A frame `seconds` after the last; `before` runs as the page's `beforeFrame` hooks do,
     *  `control` as the world's controller does, between the physics' time and its frame. */
    frame(seconds = PHYSICS_STEP, before?: () => void, control?: () => void) {
      if (this.late) toPageAll()
      physics.time(seconds)
      control?.()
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

/** A crate of 10 kg, undamped, of no friction, bouncing whole on a floor that bounces whole
 *  (`ground`), both added to `world`'s scene and made by a frame, the crate `y` up and 20 m ahead,
 *  `options` over its own. `land()` puts it 0.5 mm into the floor falling at 1 m/s and draws one
 *  frame: its speed up after. */
export function bouncing(
  world: Awaited<ReturnType<typeof liveWorld>>,
  y: number,
  options: PhysicsBodyOptions = {},
) {
  const floor = ground()
  floor.physics!.restitution = 1
  const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  crate.position.set(0, y, -20)
  const still = { linear: 0, angular: 0 }
  crate.physics = { type: 'dynamic', mass: 10, damping: still, ...options }
  Object.assign(crate.physics!, { restitution: 1, friction: 0 })
  world.scene.add(floor, crate)
  world.frame()
  const land = () => {
    crate.position.y = 0.4995
    crate.physics!.velocity.set(0, -1, 0)
    world.frame()
    return rounded(crate.physics!.velocity)[1]
  }
  return { crate, land }
}
