/**
 * THE FAR DISTRICT'S CELLS (`far-district.ts`): a grid of 128 m cells, the compiled world's own
 * main grid, fourteen along the street and up to six rows on each side of it. Each cell wears its
 * own strong colour — its block of flats and its rooms' back walls —, two neighbours never alike,
 * so a proxy standing for the wrong cell, or a cell that failed to arrive, shows at once. Every
 * cell holds its ground and seams (`farDistrictStreet.ts`), a block of flats and a house of rooms
 * facing the street (`farDistrictBuildings.ts`); three cells hold a glass tower, one a bright
 * orange block. A cell is made the first time a load shows it, then shown or hidden; its relief by
 * tiers likewise.
 */
import { wrap } from '../../../packages/math/src/scalar/reals.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import type { ChartEngine } from './chart.ts'
import {
  FLATS,
  ROOMS,
  farDistrictFlats,
  farDistrictRooms,
  type FarDistrictPart,
} from './farDistrictBuildings.ts'
import {
  CELL,
  farDistrictBright,
  farDistrictGround,
  farDistrictTower,
} from './farDistrictStreet.ts'
import {
  farDistrictHash,
  type FarDistrictPaints,
  type FarDistrictShapes,
} from './farDistrictShapes.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'

/** The cells along the street, from the kerb to the lake's quay; the most rows on each side. */
export const ALONG = 14
export const MOST_ROWS = 6
/** The relief tiers of a block of flats (`farDistrictFlats`). */
export const TIERS = 4

/** The cells' strong colours, sRGB; a cell takes the one its place names (`colourOf`). */
const COLOURS = [
  '#e6194b',
  '#3cb44b',
  '#ffe119',
  '#4363d8',
  '#f58231',
  '#911eb4',
  '#46f0f0',
  '#f032e6',
  '#bcf60c',
  '#008080',
  '#9a6324',
  '#800000',
] as const
/** The floors a block of flats may have. */
const FLOORS = [5, 8, 12, 16] as const
/** The cells that hold a glass tower, and the one that holds the bright block, by `i,j`. */
const TOWERS = new Set(['0,4', '-1,5', '0,6'])
const BRIGHT = '0,9'

/** The colour of cell `i`, `j`: a step of five across and two along out of twelve, whose sum and
 *  difference are no multiple of twelve either, so that no two neighbours, side by side or corner
 *  to corner, share one. */
export const colourOf = (i: number, j: number) => COLOURS[wrap(i * 5 + j * 2, 12)]!

/** A cell made: its group, and its nodes of relief, each with the parent it stands in. */
interface Cell {
  readonly group: Object3D
  readonly tiered: readonly { parent: Object3D; node: Object3D; tier: number }[]
}

/** Adds `node` to `parent` or takes it out, only where it is not so already. */
function farDistrictPut(parent: Object3D, node: Object3D, shown: boolean) {
  if (shown && node.parent !== parent) parent.add(node)
  if (!shown && node.parent === parent) parent.remove(node)
}

/** The district's cells in `root`, made with `engine`'s families, its `shapes` and `paints`. */
export function farDistrictCells(
  root: Object3D,
  { object }: Pick<ChartEngine, 'object'>,
  shapes: FarDistrictShapes,
  paints: FarDistrictPaints,
) {
  const made = new Map<string, Cell>()
  /** The nodes of `parts` in `parent`, the tier-0 ones added, the others handed back. */
  const wear = (parent: Object3D, parts: readonly FarDistrictPart[], colour: string) =>
    parts.flatMap(({ tier, paint, key, boxes }) => {
      const node = object.mesh(
        shapes(key, boxes),
        paint === 'cell' ? paints.colour(colour) : paints.of(paint),
      )
      if (tier === 0) parent.add(node)
      return tier === 0 ? [] : [{ parent, node, tier }]
    })
  /** A building of `parts` at `x`, `z` of the cell's side frame, its front facing the street. */
  const building = (
    cell: Object3D,
    parts: readonly FarDistrictPart[],
    colour: string,
    at: [number, number],
  ) => {
    const group = object.group()
    group.position.set(at[0], 0, at[1])
    group.rotation.y = -HALF_PI
    cell.add(group)
    return wear(group, parts, colour)
  }
  /** Cell `i`, `j`: its side frame at its edge nearer the street, turned for the left side. */
  const make = (i: number, j: number): Cell => {
    const group = object.group()
    const left = i < 0
    group.position.set(left ? (i + 1) * CELL : i * CELL, 0, -CELL * j - CELL / 2)
    group.rotation.y = left ? Math.PI : 0
    const colour = colourOf(i, j)
    const floors = FLOORS[farDistrictHash(i, j) % FLOORS.length]!
    const street = i === 0 || i === -1
    wear(group, farDistrictGround(street, (i + j) % 2 !== 0), colour)
    const key = `${i},${j}`
    if (TOWERS.has(key)) wear(group, farDistrictTower(), colour)
    if (key === BRIGHT) wear(group, farDistrictBright(), colour)
    const tiered = [
      ...building(group, farDistrictFlats(floors), colour, [20 + FLATS.depth / 2, 32]),
      ...building(group, farDistrictRooms(), colour, [20 + ROOMS.depth / 2, -32]),
    ]
    return { group, tiered }
  }
  return {
    /** Shows `rows` rows of cells on each side and the first `tiers` tiers of relief in each. */
    lay(rows: number, tiers: number) {
      for (let j = 0; j < ALONG; j++)
        for (let r = 0; r < MOST_ROWS; r++)
          for (const i of [r, -1 - r]) {
            const key = `${i},${j}`
            const shown = r < rows
            let cell = made.get(key)
            if (!cell) {
              if (!shown) continue
              made.set(key, (cell = make(i, j)))
            }
            farDistrictPut(root, cell.group, shown)
            for (const { parent, node, tier } of cell.tiered)
              farDistrictPut(parent, node, tier < tiers)
          }
    },
  }
}
