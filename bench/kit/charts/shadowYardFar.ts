/**
 * The shadow yard's reach (`shadow-yard.ts`, bays 2 and 3). A colonnade a kilometre long runs into
 * the distance, −z, its columns' and its lintel's shadows crossing the ground to the east all the
 * way, and at the foot of its first column lie bolts and pebbles of one to three centimetres: the
 * finest level of the sun's clipmap and its coarsest in one image, the contact shadow under a pebble
 * and a column's shadow a kilometre off. Out on the open ground a post and a box stand under the low
 * sun, the ground nearly parallel to its light: their shadows stretch tens of metres, where a texel
 * of the map is drawn long across the ground and its edge stairs or swims.
 */
import { mulberry32 } from '../../../packages/math/src/sequence/random.ts'
import { HALF_PI, TAU } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from './chart.ts'
import type { Placement, YardKit } from './shadowYardKit.ts'

/** The colonnade's line, x, and where its first column stands, z; its columns' spacing, metres. */
export const COLONNADE_X = -46
export const COLONNADE_Z = -8
export const COLONNADE_SPACING = 6
/** The colonnade's columns: a kilometre of them. */
export const COLONNADE_COLUMNS = 167
/** The column's height and radius, metres; its base's side and height. */
export const COLUMN_HEIGHT = 5,
  COLUMN_RADIUS = 0.3,
  BASE_SIDE = 0.8,
  BASE_HEIGHT = 0.2
/** The bolts and the pebbles at the foot of the first column. */
const BOLTS = 40
const PEBBLES = 60
/** Where the small things lie: the ground just east of the first column and 1.3 m north of it
 *  (−z), clear of the shadow it and its base cast, which runs east and a little north: the patch's
 *  near edge stands a quarter of a metre north of that shadow's, its middle 1.2 m from the
 *  shadow's line. Their own contact shadows, not a column's, are what the close view reads. */
export const BOLTS_AT: Vec3 = [COLONNADE_X + 1, 0, COLONNADE_Z - 1.3]

const STONE = '#d9d2c3',
  IRON = '#5b5f63',
  PEBBLE = '#9a9286'

/** The columns, their bases and the lintel they carry, one instanced object each. */
function colonnade(kit: YardKit) {
  const { geometry } = kit.engine
  const columns: Placement[] = [],
    bases: Placement[] = [],
    lintel: Placement[] = []
  for (let k = 0; k < COLONNADE_COLUMNS; k++) {
    const z = COLONNADE_Z - k * COLONNADE_SPACING
    columns.push({ at: [COLONNADE_X, COLUMN_HEIGHT / 2, z] })
    bases.push({
      at: [COLONNADE_X, BASE_HEIGHT / 2, z],
      size: [BASE_SIDE, BASE_HEIGHT, BASE_SIDE],
    })
    if (k > 0)
      lintel.push({
        at: [COLONNADE_X, COLUMN_HEIGHT + 0.2, z + COLONNADE_SPACING / 2],
        size: [0.7, 0.4, COLONNADE_SPACING],
      })
  }
  const stone = kit.paint(STONE, 0.7)
  kit.crowd(geometry.cylinder(COLUMN_RADIUS, COLUMN_RADIUS, COLUMN_HEIGHT, 16), stone, columns)
  kit.crowd(kit.unit, stone, [...bases, ...lintel])
}

/** `count` copies of a small thing scattered over a square of 1.2 m round `BOLTS_AT`, `pose` giving
 *  each its size from `size`, a draw in [0, 1), and a yaw. */
function scatter(count: number, seed: number, pose: (size: number, yaw: number) => Placement) {
  const draw = mulberry32(seed)
  const placed: Placement[] = []
  for (let k = 0; k < count; k++) {
    const size = 0.01 + 0.02 * draw()
    const { at, turn, size: scale } = pose(size, draw() * TAU)
    placed.push({
      at: [BOLTS_AT[0] + (draw() - 0.5) * 1.2 + at[0], at[1], BOLTS_AT[2] + (draw() - 0.5) * 1.2],
      turn,
      size: scale,
    })
  }
  return placed
}

/** Where the bolts and the pebbles lie, each a copy of its crowd. */
export function shadowYardSmallThings() {
  // A bolt: a hexagonal shank of unit radius and length, laid along x and turned about y.
  const bolts = scatter(BOLTS, 7, (size, yaw) => ({
    at: [0, size * 0.25, 0],
    turn: [0, yaw, HALF_PI],
    size: [size * 0.25, size, size * 0.25],
  }))
  // A pebble: a unit sphere squashed, a little sunk into the ground.
  const pebbles = scatter(PEBBLES, 11, (size, yaw) => ({
    at: [0, size * 0.22, 0],
    turn: [0, yaw, 0],
    size: [size / 2, size * 0.3, size * 0.4],
  }))
  return { bolts, pebbles }
}

/** Hexagonal bolts lying on their side and flattened pebbles, one to three centimetres. */
function smallThings(kit: YardKit) {
  const { geometry } = kit.engine
  const { bolts, pebbles } = shadowYardSmallThings()
  kit.crowd(geometry.cylinder(1, 1, 1, 6), kit.paint(IRON, 0.35), bolts)
  kit.crowd(geometry.sphere(1, 8, 6), kit.paint(PEBBLE, 0.9), pebbles)
}

/** The long shadows: a post six metres tall and a two-metre box on the open ground. */
function longShadows(kit: YardKit) {
  const grey = kit.paint('#a7a7a7')
  kit.block([0.2, 6, 0.2], grey, [-36, 3, 26])
  kit.block([2, 2, 2], grey, [-36, 1, 30])
}

/** The colonnade and what lies at its foot, and the long shadows. */
export function shadowYardFar(kit: YardKit) {
  colonnade(kit)
  smallThings(kit)
  longShadows(kit)
  return {}
}
