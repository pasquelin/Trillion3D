/**
 * The shadow yard's hall (`shadow-yard.ts`, bays 6 and 9): a roof on a west wall, a north and a
 * south one, open to the east, which keeps the low sun out, cut in two by a wall.
 *
 * - Soft edges that widen: a rectangular light three metres by one over a white floor, a tall post
 *   and four bars at 5 cm, 40 cm, 1.2 m and 2.4 m under it. A light of an area draws a shadow sharp
 *   where the caster meets the floor and wider the farther the caster is from it: the post's from
 *   hard at its foot to soft at its top, each bar's wider than the one below.
 * - Many lights that cast: a cluttered floor of boxes, balls and rods, under spot and point lights
 *   that each cast a shadow, one in three circling round its place. Each light's maps hold their
 *   own pages; one that moves has all of its pages drawn again every image. The load adds lights,
 *   four at a time, spread over the floor.
 */
import { mulberry32 } from '../../../packages/math/src/sequence/random.ts'
import { TAU } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from './chart.ts'
import { shadowYardShown, type Bay, type YardKit, type YardLight } from './shadowYardKit.ts'

/** The hall's west wall, x, and its east side; its north and south walls, z; its roof's height. */
export const HALL_WEST = 24
const HALL_EAST = 48,
  HALL_NORTH = -8,
  HALL_SOUTH = 20,
  ROOF = 4.5
/** The wall between the two bays, z: the many lights north of it, the rectangle light south. */
const PARTITION = 7
/** The lights a load adds, and the most a load lays. */
export const LIGHTS_PER_LOAD = 4
export const MOST_LIGHTS = 48
/** The places of the lights over the cluttered floor: a grid of 8 by 6, 2.5 m apart. */
const GRID_X = 8
/** How far a moving light circles from its place, metres, and how fast, radians a second. */
const CIRCLE = 0.8,
  CIRCLING = 0.9
/** The clutter on the many lights' floor. */
export const CLUTTER = 50
/** Where the rectangle light hangs, over the middle of its white floor. */
export const RECT_AT: Vec3 = [33, ROOF - 0.2, 13.5]

/** The hall's walls and roof. */
function walls(kit: YardKit) {
  const plaster = kit.paint('#d8d2c6', 0.9)
  const across = HALL_EAST - HALL_WEST,
    along = HALL_SOUTH - HALL_NORTH
  const middleX = (HALL_WEST + HALL_EAST) / 2,
    middleZ = (HALL_NORTH + HALL_SOUTH) / 2
  kit.block([0.3, ROOF, along + 0.6], plaster, [HALL_WEST - 0.15, ROOF / 2, middleZ])
  for (const z of [HALL_NORTH - 0.15, HALL_SOUTH + 0.15])
    kit.block([across, ROOF, 0.3], plaster, [middleX, ROOF / 2, z])
  kit.block([across, ROOF, 0.2], plaster, [middleX, ROOF / 2, PARTITION])
  kit.block([across + 0.6, 0.3, along + 0.6], plaster, [middleX, ROOF + 0.15, middleZ])
}

/** The rectangle light over its white floor, its post and its four bars. */
function softEdges(kit: YardKit) {
  const { light } = kit.engine
  const [x, , z] = RECT_AT
  kit.block([10, 0.02, 11], kit.paint('#f4f4f4', 0.9), [x, 0.01, z])
  const grey = kit.paint('#8d8d8d', 0.6)
  kit.block([0.1, 3, 0.1], grey, [x - 2, 1.5, z])
  for (const [k, height] of [0.05, 0.4, 1.2, 2.4].entries())
    kit.block([1.2, 0.05, 0.05], grey, [x + 2, height, z - 3 + k * 2])
  // A light looks down its own −z: turned a quarter about x, down onto the floor.
  const panel = light.rectArea({
    color: '#fff6e8',
    intensity: 120,
    intensityUnits: 'candelas',
    width: 3,
    height: 1,
    castShadow: true,
  })
  return kit.place(panel, RECT_AT, [-Math.PI / 2, 0, 0])
}

/** Where light `k` hangs: the cells of the grid taken in a stride that spreads each load's four over
 *  the floor. */
function cellOf(k: number): Vec3 {
  const cell = (k * 29) % MOST_LIGHTS
  const row = Math.floor(cell / GRID_X)
  return [HALL_WEST + 3 + (cell % GRID_X) * 2.5, 3.6, HALL_NORTH + 1.8 + row * 2.2]
}

/** Whether light `k` circles. */
export const circles = (k: number) => k % 3 === 0

/** Where light `k` stands at `time` seconds: its cell, or round it where it circles. */
export function lampAt(k: number, time: number): Vec3 {
  const [x, y, z] = cellOf(k)
  if (!circles(k)) return [x, y, z]
  const angle = CIRCLING * time + k
  return [x + CIRCLE * Math.cos(angle), y, z + CIRCLE * Math.sin(angle)]
}

/** The lights of the many lights' bay, spots and points in turn, all made ahead. */
function lamps(kit: YardKit) {
  const { light } = kit.engine
  return Array.from({ length: MOST_LIGHTS }, (_, k): YardLight => {
    const at = cellOf(k)
    const colour = ['#ffe2bf', '#dfe8ff', '#fff4e0'][k % 3]!
    const made =
      k % 2 === 0
        ? light.spot({
            color: colour,
            intensity: 30,
            intensityUnits: 'candelas',
            distance: 9,
            outerConeAngle: 0.75,
            innerConeAngle: 0.45,
            radius: 0.04,
            target: [at[0], 0, at[2]],
            castShadow: true,
          })
        : light.point({
            color: colour,
            intensity: 18,
            intensityUnits: 'candelas',
            distance: 7,
            radius: 0.03,
            castShadow: true,
          })
    if (circles(k)) made.mobility = 'movable'
    made.position.set(...at)
    return made
  })
}

/** The clutter: boxes, balls and rods of the floor, scattered by a seeded draw. */
function clutter(kit: YardKit) {
  const { geometry } = kit.engine
  const draw = mulberry32(42)
  const looks = ['#bfb6a8', '#9fa7ad', '#c9a27e', '#8e9a7c'].map((c) => kit.paint(c, 0.6))
  for (let k = 0; k < CLUTTER; k++) {
    const x = HALL_WEST + 2 + draw() * (HALL_EAST - HALL_WEST - 4),
      z = HALL_NORTH + 1 + draw() * (PARTITION - HALL_NORTH - 2),
      size = 0.2 + draw() * 0.6,
      look = looks[k % looks.length]!,
      yaw = draw() * TAU
    if (k % 3 === 0)
      kit.put(geometry.box(size, size * 1.4, size), look, [x, size * 0.7, z], [0, yaw, 0])
    else if (k % 3 === 1) kit.put(geometry.sphere(size / 2, 32, 16), look, [x, size / 2, z])
    else kit.put(geometry.cylinder(0.02, 0.02, 1.5, 12), look, [x, 0.75, z], [0.3, yaw, 0])
  }
}

/** The hall and its two bays. */
export function shadowYardHall(kit: YardKit): Bay {
  walls(kit)
  const panel = softEdges(kit)
  clutter(kit)
  const made = lamps(kit)
  const shown = shadowYardShown(kit.world, made)
  return {
    lights: [panel, ...made],
    lay: (load) => shown.show(load * LIGHTS_PER_LOAD),
    animate(time) {
      for (let k = 0; k < shown.count; k++) {
        if (!circles(k)) continue
        const at = lampAt(k, time)
        made[k]!.position.set(...at)
        made[k]!.target.position.set(at[0], 0, at[2])
      }
    },
  }
}
