// A world's marks under a vehicle the tests drive by its tyre words alone, as the physics writes
// them after a step (`WHEEL_TYRE_AT`): the grounds it may touch, by engine id — asphalt (0), sand
// (1), a crate that moves (2), a kerb of its own (3), a sand height field that names no material
// (4), a group's body (5), a cooked body that moves, which no mesh names (6) —, the world's clock,
// and a step that writes each wheel's words and lays the marks (`layVehicleMarks`); the grounds its
// sounds hear of that step (`heard`); more vehicles made in the same world (`another`).
import { DEG2RAD, HALF_PI } from '../../../../../math/src/constants.ts'
import { box, cylinder } from '../../../world/geometry/basic.ts'
import { Material } from '../../../world/material/material.ts'
import { Mesh } from '../../../world/object/mesh.ts'
import { bodyMoves, Group } from '../../../world/object/object3d.ts'
import { vehicle, type PhysicsMaterialPreset, type VehicleKind } from '../../../physics/index.ts'
import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from '../../../physics/vehicle/engine.ts'
import { layVehicleMarks, vehicleMarksMade } from './layMarks.ts'
import { MARK_NODE, MARK_NODE_WORDS } from './markLayout.ts'
import { createMarkStore, holdMarkStore, writeMarkSettings } from './markStore.ts'
import { resolveVehicleMarks } from './vehicleMarksRead.ts'
import { heardWheelGrounds } from './wheelGrounds.ts'

/** A body 4 m long, its wheels of radius 0.3 and width 0.2, 0.3 below its centre, at each `[x, z]`
 *  of `pairs` mirrored across x: a car's four, a tracked vehicle's six. */
function chassis(pairs: readonly (readonly [number, number])[]) {
  const body = new Mesh(box(2, 0.5, 4), new Material('meshStandard'))
  const wheels = pairs.flatMap(([x, z]) =>
    [-x, x].map((side) => {
      const wheel = new Mesh(cylinder(0.3, 0.3, 0.2), new Material('meshStandard'))
      wheel.position.set(side, -0.3, z)
      wheel.rotation.z = HALF_PI
      body.add(wheel)
      return wheel
    }),
  )
  return { body, wheels }
}

/** The wheels' pairs of a car, front first, and of a tracked vehicle, three a side. */
const PAIRS = {
  car: [
    [0.8, -1.25],
    [0.8, 1.25],
  ],
  tracked: [
    [1, -1],
    [1, 0],
    [1, 1],
  ],
} as const

/** A ground of `matter`, its body `type`. */
function ground(matter: PhysicsMaterialPreset, type: 'static' | 'dynamic' = 'static') {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard', { physics: matter }))
  mesh.physics = { type }
  return mesh
}

/** What a wheel says after a step: where it touches, its load (N), its slide along and across the
 *  tyre (m/s), the body it touches (`GROUNDS`' engine id), its terrain rank, its normal. */
export interface Tyre {
  x: number
  z: number
  y?: number
  load?: number
  along?: number
  across?: number
  body?: number
  rank?: number
  normal?: readonly [number, number, number]
}

/** A static height field of sand, 3 samples a side, that names no material of its own. */
function sandField() {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard', { physics: 'sand' }))
  const heights = new Float32Array(9)
  mesh.physics = {
    type: 'static',
    shape: { type: 'heightField', sampleCount: 3, quad: 1, heights },
  }
  return mesh
}

/** A group's static body, a box. */
function groupGround() {
  const group = new Group()
  group.physics = { type: 'static', shape: { type: 'box', halfExtents: [1, 1, 1] } }
  return group
}

/** The grounds' engine ids. */
export const GROUNDS = {
  asphalt: 0,
  sand: 1,
  crate: 2,
  kerb: 3,
  sandField: 4,
  group: 5,
  cooked: 6,
} as const

/** A `kind` of vehicle (four wheels, a tracked one six) in a world's marks of `capacity` nodes; its
 *  `step` writes each wheel's tyre (`null`: off the ground) and lays the marks, the clock `dt`
 *  seconds on; `grounds` the nodes its engine ids name (`GROUNDS`), a test's writes to them read by
 *  the next step. */
export function markRig(kind: VehicleKind = 'car', capacity = 20000) {
  const root = new Group()
  const grounds: (Mesh | Group)[] = [
    ...[ground('asphalt'), ground('sand'), ground('wood', 'dynamic'), ground('stone')],
    ...[sandField(), groupGround()],
  ]
  /** A `kind` of vehicle made in the world, as the physics makes one (`vehicleMarksMade`). */
  const another = () => {
    const { body, wheels } = chassis(kind === 'tracked' ? PAIRS.tracked : PAIRS.car)
    root.add(body)
    const car = vehicle[kind](body, { wheels })
    car._host = {
      drive() {},
      tune() {},
      meshOf: (id) => grounds[id] ?? null,
      // As the physics made each body: the cooked one moves, which no mesh names.
      moves: (id) => id === GROUNDS.cooked || bodyMoves(grounds[id]?.physics),
      readTyres() {},
    }
    vehicleMarksMade(car)
    return { car, wheels }
  }
  const { car: made, wheels } = another()
  const store = createMarkStore()
  store.clock = Float64Array.of(0)
  writeMarkSettings(store, capacity, 0.25, 8 * DEG2RAD)
  holdMarkStore(root, store)
  const words = new Uint32Array(wheels.length * WHEEL_TYRE_WORDS),
    floats = new Float32Array(words.buffer)
  const step = (tyre: (w: number) => Tyre | null, dt = 1 / 60) => {
    store.clock![0] += dt
    words.fill(0)
    for (let w = 0; w < wheels.length; w++) {
      const given = tyre(w),
        t = w * WHEEL_TYRE_WORDS
      if (!given) continue
      const { x, z, y = 0, load = 4000, along = 0, across = 0 } = given
      const [nx, ny, nz] = given.normal ?? [0, 1, 0]
      floats[t + WHEEL_TYRE_AT.onGround] = 1
      floats.set([x, y, z], t + WHEEL_TYRE_AT.contactPoint)
      floats.set([nx, ny, nz], t + WHEEL_TYRE_AT.normalX)
      floats[t + WHEEL_TYRE_AT.load] = load
      floats[t + WHEEL_TYRE_AT.slideAlong] = along
      floats[t + WHEEL_TYRE_AT.slideAcross] = across
      floats[t + WHEEL_TYRE_AT.groundMaterial] = given.rank ?? -1
      words[t + WHEEL_TYRE_AT.contactBody] = given.body ?? GROUNDS.asphalt
    }
    layVehicleMarks(made, words, floats, 0)
  }
  /** Its grounds as its sounds hear them from the last step's words (`heardWheelGrounds`). */
  const heard = (): ReturnType<typeof heardWheelGrounds> =>
    heardWheelGrounds(
      made,
      resolveVehicleMarks(made.spec.marks, kind === 'tracked'),
      words,
      floats,
      0,
    )
  return { store, made, step, heard, wheels, root, words, floats, another, grounds }
}

/** The nodes the ring holds, oldest first: each its ring index and words by name. */
export function heldNodes(store: ReturnType<typeof createMarkStore>) {
  const out = []
  for (let seq = store.laid - store.count; seq < store.laid; seq++) {
    const index = seq % store.capacity,
      at = index * MARK_NODE_WORDS,
      n = store.nodes!
    out.push({
      index,
      point: [n[at + MARK_NODE.x], n[at + MARK_NODE.y], n[at + MARK_NODE.z]],
      halfWidth: n[at + MARK_NODE.halfWidth],
      rubber: n[at + MARK_NODE.rubber],
      print: n[at + MARK_NODE.print],
      birth: n[at + MARK_NODE.birth],
      tread: n[at + MARK_NODE.tread],
      previous: n[at + MARK_NODE.previous],
    })
  }
  return out
}

/** The four wheels of a car at `x` along x, a pair 1.6 m apart, the front pair 2.5 m ahead. */
export const carAt = (x: number) => (w: number) => ({
  x: x + (w < 2 ? 1.25 : -1.25),
  z: w % 2 ? 0.8 : -0.8,
})
