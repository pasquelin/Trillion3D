/**
 * THE FAR DISTRICT'S ENDS AND ITS MOVERS (`far-district.ts`). Before the kerb, a forecourt the eye
 * stands on; past the last cell, the quay and a still lake that mirrors the far cells; on the far
 * shore, a skyline of towers — glass, concrete, metal, a crown that gives off light — and a test
 * card facing the street, its bars of halving pitch from 8 m to 12.5 cm and a star of spokes, to
 * read what the far level keeps. The movers are cars of blocks driving the street both ways: they
 * belong to no cell and to no proxy, and are never compiled.
 */
import { wrap } from '../../../packages/math/src/scalar/reals.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { blockCar } from './blockCar.ts'
import type { ChartEngine } from './chart.ts'
import { CELL } from './farDistrictStreet.ts'
import { ALONG } from './farDistrictCells.ts'
import {
  farDistrictUnit,
  type FarDistrictBox,
  type FarDistrictPaint,
  type FarDistrictPaints,
  type FarDistrictShapes,
} from './farDistrictShapes.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'

/** Where the quay stands, the lake's far shore, and the test card's face, z in metres. */
export const QUAY = -CELL * ALONG
const SHORE = QUAY - 528
export const CARD_Z = SHORE - 20
/** The bars' pitches, halving from 8 m, and the width of the card each group takes. */
const PITCHES = [8, 4, 2, 1, 0.5, 0.25, 0.125] as const
const GROUP = 12
const SPOKES = 36
const SKYLINE = 16
/** The skyline's matters, in turn. */
const SKYLINE_PAINTS: readonly FarDistrictPaint[] = ['glass', 'concrete', 'metal', 'white']

/** The test card's bars, every group of one pitch, and its star of spokes, on its face. */
function cardMarks(): FarDistrictBox[] {
  const face = CARD_Z + 0.6
  const bars = PITCHES.flatMap((pitch, g) => {
    const from = -(PITCHES.length * GROUP) / 2 + g * GROUP
    return Array.from({ length: GROUP / pitch }, (_, k): FarDistrictBox => ({
      c: [from + pitch * k + pitch / 4, 26, face],
      s: [pitch / 2, 20, 0.2],
    }))
  })
  const spokes = Array.from({ length: SPOKES }, (_, k): FarDistrictBox => ({
    c: [0, 58, face],
    s: [30, 0.5, 0.2],
    turn: (k * Math.PI) / SPOKES,
  }))
  return [...bars, ...spokes]
}

/** The ends' fixed parts, each one shape of its matter. */
const ENDS: readonly { paint: FarDistrictPaint; key: string; boxes: () => FarDistrictBox[] }[] = [
  {
    paint: 'ground',
    key: 'forecourt',
    boxes: () => [{ c: [0, -0.1, 30], s: [CELL * 4, 0.2, 60] }],
  },
  { paint: 'concrete', key: 'quay', boxes: () => [{ c: [0, -0.3, QUAY - 1], s: [1400, 1.4, 2] }] },
  {
    paint: 'water',
    key: 'lake',
    boxes: () => [{ c: [0, -0.6, (QUAY + SHORE) / 2], s: [1400, 0.2, QUAY - SHORE] }],
  },
  {
    paint: 'ground',
    key: 'shore',
    boxes: () => [{ c: [0, -0.1, SHORE - 210], s: [1400, 0.2, 420] }],
  },
  {
    paint: 'white',
    key: 'card',
    boxes: () => [
      { c: [0, 44, CARD_Z], s: [96, 64, 1] },
      { c: [-40, 6, CARD_Z], s: [2, 12, 2] },
      { c: [40, 6, CARD_Z], s: [2, 12, 2] },
    ],
  },
  { paint: 'black', key: 'card-marks', boxes: cardMarks },
]

/** Tower `k` of the skyline: where it stands, its side and height, by a seeded hash. */
function skylineTower(k: number) {
  const [u, v, w] = [0, 1, 2].map((axis) => farDistrictUnit(77, k, axis))
  const side = 30 + 20 * u!,
    height = 60 + 200 * v!
  return { x: -600 + 80 * k + 20 * w!, z: SHORE - 60 - 270 * w!, side, height }
}

/** Adds the ends and the skyline to `root`. */
export function farDistrictEnds(
  root: Object3D,
  { object }: Pick<ChartEngine, 'object'>,
  shapes: FarDistrictShapes,
  paints: FarDistrictPaints,
) {
  for (const { paint, key, boxes } of ENDS)
    root.add(object.mesh(shapes(key, boxes), paints.of(paint)))
  for (let k = 0; k < SKYLINE; k++) {
    const { x, z, side, height } = skylineTower(k)
    const paint = SKYLINE_PAINTS[k % SKYLINE_PAINTS.length]!
    const boxes = (): FarDistrictBox[] => [{ c: [0, height / 2, 0], s: [side, height, side] }]
    const tower = object.mesh(shapes(`skyline-${k}`, boxes), paints.of(paint))
    tower.position.set(x, 0, z)
    root.add(tower)
    if (k % 3) continue
    // Every third wears a crown that gives off light, seen across the lake and in it.
    const crown = (): FarDistrictBox[] => [
      { c: [0, height + 1.5, 0], s: [side + 0.6, 3, side + 0.6] },
    ]
    tower.add(object.mesh(shapes(`crown-${k}`, crown), paints.of('sign')))
  }
}

/** The cars: their paint, their lane (x, metres), their speed (m/s, + toward the lake). */
const CARS = [
  { colour: '#e8e8e8', lane: 2.5, speed: 16 },
  { colour: '#c01818', lane: 5.5, speed: 11 },
  { colour: '#202020', lane: -2.5, speed: -14 },
  { colour: '#a8a8a8', lane: -5.5, speed: -9 },
] as const
/** The way the cars drive, from the forecourt to the quay, and its start, z in metres. */
const ROUTE = -QUAY - 20
const ROUTE_START = 10

/** The cars of blocks driving the street (`blockCar.ts`), each in a frame turned so that it drives
 *  along the street, added to `parent`; and their drive at `time`, a pure function of it. */
export function farDistrictCars(engine: ChartEngine, parent: Object3D) {
  const cars = CARS.map(({ colour, lane, speed }, k) => {
    const toLake = speed > 0
    const frame = engine.object.group()
    // Turned a quarter: the car's x runs toward the lake (−z) or away from it, its lane across.
    frame.rotation.y = toLake ? HALF_PI : -HALF_PI
    frame.position.z = ROUTE_START
    const car = blockCar(engine, colour, toLake ? lane : -lane)
    frame.add(car.body)
    parent.add(frame)
    return { car, speed, offset: (k * ROUTE) / CARS.length, toLake }
  })
  return (time: number) => {
    for (const { car, speed, offset, toLake } of cars) {
      const gone = wrap(Math.abs(speed) * time + offset, ROUTE)
      car.drive(toLake ? gone : gone - ROUTE)
    }
  }
}
