/**
 * The fixed bays of the dense geometry (`dense-geometry.ts`), laid once at the first lay, each a
 * group of its own: the cracks, the popping turntable, the seams west of the avenue; the thin and
 * disconnected, the thin walls, the stacked layers, the very large beside the very small east of
 * it. Each bay's content repeated at a few distances, so what it tests is seen near and far at
 * once. Metres, the avenue down −z from the origin.
 */
import type { ChartNode, ChartWorld, Vec3 } from './chart.ts'
import { avenueShape, type Shapes } from './denseGeometryAvenue.ts'
import type { DenseKit, DenseNode } from './denseGeometryMake.ts'
import { denseGeometryHash } from './denseGeometryNoise.ts'
import {
  CRACK_PUSH,
  denseGeometryFacetedBox,
  denseGeometryGround,
  denseGeometryGroundAt,
  denseGeometryLongWall,
  denseGeometrySeamSphere,
  denseGeometrySheet,
  denseGeometrySphere,
} from './denseGeometryShapes.ts'
import {
  denseGeometryBolt,
  denseGeometryBowl,
  denseGeometryGrass,
  denseGeometryHollowBox,
  denseGeometryLeaves,
  denseGeometrySheets,
  denseGeometryShells,
  denseGeometryTwigs,
  denseGeometryWood,
} from './denseGeometryThinShapes.ts'

/** Where the cracks' great sphere stands, and its wavy sheet; where the popping knot turns. */
export const CRACK_SPHERE_AT: Vec3 = [-45, 6, -110]
const SHEET_AT: Vec3 = [-32.5, 0, -75]
export const TURNTABLE_AT: Vec3 = [-20, 3, -50]
/** Where the tree stands, among its grass. */
export const TREE_AT: Vec3 = [27, 0, -16]

/** A group put in `world`'s scene, named for the bay it holds. */
function bay(world: ChartWorld, kit: DenseKit, name: string) {
  const group = kit.engine.object.group()
  group.name = name
  world.scene.add(group)
  return group as DenseNode
}

/** The cracks: the wavy sheet and the great sphere, each filling the screen as the camera glides
 *  low across them, their patches' borders crossing detail thresholds. */
function cracks(world: ChartWorld, kit: DenseKit) {
  const group = bay(world, kit, 'cracks')
  kit.put(group, denseGeometrySheet(kit.engine), kit.paint('#7d8f6a', 0.8), SHEET_AT)
  const sphere = denseGeometrySphere(kit.engine, CRACK_PUSH, 256, 128)
  kit.put(group, sphere, kit.paint('#a8927a', 0.6), CRACK_SPHERE_AT)
}

/** The popping turntable: the avenue's first knot, half as large again, turning slowly where the
 *  dolly walks toward it and away: its node, which turns. */
function turntable(world: ChartWorld, kit: DenseKit, shapes: Shapes) {
  const group = bay(world, kit, 'popping')
  const knot = kit.put(
    group,
    avenueShape(kit, shapes, 'knot', 0),
    kit.paint('#8f9aa6', 0.45, 0.6),
    TURNTABLE_AT,
    [0, 0, 0],
    1.5,
  )
  knot.name = 'turntable'
  return knot
}

/** The seams: a sphere whose halves wear two materials, a box of hard edges, at 6, 40 and 160 m. */
function seams(world: ChartWorld, kit: DenseKit) {
  const group = bay(world, kit, 'seams')
  const sphere = denseGeometrySeamSphere(kit.engine)
  const halves = [kit.paint('#b5452f', 0.5), kit.paint('#2f6db5', 0.3, 0.8)]
  const box = denseGeometryFacetedBox(kit.engine)
  for (const z of [-6, -40, -160]) {
    kit.put(group, sphere, halves, [-12, 1.2, z])
    kit.put(group, box, kit.paint('#d6d0c4', 0.4), [-15.5, 0.8, z], [0, 0.6, 0])
  }
}

/** The thin and disconnected: the tree of separate leaves on its boughs, the bush of twigs, at 0, 75
 *  and 300 m past the near one; the grass round the near tree, nine patches of one content. */
function thin(world: ChartWorld, kit: DenseKit) {
  const group = bay(world, kit, 'thin')
  const { engine, paint, put } = kit
  const [wood, leaves, twigs] = [
    denseGeometryWood(engine),
    denseGeometryLeaves(engine),
    denseGeometryTwigs(engine),
  ]
  const leaf = paint('#4f7a2e', 0.7, 0, true)
  for (const back of [0, -75, -300]) {
    const [x, , z] = TREE_AT
    put(group, wood, paint('#5b4433', 0.9), [x, 0, z + back])
    put(group, leaves, leaf, [x, 0, z + back])
    put(group, twigs, paint('#6b5a44', 0.9), [x + 6, 0, z + 8 + back])
  }
  const grass = denseGeometryGrass(engine)
  const blade = paint('#6f8f3a', 0.8, 0, true)
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      put(group, grass, blade, [TREE_AT[0] + 10 * i, 0, TREE_AT[2] + 2 + 10 * j])
}

/** The thin walls and the stacked layers: the hollow box and the bowl of 1 cm walls at 6 to 300 m;
 *  the hundred sheets and the nested shells near and at 100 m. */
function layers(world: ChartWorld, kit: DenseKit) {
  const group = bay(world, kit, 'layers')
  const { engine, paint, put } = kit
  const [box, bowl] = [denseGeometryHollowBox(engine), denseGeometryBowl(engine)]
  for (const z of [-6, -30, -100, -300]) {
    put(group, box, paint('#c9c2b0', 0.6), [46, 0, z], [0, 0.4, 0])
    put(group, bowl, paint('#b07a52', 0.5), [48.5, 0.5, z])
  }
  const [sheets, shells] = [denseGeometrySheets(engine), denseGeometryShells(engine)]
  for (const z of [-8, -100]) {
    put(group, sheets, paint('#d9d4c8', 0.7), [56, 0.02, z])
    put(group, shells, paint('#8aa0b0', 0.35, 0.5), [59.5, 0.6, z])
  }
}

/** The very large beside the very small: the kilometre wall facing the avenue 150 m east of it, the
 *  ground of fine relief, and on its near corner 300 pebbles of 1 to 4 cm, four contents
 *  instanced, and 200 bolts of a centimetre lying on their sides, one content instanced. */
function largeAndSmall(world: ChartWorld, kit: DenseKit) {
  const group = bay(world, kit, 'scales')
  const { engine, paint, put } = kit
  put(
    group,
    denseGeometryLongWall(engine),
    paint('#a59a8a', 0.85),
    [150, 6, -510],
    [0, -Math.PI / 2, 0],
  )
  const groundAt: Vec3 = [115, 0, -30]
  put(group, denseGeometryGround(engine), paint('#86775f', 0.9), groundAt)
  // A small thing `k` of `seed` on the ground's near corner, its own place on its relief.
  const onGround = (seed: number, k: number, lift: number): Vec3 => {
    const x = -18 + 10 * denseGeometryHash(seed, 2 * k),
      z = 8 + 10 * denseGeometryHash(seed, 2 * k + 1)
    return [groundAt[0] + x, denseGeometryGroundAt(x, z) + lift, groundAt[2] + z]
  }
  const pebble = paint('#8c8680', 0.6)
  for (let j = 0; j < 4; j++) {
    // A pebble of a centimetre, laid 75 times at 1 to 4 cm.
    const push = { seed: 2000 + j, radius: 0.01, amplitude: 0.3, frequency: 1.5 }
    kit.many(group, denseGeometrySphere(engine, push, 12, 8), pebble, 75, (k) => {
      const size = 0.5 + 1.5 * denseGeometryHash(606 + j, k)
      const turn: Vec3 = [0, 6.283 * denseGeometryHash(610 + j, k), 0]
      return { at: onGround(607 + j, k, 0.005 * size), turn, size }
    })
  }
  const steel = paint('#b8bcc2', 0.3, 1)
  kit.many(group, denseGeometryBolt(engine), steel, 200, (k) => ({
    at: onGround(608, k, 0.008),
    turn: [0, 6.283 * denseGeometryHash(609, k), Math.PI / 2],
    size: 1,
  }))
}

/** Every fixed bay, laid in `world`: the node that turns, which `animate` turns. */
export function denseGeometryBays(world: ChartWorld, kit: DenseKit, shapes: Shapes): ChartNode {
  cracks(world, kit)
  seams(world, kit)
  thin(world, kit)
  layers(world, kit)
  largeAndSmall(world, kit)
  return turntable(world, kit, shapes)
}
