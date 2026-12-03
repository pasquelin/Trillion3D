/**
 * The bays of the indirect light's hard chart (`bounce-rooms.ts`) that open on the yard: the light
 * that enters them is the sun's patch on their floor and the yard's bounce, and what they test is
 * how that light travels on — round corners, onto a large flat wall, under a table —, and how it
 * follows what moves. Each takes its building's kit, the inner left face of its bay along x and
 * its building's variant.
 */
import type { Vec3 } from './chart.ts'
import {
  bounceRoomsShell,
  bounceRoomsWallZ,
  DEPTH,
  FLOOR,
  HEIGHT,
  WALL,
  WHITE,
  type BounceRoomsKit,
  type BounceRoomsVariant,
} from './bounceRoomsShell.ts'
import { ROOM } from './bounceRoomsSealed.ts'
import { HALF_PI, TAU } from '../../../packages/math/src/constants.ts'

/** The S corridor's cells, `CELL` wide along x and deep along z, by column and row, row 0 at the
 *  front: in at the first column's front, back, across, forward to a dead end. */
const CELL: readonly [number, number] = [1.2, 1.25]
const S_CELLS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 3],
  [2, 3],
  [2, 2],
  [2, 1],
  [2, 0],
]
/** The S corridor's width inside: three columns. */
export const S_WIDTH = 3 * CELL[0]
/** The moving suite: two rooms side by side, a partition between; its whole inner width. */
export const SUITE = 2 * ROOM + WALL
/** The hall: its inner width and height. */
export const HALL = { width: 8, height: 4 }
/** The travelling lamp's height, half way, period in seconds; the door's and the panel's periods;
 *  the panel's half way. */
const LAMP = { y: 1.4, reach: 2.6, period: 12, candelas: 25, radius: 0.04 }
const DOOR_PERIOD = 8
const PANEL = { period: 9, reach: 1.3 }

/** The x of `column`'s left and the z of `row`'s front, the bay's left face at `x0`. */
const cellAt = (x0: number, [column, row]: readonly [number, number]) =>
  [x0 + column * CELL[0], -row * CELL[1]] as const

/** TWO CORNERS: an S-shaped corridor, in at its first column, back, across, forward to a dead end
 *  near the front. The sun reaches the floor of its mouth alone; past the first corner the light
 *  has bounced once, past the second twice. Its far end must be dimly and evenly lit, never
 *  black, and never lit by light through its walls. Each cell walled where its neighbour is no
 *  cell, the mouth excepted; the walls run a thickness past their ends, closing every corner. */
export function sCorridor(kit: BounceRoomsKit, x0: number) {
  const has = (column: number, row: number) => S_CELLS.some(([c, r]) => c === column && r === row)
  const [w, d] = CELL
  for (const cell of S_CELLS) {
    const [column, row] = cell
    const [x, z] = cellAt(x0, cell)
    if (!has(column - 1, row)) kit.box([x - WALL, 0, z - d - WALL], [x, HEIGHT, z + WALL], WHITE)
    if (!has(column + 1, row))
      kit.box([x + w, 0, z - d - WALL], [x + w + WALL, HEIGHT, z + WALL], WHITE)
    if (!has(column, row + 1))
      kit.box([x - WALL, 0, z - d - WALL], [x + w + WALL, HEIGHT, z - d], WHITE)
    if (!has(column, row - 1) && (column > 0 || row > 0))
      kit.box([x - WALL, 0, z], [x + w + WALL, HEIGHT, z + WALL], WHITE)
    kit.box([x, 0, z - d], [x + w, 0.01, z], FLOOR)
  }
  kit.box([x0 - WALL, HEIGHT, -DEPTH - WALL], [x0 + S_WIDTH + WALL, HEIGHT + WALL, WALL], WHITE)
}

/** A travelling lamp: a point light and the small bulb that shows it, moved by `along` along x at
 *  `z`, a pure function of the time. Its bulb casts no shadow: the lamp does not shade itself. */
function travellingLamp(kit: BounceRoomsKit, z: number, along: (time: number) => number) {
  const lamp = kit.cast(
    kit.engine.light.point({
      color: '#ffe2b8',
      intensity: LAMP.candelas,
      intensityUnits: 'candelas',
      radius: LAMP.radius,
    }),
  )
  const bulb = kit.glow([0, 0, 0], LAMP.radius, '#ffe2b8', 20)
  kit.movers.push((time) => {
    const x = along(time)
    lamp.position.set(x, LAMP.y, z)
    bulb.position.set(x, LAMP.y, z)
  })
}

/** WHAT MOVES: two rooms opening on the yard through a partition's doorway. The left room's door
 *  swings open and shut on the clock, the sun's patch on its floor coming and going; a lamp
 *  travels from one room to the other through the partition's doorway; a coloured panel slides
 *  along the right room's back wall. The bounce must follow each without lag and leave nothing
 *  where it was: no glow left in the room the lamp left, no tint where the panel stood. */
export function movingSuite(kit: BounceRoomsKit, x0: number, variant: BounceRoomsVariant) {
  const { phase } = variant
  bounceRoomsShell(kit, {
    x0,
    width: SUITE,
    holes: {
      front: [
        [1.2, 2.2, 0, 2.1],
        [SUITE - 2.6, SUITE - 1.4, 0, 2.2],
      ],
    },
  })
  bounceRoomsWallZ(kit, [x0 + ROOM, x0 + ROOM + WALL], -DEPTH, [DEPTH, HEIGHT], WHITE, [
    [1.8, 3, 0, 2.2],
  ])
  // Hinged on the doorway's left jamb, turning inward, −z, as `rotation.y` grows.
  const door = kit.hinged([x0 + 1.2, 0.01, WALL / 2], [1, 2.09, 0.04], '#6f5a44')
  /** The turn at `time` of a cycle of `period` seconds, shifted by the building's phase. */
  const angle = (time: number, period: number) => (TAU * (time + phase)) / period
  const middle = x0 + SUITE / 2
  travellingLamp(
    kit,
    -DEPTH + 2.6,
    (time) => middle + LAMP.reach * Math.sin(angle(time, LAMP.period)),
  )
  const slider = kit.box([-0.5, 0.6, -DEPTH], [0.5, 2, -DEPTH + 0.05], variant.panel)
  const rest = x0 + ROOM + WALL + ROOM / 2
  kit.movers.push((time) => {
    door.rotation.y = HALF_PI * (0.5 - 0.5 * Math.cos(angle(time, DOOR_PERIOD)))
    slider.position.x = rest + PANEL.reach * Math.sin(angle(time, PANEL.period))
  })
}

/** A LARGE FLAT WHITE WALL: a hall `HALL` wide and high, open on the yard by a wide doorway, its
 *  back wall eight metres of white lit only by the sun's patch on the floor near the opening and
 *  the yard beyond. Dim, flat and large, it is where the probes' noise, boiling and blotches show
 *  first: it must read as one smooth gradient, still while nothing moves. */
export function whiteHall(kit: BounceRoomsKit, x0: number, variant: BounceRoomsVariant) {
  const { width, height } = HALL
  const opening = variant.hallOpening
  bounceRoomsShell(kit, {
    x0,
    width,
    height,
    holes: { front: [[(width - opening) / 2, (width + opening) / 2, 0, 2.4]] },
  })
}

/** Four legs `leg` square under a top from `min` to `max`, standing on the floor. */
function legged(kit: BounceRoomsKit, min: Vec3, max: Vec3, leg: number) {
  kit.box(min, max, WHITE)
  for (const x of [min[0] + 0.04, max[0] - 0.04 - leg])
    for (const z of [min[2] + 0.04, max[2] - 0.04 - leg])
      kit.box([x, 0.01, z], [x + leg, min[1], z + leg], WHITE)
}

/** SHADOWS OF THE BOUNCE: a room open on the yard by a doorway, a table and a stool on thin legs
 *  at its back, where the sun never reaches: lit only by what bounces, they must stand on a soft
 *  dark under them, the legs' contact a little darker, never floating on a lit floor. */
export function tableRoom(kit: BounceRoomsKit, x0: number) {
  bounceRoomsShell(kit, { x0, width: ROOM, holes: { front: [[1.5, 2.5, 0, 2.1]] } })
  legged(kit, [x0 + 1.3, 0.72, -4.2], [x0 + 2.7, 0.76, -3.4], 0.03)
  legged(kit, [x0 + 3, 0.43, -3.9], [x0 + 3.35, 0.46, -3.55], 0.025)
}
