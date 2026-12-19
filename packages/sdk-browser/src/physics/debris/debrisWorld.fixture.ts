// A world's physics on a fake worker, drawn by an engine that is none: its device is the physics
// library's own stand-in, which runs the shipped debris step on the processor, and its composition
// keeps the links it is handed.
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
import { fakeWorkers, idleTick, loaded } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'
import type { WorldPhysicsOptions } from '../worldPhysicsOptions.ts'

const turn = () => new Promise((done) => setTimeout(done, 0))

/** What the page told the module, in order: a command's name, then the slot it is for. */
function listen(writer: object, log: string[]) {
  const asked = writer as Record<string, (...words: unknown[]) => unknown>
  for (const name of ['add', 'remove', 'teleport', 'velocity', 'impulse', 'wake', 'joint']) {
    const said = asked[name].bind(writer)
    asked[name] = (first, ...rest) => {
      const id = typeof first === 'object' ? (first as { id: number }).id : (first as number)
      log.push(`${name} ${id & 0xffff}`)
      return said(first, ...rest)
    }
  }
}

/** A world on `options`, its session running and its debris driver made where it asks for one. */
export async function debrisWorld(options: WorldPhysicsOptions = { gpuDebris: true }) {
  // The worker answers each advance at once: its own bodies rest there.
  let stepped: number | undefined,
    heard = 0
  /** The shapes whose triangles the page asked the worker for, in order. */
  const read: number[] = []
  const { workers, ready, restore } = fakeWorkers((message) => {
    const { type, to, handle } = message as { type: string; to: number; handle: number }
    if (type === 'advance') stepped = to
    else if (type === 'commands') heard++
    else if (type === 'triangles') read.push(handle)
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
  const log: string[] = []
  listen(physics.session()!.writer, log)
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
    ...{ scene, physics, fake, engine, drawn, log, workers, restore, rows, read },
    frame,
    /** The worker answers the shape `handle` made of the triangles `corners`. */
    tell: (handle: number, corners: Float32Array) =>
      workers[0].onmessage({ data: { type: 'triangles', handle, corners } }),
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

/** A static floor of 40 m a side, its top at y = 0. */
export function floor() {
  const mesh = new Mesh(box(40, 1, 40), new Material('meshStandard'))
  mesh.position.y = -0.5
  mesh.physics = 'static'
  return mesh
}

/** A ball of 20 cm, `y` up, decorative, `options` over it. */
export function pebble(y: number, options: PhysicsBodyOptions = {}) {
  const mesh = new Mesh(sphere(0.1), new Material('meshStandard'))
  mesh.position.set(0, y, 0)
  mesh.physics = { type: 'dynamic', decorative: true, ...options }
  return mesh
}
