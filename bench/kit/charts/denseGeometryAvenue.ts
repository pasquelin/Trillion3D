/**
 * What the load lays in the dense geometry (`dense-geometry.ts`): the avenue, four rows of dense
 * contents repeated from 2 m to 5 km, each row cycling through as many variants of its kind as the
 * load — so the load is the count of distinct dense contents, every one seen at every size at once;
 * the boulders, one dense content laid 8000 times a load by `object.instanced`; the field of small
 * rocks, 256 distinct meshes of under a thousand triangles a load, quiet and static, which the
 * run-time assemblies may merge cell by cell.
 */
import type { ChartNode, ChartWorld } from './chart.ts'
import { denseGeometryOnce, type DenseKit, type DenseShape } from './denseGeometryMake.ts'
import { denseGeometryHash } from './denseGeometryNoise.ts'
import {
  denseGeometryAvenueShape,
  denseGeometrySphere,
  type AvenueKind,
} from './denseGeometryShapes.ts'
import { shownNodes } from './room.ts'

/** The avenue's rows: the kind each holds, where it stands across, the height of its middle, its
 *  colour. */
const ROWS: readonly { kind: AvenueKind; x: number; y: number; colour: string }[] = [
  { kind: 'sphere', x: -7.5, y: 1.2, colour: '#b98d68' },
  { kind: 'knot', x: -2.5, y: 1.9, colour: '#8f9aa6' },
  { kind: 'lathe', x: 2.5, y: 0, colour: '#c7b48a' },
  { kind: 'relief', x: 7.5, y: 1.2, colour: '#9c8f83' },
]
/** The stops along the avenue: the first 2 m down it, each 1.3 times as far as the one before, the
 *  last past 5 km. */
export const AVENUE_STOPS = 31
export const avenueDepth = (stop: number) => -2 * 1.3 ** stop

/** The boulders a load lays, the most load, the rocks a load lays. */
export const BOULDERS_A_LOAD = 8000
export const MOST_LOAD = 6
export const ROCKS_A_LOAD = 256

/** The avenue's contents, made once a kind and a variant, which the bays share. */
export type Shapes = ReturnType<typeof denseGeometryOnce<DenseShape>>

/** The avenue's content of `kind` and variant `v`, made the first time it is asked. */
export const avenueShape = (kit: DenseKit, shapes: Shapes, kind: AvenueKind, v: number) =>
  shapes(`${kind}/${v}`, () => denseGeometryAvenueShape(kit.engine, kind, v))

/** The avenue: a mesh a row and a stop, made once; laid for a load, the stop `k` of a row wears its
 *  kind's variant `k` modulo the load. */
function avenue(world: ChartWorld, kit: DenseKit, shapes: Shapes) {
  const nodes: ChartNode[][] = []
  return (load: number) => {
    for (const [r, { kind, x, y, colour }] of ROWS.entries()) {
      nodes[r] ??= []
      for (let k = 0; k < AVENUE_STOPS; k++) {
        const shape = avenueShape(kit, shapes, kind, k % load)
        const look = kit.paint(colour, 0.6)
        const node = (nodes[r]![k] ??= kit.put(world.scene, shape, look, [x, y, avenueDepth(k)]))
        node.name = 'avenue'
        node.geometry = shape
      }
    }
  }
}

/** The place, the turn about y and the size of boulder `k`: over the plain west of the bays, from
 *  80 m to 2.5 km down, 0.3 to 1.5 m across, half sunk. */
function boulderAt(k: number) {
  const h = (salt: number) => denseGeometryHash(505, k * 4 + salt)
  const size = 0.3 + 1.2 * h(2) ** 2
  return { x: -80 - 620 * h(0), z: -110 - 2400 * h(1), size, yaw: 6.283 * h(3) }
}

/** The boulders: the avenue's first noise sphere laid `BOULDERS_A_LOAD` times a load as one
 *  instanced mesh, each placement culled and its detail chosen on its own. */
function boulders(world: ChartWorld, kit: DenseKit, shapes: Shapes) {
  const { math, object } = kit.engine
  const capacity = BOULDERS_A_LOAD * MOST_LOAD
  const look = kit.paint('#8a8178', 0.85)
  const many = object.instanced(avenueShape(kit, shapes, 'sphere', 0), look, capacity)
  const matrices = new Float32Array(capacity * 16)
  const matrix = math.matrix4(),
    turn = math.quaternion(),
    up = math.vector3(0, 1, 0),
    where = math.vector3(),
    scale = math.vector3()
  for (let k = 0; k < capacity; k++) {
    const { x, z, size, yaw } = boulderAt(k)
    turn.setFromAxisAngle(up, yaw)
    matrix.compose(where.set(x, size * 0.45, z), turn, scale.set(size, size, size))
    matrices.set(matrix.elements, k * 16)
  }
  many.setMatrices(matrices)
  many.name = 'boulders'
  world.scene.add(many)
  return (load: number) => void (many.count = BOULDERS_A_LOAD * load)
}

/** The field of small rocks: rock `k` its own content of a few hundred triangles, 30 cm across, on
 *  a grid of 32 columns 90 cm apart east of the bays, made the first time a load shows it. */
function rocks(world: ChartWorld, kit: DenseKit) {
  const look = kit.paint('#9a8f80', 0.8)
  const field = shownNodes(world, (k) => {
    const push = { seed: 1000 + k, radius: 0.15, amplitude: 0.25, frequency: 2.5 }
    const shape = denseGeometrySphere(kit.engine, push, 18, 12)
    const node = kit.put(world.scene, shape, look, [
      62 + (k % 32) * 0.9,
      0.1,
      -30 - Math.floor(k / 32) * 0.9,
    ])
    // Out of the scene till shown.
    world.scene.remove(node)
    node.name = 'rock'
    return node
  })
  return (load: number) => field.show(ROCKS_A_LOAD * load)
}

/** What the load lays (`avenue`, `boulders`, `rocks`), made at the first lay. */
export function denseGeometryLoaded(world: ChartWorld, kit: DenseKit, shapes: Shapes) {
  const lays = [avenue(world, kit, shapes), boulders(world, kit, shapes), rocks(world, kit)]
  return (load: number) => {
    for (const lay of lays) lay(load)
  }
}
