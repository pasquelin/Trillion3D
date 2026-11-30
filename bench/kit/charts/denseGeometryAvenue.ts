/**
 * What the load lays in the dense geometry (`dense-geometry.ts`), each content made the first time
 * a load shows it, and once: the avenue, rows of dense contents repeated at 31 stops from 2 m to
 * 5 km, one content a row at the first loads — one cut, placed at every size at once —, the rows
 * arriving with the load, then finer variants alternating along each row; the crowd, one content of
 * 40 000 triangles laid by `object.instanced`, its placements about doubled at each step; the field
 * of small rocks, meshes of a few hundred triangles over a handful of contents, quiet and static,
 * which the run-time assemblies may merge cell by cell — instanced meshes they leave out.
 */
import type { ChartNode, ChartWorld } from './chart.ts'
import {
  denseGeometryOnce,
  type DenseKit,
  type DensePlacement,
  type DenseShape,
} from './denseGeometryMake.ts'
import { denseGeometryHash } from './denseGeometryNoise.ts'
import {
  denseGeometryAvenueShape,
  denseGeometrySphere,
  type AvenueKind,
} from './denseGeometryShapes.ts'
import { shownNodes } from './room.ts'

/** The avenue's rows: the kind each holds, where it stands across, the height of its middle, its
 *  colour. */
const ROWS: readonly { kind: AvenueKind; x: number; y: number; colour: string; from: number }[] = [
  { kind: 'sphere', x: -7.5, y: 1.2, colour: '#b98d68', from: 1 },
  { kind: 'knot', x: -2.5, y: 1.9, colour: '#8f9aa6', from: 1 },
  { kind: 'lathe', x: 2.5, y: 0, colour: '#c7b48a', from: 2 },
  { kind: 'relief', x: 7.5, y: 1.2, colour: '#9c8f83', from: 3 },
]
/** The stops along the avenue: the first 2 m down it, each 1.3 times as far as the one before, the
 *  last past 5 km. */
export const AVENUE_STOPS = 31
export const avenueDepth = (stop: number) => -2 * 1.3 ** stop

/** The most load. The variants each row alternates along its stops at `load`: one till the rows
 *  are all there, then one finer variant more a step. */
export const MOST_LOAD = 6
export const avenueVariants = (load: number) => Math.max(1, load - 2)
/** The crowd's placements at each load, from the least: about twice as many a step. */
export const CROWD = [300, 700, 1600, 3600, 8000, 18_000] as const
/** The small rocks' meshes at `load`, twice as many a step, and their distinct contents, half as
 *  many again a step. */
export const rockMeshes = (load: number) => 48 * 2 ** (load - 1)
export const ROCK_CONTENTS = [8, 12, 18, 27, 40, 60] as const

/** The avenue's contents, made once a kind and a variant, which the bays share. */
export type Shapes = ReturnType<typeof denseGeometryOnce<DenseShape>>

/** The avenue's content of `kind` and variant `v`, made the first time it is asked. */
export const avenueShape = (kit: DenseKit, shapes: Shapes, kind: AvenueKind, v: number) =>
  shapes(`${kind}/${v}`, () => denseGeometryAvenueShape(kit.engine, kind, v))

/** The avenue: a mesh a row and a stop, made when its row first arrives; laid for a load, the
 *  rows arrived in the scene, the others out of it, the stop `k` of a row wearing its kind's
 *  variant `k` modulo the variants of the load (`avenueVariants`). */
function avenue(world: ChartWorld, kit: DenseKit, shapes: Shapes) {
  const nodes: ChartNode[][] = ROWS.map(() => [])
  return (load: number) => {
    const variants = avenueVariants(load)
    for (const [r, { kind, x, y, colour, from }] of ROWS.entries()) {
      const row = nodes[r]!
      if (load < from) {
        for (const node of row) world.scene.remove(node)
        continue
      }
      for (let k = 0; k < AVENUE_STOPS; k++) {
        const shape = avenueShape(kit, shapes, kind, k % variants)
        const look = kit.paint(colour, 0.6)
        const node = (row[k] ??= kit.put(world.scene, shape, look, [x, y, avenueDepth(k)]))
        node.name = 'avenue'
        node.geometry = shape
        world.scene.add(node)
      }
    }
  }
}

/** Boulder `k`: over the plain west of the bays, from 80 m to 2.5 km down, 0.3 to 1.5 m across,
 *  half sunk, turned its own way about y. */
function boulderAt(k: number): DensePlacement {
  const h = (salt: number) => denseGeometryHash(505, k * 4 + salt)
  const size = 0.3 + 1.2 * h(2) ** 2
  return {
    at: [-80 - 620 * h(0), size * 0.45, -110 - 2400 * h(1)],
    turn: [0, 6.283 * h(3), 0],
    size,
  }
}

/** The crowd: a noise sphere of 40 000 triangles laid `CROWD` times as one instanced mesh, each
 *  placement culled and its detail chosen on its own. */
function crowd(world: ChartWorld, kit: DenseKit) {
  const push = { seed: 500, radius: 1, amplitude: 0.15, frequency: 1.6 }
  const shape = denseGeometrySphere(kit.engine, push, 200, 100)
  const look = kit.paint('#8a8178', 0.85)
  const many = kit.many(world.scene, shape, look, CROWD[CROWD.length - 1], boulderAt)
  many.name = 'boulders'
  return (load: number) => void (many.count = CROWD[load - 1]!)
}

/** The field of small rocks: `rockMeshes` meshes 30 cm across on a grid of 32 columns 90 cm apart
 *  east of the bays, mesh `k` wearing the rock `k` modulo `ROCK_CONTENTS`, each rock its own content
 *  of about 400 triangles, made the first time a load shows it. */
function rocks(world: ChartWorld, kit: DenseKit) {
  const look = kit.paint('#9a8f80', 0.8)
  const shapes = denseGeometryOnce<DenseShape>()
  const rock = (j: number) =>
    shapes(String(j), () => {
      const push = { seed: 1000 + j, radius: 0.15, amplitude: 0.25, frequency: 2.5 }
      return denseGeometrySphere(kit.engine, push, 18, 12)
    })
  const field = shownNodes(world, (k) => {
    const at = [62 + (k % 32) * 0.9, 0.1, -30 - Math.floor(k / 32) * 0.9] as const
    const node = kit.put(world.scene, rock(0), look, at)
    // Out of the scene till shown.
    world.scene.remove(node)
    node.name = 'rock'
    return node
  })
  return (load: number) => {
    field.show(rockMeshes(load))
    const contents = ROCK_CONTENTS[load - 1]!
    for (let k = 0; k < field.count; k++) field.nodes[k]!.geometry = rock(k % contents)
  }
}

/** What the load lays (`avenue`, `crowd`, `rocks`), made at the first lay. */
export function denseGeometryLoaded(world: ChartWorld, kit: DenseKit, shapes: Shapes) {
  const lays = [avenue(world, kit, shapes), crowd(world, kit), rocks(world, kit)]
  return (load: number) => {
    for (const lay of lays) lay(load)
  }
}
