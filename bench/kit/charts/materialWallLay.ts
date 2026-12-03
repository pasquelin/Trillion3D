// How the material wall is laid (`material-wall.ts`): its twelve bays on two tiers of six, each a
// grid of `side` by `side` cells before what stands behind it, the whole section repeated along the
// wall. Every node is made the first time a load asks for it and kept: a lower load takes it out of
// its parent, a higher one puts it back and paints it for its new cell.
import type { ChartEngine, Vec3 } from './chart.ts'
import {
  materialWallBumps,
  materialWallCutPlane,
  materialWallGrooves,
  materialWallLeaf,
  materialWallMaps,
} from './materialWallShapes.ts'
import {
  MATERIAL_WALL_LOBES,
  type MaterialWallBay,
  type MaterialWallKit,
} from './materialWallLobes.ts'
import { FURNACE_GROUPS, MATERIAL_WALL_MATTER } from './materialWallMatter.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'

/** A node a section holds — a mesh, a lamp, a group —, and what holds it: the scene or a group. */
type Group = ReturnType<ChartEngine['object']['group']>
type MaterialWallObject = Parameters<Group['add']>[0]
/** What holds a bay's nodes: a group, or the scene. */
interface Parent {
  add(node: MaterialWallObject): unknown
  remove(node: MaterialWallObject): unknown
}

/** Every bay, in the wall's order: the lobes on the lower tier, matter on the upper. */
export const MATERIAL_WALL_BAYS: readonly MaterialWallBay[] = [
  ...MATERIAL_WALL_LOBES,
  ...MATERIAL_WALL_MATTER,
]

/** A bay's grid, metres a side; the step from one bay to the next; the bays a tier; the height of
 *  each tier's middle; the step from one section of the wall to the next, along x. */
const GRID = 2.4
const BAY_STEP = 2.8
const A_TIER = 6
const TIER_Y = [1.7, 4.5]
const SECTION_STEP = 18

/** The middle of bay `b`'s grid in the first section, its cells' middles at z = 0. */
export const materialWallBayAt = (b: number): Vec3 => [
  ((b % A_TIER) - (A_TIER - 1) / 2) * BAY_STEP,
  TIER_Y[Math.floor(b / A_TIER)]!,
  0,
]

/** The grid's side at `load`: 3 at the least, one more a step, 9 at most — as many spheres as a
 *  shelf holds —; the sections of the wall: one, then one more a step past the grid's most. */
const materialWallSide = (load: number) => Math.min(2 + Math.round(load), 9)
const materialWallSectionCount = (load: number) => Math.max(1, Math.round(load) - 6)

/** The radius of a cell's sphere and disc before the cell's scale, metres. */
const CELL_RADIUS = 0.42
/** The front of the board behind a grid, z: clear by 3 cm of the deepest cell, a sphere of the
 *  least load's grid, the largest; the board's depth; the card's stripes 5 mm before its face. */
const BOARD_FRONT = -((CELL_RADIUS * GRID) / materialWallSide(1) + 0.03)
const BOARD_DEPTH = 0.05
const STRIPES_Z = BOARD_FRONT + 0.005

/** The nodes `make` makes, the first `count` of which stand in `parent`: each made the first time a
 *  count asks for it, taken out when a lower count leaves it — `shownNodes` of `room.ts` for any
 *  parent, a group's too. */
function materialWallShown<T extends MaterialWallObject>(parent: Parent, make: (k: number) => T) {
  const nodes: T[] = []
  const shown = {
    nodes: nodes as readonly T[],
    count: 0,
    show(count: number) {
      while (nodes.length < count) nodes.push(make(nodes.length))
      for (; shown.count < count; shown.count++) parent.add(nodes[shown.count]!)
      for (; shown.count > count; shown.count--) parent.remove(nodes[shown.count - 1]!)
    },
  }
  return shown
}

/** The shapes the bays wear (`MaterialWallKit`), made once; the pictures where `texture` is handed. */
export function materialWallKit(engine: ChartEngine): MaterialWallKit {
  const { geometry } = engine
  const plates = (shape: ReturnType<typeof geometry.plane>) => shape.scale(0.9, 0.9, 0.9)
  const shapes = {
    sphere: geometry.sphere(CELL_RADIUS, 64, 32),
    disc: geometry.cylinder(CELL_RADIUS, CELL_RADIUS, 0.04, 64).rotateX(HALF_PI),
    strip: geometry.box(0.86, 0.2, 0.05),
    block: geometry.box(0.7, 0.7, 0.5),
    leaf: materialWallLeaf(geometry),
    bumps: plates(materialWallBumps(geometry)),
    grooves: plates(materialWallGrooves(geometry)),
    // Holes of geometry where no picture is made: a square every third quad of every third row.
    sheet: plates(
      engine.texture
        ? geometry.plane(1, 1)
        : materialWallCutPlane(geometry, 24, 24, (c, r) => c % 3 !== 1 || r % 3 !== 1),
    ),
    panel: geometry.box(1, 1, 1),
    // The card's twenty stripes: a unit plane keeping every other row of its quads.
    stripes: materialWallCutPlane(geometry, 1, 40, (_, row) => row % 2 === 0),
  }
  return { engine, shapes, maps: materialWallMaps(engine.texture) }
}

/** The shared matter of what stands behind and under the grids: a dark board, the card's white and
 *  its stripes, a ledge, the furnace's glowing walls — black, so no lamp adds to their glow. */
function backMatter({ material }: ChartEngine) {
  return {
    board: material.meshStandard({ color: 0x2a2c30, roughness: 0.8 }),
    card: material.meshStandard({ color: 0xf2f2f2, roughness: 0.9 }),
    stripes: material.meshStandard({ color: 0x0a0a0a, roughness: 0.9 }),
    ledge: material.meshStandard({ color: 0x6b5a48, roughness: 0.6 }),
    furnace: material.meshStandard({
      color: 0x000000,
      roughness: 1,
      emissive: 0xffffff,
      emissiveIntensity: 0.5,
      side: 'double',
    }),
  }
}
type BackMatter = ReturnType<typeof backMatter>
type Matter = BackMatter[keyof BackMatter]

/** A node of `shape` (the unit panel by default) wearing `matter`, scaled by `size`, at `at`. */
function panel(
  kit: MaterialWallKit,
  matter: Matter,
  size: Vec3,
  at: Vec3,
  shape = kit.shapes.panel,
) {
  const node = kit.engine.object.mesh(shape, matter)
  node.scale.set(...size)
  node.position.set(...at)
  return node
}

/** What stands behind bay `bay`, whose grid's middle is `at`: a board, or a white card and its
 *  stripes, clear of every cell before it (`BOARD_FRONT`); the furnace's box, closed round the grid;
 *  or, open, a lamp behind it (`backlight`). */
function backOf(
  kit: MaterialWallKit,
  matter: BackMatter,
  bay: MaterialWallBay,
  [x, y]: Vec3,
  backlight: () => MaterialWallObject,
): MaterialWallObject[] {
  const board = (paint: Matter) =>
    panel(kit, paint, [GRID + 0.2, GRID + 0.2, BOARD_DEPTH], [x, y, BOARD_FRONT - BOARD_DEPTH / 2])
  if (bay.back === 'board') return [board(matter.board)]
  if (bay.back === 'card') {
    const { stripes } = kit.shapes
    return [
      board(matter.card),
      panel(kit, matter.stripes, [GRID, GRID, 1], [x, y, STRIPES_Z], stripes),
    ]
  }
  if (bay.back === 'furnace') {
    const box = panel(kit, matter.furnace, [GRID + 0.4, GRID + 0.4, 3], [x, y, 0.2])
    box.lightGroups = FURNACE_GROUPS
    return [box]
  }
  const lamp = backlight()
  lamp.position.set(x, y, -1.1)
  return [lamp]
}

/** One bay of a section, whose grid's middle is `at`: how its cells and its ledges are shown,
 *  placed and painted for a grid of `side`. */
function bayCells(
  kit: MaterialWallKit,
  ledge: Matter,
  section: Parent,
  bay: MaterialWallBay,
  at: Vec3,
) {
  const cells = materialWallShown(section, (k) => bay.make(kit, k))
  const ledges = materialWallShown(section, () => panel(kit, ledge, [GRID + 0.1, 0.03, 0.3], at))
  return (side: number) => {
    const step = GRID / side
    const across = (i: number) => (i - (side - 1) / 2) * step
    cells.show(side * side)
    for (let k = 0; k < side * side; k++) {
      const column = k % side,
        row = Math.floor(k / side)
      const node = cells.nodes[k]!
      node.position.set(at[0] + across(column), at[1] + across(row), 0)
      node.scale.set(step, step, step)
      bay.paint(node, { u: column / (side - 1), v: row / (side - 1), k, side })
    }
    // Each ledge's top just under its row's spheres, 0.42 of a cell below their middles.
    ledges.show(bay.ledges ? side : 0)
    for (let row = 0; row < ledges.count; row++)
      ledges.nodes[row]!.position.set(at[0], at[1] + across(row) - 0.42 * step - 0.015, 0)
  }
}

/** The wall in `scene`: its sections along x, each a group of the twelve bays and what stands
 *  behind them, each open bay's lamp made by `backlight`. Hands back how to lay a load. */
export function materialWallLaid(
  kit: MaterialWallKit,
  scene: Parent,
  backlight: () => MaterialWallObject,
) {
  const matter = backMatter(kit.engine)
  const lays: ((side: number) => void)[] = []
  const sections = materialWallShown(scene, (s) => {
    const section = kit.engine.object.group()
    section.position.x = s * SECTION_STEP
    const bays = MATERIAL_WALL_BAYS.map((bay, b) => {
      const at = materialWallBayAt(b)
      for (const node of backOf(kit, matter, bay, at, backlight)) section.add(node)
      return bayCells(kit, matter.ledge, section, bay, at)
    })
    lays.push((side) => bays.forEach((lay) => lay(side)))
    return section
  })
  return (load: number) => {
    const side = materialWallSide(load)
    sections.show(materialWallSectionCount(load))
    for (let s = 0; s < sections.count; s++) lays[s]!(side)
  }
}
