/**
 * WHAT EVERY CELL OF THE FAR DISTRICT LAYS ON ITS GROUND (`far-district.ts`), in the cell's side
 * frame: x outward from the cell's edge nearer the street, z along the street over its 128 m.
 *
 * The seams: a ground slab per cell, a yellow stripe painted across the cell, a wall with a rail on
 * its top along it, and on the street's cells the asphalt, the centre line and an arcade of piers —
 * each cut at the cell's border and met there by its neighbour's, so that a real cell beside a
 * proxy shows any step, gap or hole at once. The thin things a proxy drops first: lamp posts, the
 * kerb's railing of 4 cm posts, and trees of loose leaves.
 */
import type { FarDistrictPart } from './farDistrictBuildings.ts'
import { farDistrictUnit, type FarDistrictBox } from './farDistrictShapes.ts'
import { TAU } from '../../../packages/math/src/constants.ts'

/** A cell's side, metres. */
export const CELL = 128
const HALF = CELL / 2

/** Where the trees of a cell stand, on the plaza between its two buildings, and their leaves. */
const TREES: readonly (readonly [number, number])[] = [
  [26, -4],
  [38, -4],
  [60, -4],
]
const LEAVES = 90
/** Where the lamp posts of a street cell stand along it. */
const LAMPS = [-48, -16, 16, 48] as const

/** A run of `count` boxes along the cell from `first`, `step` apart. */
const along = (count: number, first: number, step: number, box: (z: number) => FarDistrictBox) =>
  Array.from({ length: count }, (_, k) => box(first + k * step))

/** The trees' trunks. */
const trunks = (): FarDistrictBox[] => TREES.map(([x, z]) => ({ c: [x, 2, z], s: [0.3, 4, 0.3] }))

/** The trees' leaves, scattered in a crown by a seeded hash: half standing, half lying. */
function leaves(): FarDistrictBox[] {
  return TREES.flatMap(([x, z], t) =>
    Array.from({ length: LEAVES }, (_, k): FarDistrictBox => {
      const [u, v, w, turn] = [0, 1, 2, 3].map((axis) => farDistrictUnit(t, k, axis))
      const lean = Math.acos(2 * v! - 1),
        round = TAU * u!,
        reach = 2.2 * Math.cbrt(w!)
      const c: [number, number, number] = [
        x + reach * Math.sin(lean) * Math.cos(round),
        5.5 + reach * Math.cos(lean),
        z + reach * Math.sin(lean) * Math.sin(round),
      ]
      return { c, s: k % 2 ? [0.5, 0.35, 0.01] : [0.5, 0.01, 0.35], turn: turn! * Math.PI }
    }),
  )
}

/** The lamp posts' poles and arms, reaching over the carriageway. */
const poles = (): FarDistrictBox[] =>
  LAMPS.flatMap((z): FarDistrictBox[] => [
    { c: [11, 3.5, z], s: [0.14, 7, 0.14] },
    { c: [10.2, 6.95, z], s: [1.6, 0.1, 0.1] },
  ])

/** The kerb's railing: a post every 1.6 m and two rails. */
const railing = (): FarDistrictBox[] => [
  ...along(80, -HALF + 0.8, 1.6, (z) => ({ c: [12.2, 0.5, z], s: [0.04, 1, 0.04] })),
  { c: [12.2, 1, 0], s: [0.04, 0.04, CELL] },
  { c: [12.2, 0.55, 0], s: [0.04, 0.04, CELL] },
]

/** The arcade along the pavement: a pier every 4 m under one lintel. */
const arcade = (): FarDistrictBox[] => [
  ...along(32, -HALF + 2, 4, (z) => ({ c: [15.5, 2, z], s: [0.5, 4, 0.5] })),
  { c: [15.5, 4.3, 0], s: [0.8, 0.6, CELL] },
]

/** One box laid along the whole cell. */
const one = (c: FarDistrictBox['c'], s: FarDistrictBox['s']) => (): FarDistrictBox[] => [{ c, s }]

/** What a cell lays on its ground, its ground's grey by `alternate`; the asphalt, the centre line,
 *  the arcade, the railing and the lamps where it borders the street (`street`). */
export function farDistrictGround(street: boolean, alternate: boolean): readonly FarDistrictPart[] {
  const part = (
    paint: FarDistrictPart['paint'],
    key: string,
    boxes: () => readonly FarDistrictBox[],
  ) => ({
    tier: 0,
    paint,
    key,
    boxes,
  })
  const every = [
    part(alternate ? 'groundAlt' : 'ground', 'ground', one([HALF, -0.1, 0], [CELL, 0.2, CELL])),
    part('yellow', 'stripe', one([HALF, 0.03, 0], [CELL, 0.02, 0.3])),
    part('concrete', 'wall', one([110, 1.5, 0], [0.4, 3, CELL])),
    part('metal', 'rail', one([110, 3.05, 0], [0.08, 0.1, CELL])),
    part('bark', 'trunks', trunks),
    part('leaf', 'leaves', leaves),
  ]
  if (!street) return every
  return [
    ...every,
    part('asphalt', 'asphalt', one([6, 0.01, 0], [12, 0.02, CELL])),
    part('white', 'line', one([0.075, 0.03, 0], [0.15, 0.02, CELL])),
    part('concrete', 'arcade', arcade),
    part('metal', 'railing', railing),
    part('metal', 'poles', poles),
    part('lamp', 'heads', () =>
      LAMPS.map((z): FarDistrictBox => ({ c: [9.5, 6.85, z], s: [0.5, 0.12, 0.3] })),
    ),
  ]
}

/** A glass tower 240 m tall at the middle of a cell, its curtain wall held by metal mullions: it
 *  casts its shadow half the street long, and reflects the cells round it. */
export function farDistrictTower(): readonly FarDistrictPart[] {
  const side = 30,
    height = 240,
    x = 80
  // Ten mullions up each face, its two faces across x then its two across z, and a band every 4 m.
  const up = (box: (u: number) => FarDistrictBox) => along(10, -side / 2 + 1.5, 3, box)
  const mullions = (): FarDistrictBox[] => [
    ...[1, -1].flatMap((face) =>
      up((u) => ({ c: [x + u, height / 2, (face * side) / 2], s: [0.15, height, 0.3] })),
    ),
    ...[1, -1].flatMap((face) =>
      up((u) => ({ c: [x + (face * side) / 2, height / 2, u], s: [0.3, height, 0.15] })),
    ),
    ...along(60, 4, 4, (y) => ({ c: [x, y, 0], s: [side + 0.3, 0.15, side + 0.3] })),
  ]
  return [
    {
      tier: 0,
      paint: 'glass',
      key: 'tower-glass',
      boxes: one([x, height / 2, 0], [side, height, side]),
    },
    { tier: 0, paint: 'metal', key: 'tower-mullions', boxes: mullions },
  ]
}

/** A bright orange block far down the street beside a white plaza and a white screen: the light
 *  it bounces tints them, which a proxy must keep. */
export const farDistrictBright = (): readonly FarDistrictPart[] => [
  { tier: 0, paint: 'bright', key: 'bright-block', boxes: one([82, 15, 0], [36, 30, 40]) },
  { tier: 0, paint: 'white', key: 'bright-plaza', boxes: one([52, 0.05, 0], [20, 0.1, 60]) },
  { tier: 0, paint: 'white', key: 'bright-screen', boxes: one([50, 6, 0], [0.3, 12, 36]) },
]
