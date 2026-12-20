// A world's physics on a fake worker, drawn by an engine that is none: its device is the physics
// library's own stand-in, which runs the shipped debris step on the processor, and its composition
// keeps the links it is handed.
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP, type PhysicsBodyOptions } from '../../../../sdk-core/src/physics/options.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { box, sphere } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { fakeDevice } from '../../../../physics-jolt-wasm/drivers/debris-gpu/fakeDevice.fixture.ts'
import type { ParentsOnGpu } from '../../placement/compose/gpuParents.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'
import { families } from '../../session/host/families.ts'
import type { ToPhysics } from '../protocol.ts'
import { fakeWorkers, idleTick, loaded } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'
import type { WorldPhysicsOptions } from '../worldPhysicsOptions.ts'
import { createTileTrees, type TreeAnswer, type TreeAsk } from './tileTrees.ts'

const turn = () => new Promise((done) => setTimeout(done, 0))

/** What the page told the module, in order: a command's name, then the slot it is for; and where each
 *  body it made there stands. */
function listen(writer: object, log: string[], added: { index: number; position: number[] }[]) {
  const asked = writer as Record<string, (...words: unknown[]) => unknown>
  for (const name of ['add', 'remove', 'teleport', 'velocity', 'impulse', 'wake', 'joint']) {
    const said = asked[name].bind(writer)
    asked[name] = (first, ...rest) => {
      const id = typeof first === 'object' ? (first as { id: number }).id : (first as number)
      log.push(`${name} ${id & BODY_INDEX}`)
      if (name === 'add') {
        const { position } = first as { position: ArrayLike<number> }
        added.push({ index: id & BODY_INDEX, position: Array.from(position) })
      }
      return said(first, ...rest)
    }
  }
}

/** The worker's answer to `one`, its shape made of the triangles `corners`. */
export function treeOf(one: TreeAsk, corners: Float32Array) {
  const answers: TreeAnswer[] = []
  const fail = (error: unknown) => {
    throw error
  }
  const now = (turn: () => void) => turn()
  createTileTrees(
    () => corners,
    (answer) => answers.push(answer),
    fail,
    now,
  ).ask(one, false)
  return answers[0]
}

/** A world on `options`, its session running and its debris driver made where it asks for one. */
export async function debrisWorld(options: WorldPhysicsOptions = { gpuDebris: true }) {
  // The worker answers each advance at once: its own bodies rest there.
  let stepped: number | undefined,
    heard = 0
  /** The trees the page asked the worker for, in order. */
  const read: TreeAsk[] = []
  const { workers, ready, restore } = fakeWorkers((message) => {
    const said = message as ToPhysics
    if (said.type === 'advance') stepped = said.to
    else if (said.type === 'commands') heard++
    else if (said.type === 'tileTree') read.push(said)
  })
  const fake = fakeDevice(),
    device = withDestroy(fake.device)
  const scene = new Group(),
    camera = new Camera('perspective'),
    rows = createPlacementRows(64),
    seats: Object3D[] = []
  const seatOf = (node: Object3D) => {
    const at = seats.indexOf(node)
    return at < 0 ? seats.push(node) - 1 : at
  }
  camera.position.set(0, 2, 30)
  scene._link = {
    ...{ pose() {}, posed() {}, structure() {}, content() {}, placed() {}, seatEpoch: () => 0 },
    seat: (node) => ({ batch: { rows }, row: seatOf(node) }),
  }
  const drawn = { asked: 0, linked: new Set<object>(), moves: 0 }
  const parents: ParentsOnGpu = {
    device,
    compose: (parent, _world, links) => {
      if (links.length) drawn.linked.add(parent)
      else drawn.linked.delete(parent)
      return true
    },
    move: (moved) => ((drawn.moves += moved.length), true),
  }
  const engine = {
    ...{ cpuStep() {}, setViewOriginCast() {}, drawnCamera: () => null },
    parentsOnGpu: () => (drawn.asked++, parents),
  }
  const runtime = { invalidate() {}, explorer: { engine } } as never
  const physics = worldPhysicsAlone(runtime, scene, () => camera, options)
  await loaded()
  ready()
  const log: string[] = [],
    added: Parameters<typeof listen>[2] = []
  listen(physics.session()!.writer, log, added)
  const frame = () => {
    physics.time(PHYSICS_STEP)
    const moving = physics.frame(),
      resting = { ...idleTick, resting: true, heard }
    if (stepped !== undefined)
      workers[0].onmessage({ data: { ...resting, buffer: new ArrayBuffer(0), step: stepped } })
    stepped = undefined
    return moving
  }
  if (options.gpuDebris) {
    await families.debris.load()
    await turn()
    // The frame that meets the engine starts the driver; it runs a few turns later.
    frame()
    for (let n = 0; n < 5; n++) await turn()
  }
  return {
    ...{ scene, camera, physics, fake, engine, drawn, log, added, workers, restore, rows, read },
    frame,
    /** The worker answers the question `one`, its shape made of the triangles `corners`. */
    tell: (one: TreeAsk, corners: Float32Array) =>
      workers[0].onmessage({ data: treeOf(one, corners) }),
    /** `count` frames, every read of the records landing between two. */
    async frames(count: number) {
      let moving = false
      for (let n = 0; n < count; n++) {
        moving = frame()
        await fake.land()
      }
      return moving
    },
  }
}

/** `device` with what the engine asks of one and the stand-in leaves out. */
function withDestroy(device: GPUDevice) {
  const { lost, limits, ...made } = device as unknown as Record<string, unknown>
  return Object.assign(made, { lost, limits, features: new Set() }) as unknown as GPUDevice
}

/** Whether the module of a world that told it `log` was sent the body `mesh` holds. */
export const inModule = ({ log }: { log: string[] }, { physics }: { physics: unknown }) =>
  log.includes(`add ${(physics as { _index: number })._index}`)

/** A static floor of 40 m a side, its top at y = 0. */
export function floor() {
  const mesh = new Mesh(box(40, 1, 40), new Material('meshStandard'))
  mesh.position.y = -0.5
  mesh.physics = 'static'
  return mesh
}

/** A world over a floor, in `t`: its fake worker put back at the end. */
export async function onFloor(t: { after(end: () => void): void }, ground = floor()) {
  const world = await debrisWorld()
  t.after(world.restore)
  world.scene.add(ground)
  world.frame()
  world.log.length = 0
  return { ...world, ground }
}

/** A ball of 20 cm, `y` up, decorative, `options` over it. */
export function pebble(y: number, options: PhysicsBodyOptions = {}) {
  const mesh = new Mesh(sphere(0.1), new Material('meshStandard'))
  mesh.position.set(0, y, 0)
  mesh.physics = { type: 'dynamic', decorative: true, ...options }
  return mesh
}
