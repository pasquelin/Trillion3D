/**
 * THE FAR DISTRICT'S BUILDINGS (`far-district.ts`), each in its own frame: its width along x, its
 * floors up y, its street front at +z. Two kinds stand in every cell.
 *
 * The block of flats wears the relief a proxy loses first, in tiers the load adds: every window
 * framed in white over a pane of glass (tier 0); fins from 3 cm thin to 2 m deep, and a band at
 * each floor (tier 1); balconies of slender balusters (tier 2); shop signs that give off light and
 * masts on the roof (tier 3). The moment a merged proxy takes the cell's place shows as that relief
 * going flat.
 *
 * The house of rooms is a shell of walls 20 cm thick, open by its windows on rooms lit by their
 * ceilings, each room's back wall in the cell's colour: a merged proxy must show neither the light
 * nor that colour through its walls, nor its inside out.
 */
import type { FarDistrictBox, FarDistrictPaint } from './farDistrictShapes.ts'

/** A part of a building: the tier of relief it belongs to (0 always shown), its matter — `cell` the
 *  cell's own colour —, the key its shape is made once by, and its boxes. */
export interface FarDistrictPart {
  readonly tier: number
  readonly paint: FarDistrictPaint | 'cell'
  readonly key: string
  readonly boxes: () => readonly FarDistrictBox[]
}

/** The block of flats: its width, depth and storey, metres; its window columns' pitch. */
export const FLATS = { width: 48, depth: 20, storey: 3.2, pitch: 3 } as const
/** The house of rooms: its width, depth, storey, floors and walls' thickness, metres. */
export const ROOMS = { width: 32, depth: 14, storey: 3.4, floors: 4, wall: 0.2 } as const
/** The fins' thicknesses and depths across the façade: 3 cm to 25 cm thin, 25 cm to 2 m deep. */
const FIN_THICKNESS = [0.03, 0.06, 0.12, 0.25] as const
const FIN_DEPTH = [0.25, 0.5, 1, 2] as const

const COLUMNS = Math.floor(FLATS.width / FLATS.pitch)
const FRONT = FLATS.depth / 2

/** Each window of a block of `floors`: its column, its floor, its centre across and up. */
function windowsOf(floors: number) {
  const windows: { k: number; f: number; x: number; y: number }[] = []
  for (let f = 0; f < floors; f++)
    for (let k = 0; k < COLUMNS; k++)
      windows.push({
        k,
        f,
        x: -FLATS.width / 2 + FLATS.pitch / 2 + k * FLATS.pitch,
        y: f * FLATS.storey + 1.8,
      })
  return windows
}

/** Every window's frame: two jambs, a head and a sill, proud of the wall. */
const frames = (floors: number) =>
  windowsOf(floors).flatMap(({ x, y }): FarDistrictBox[] => [
    { c: [x - 0.75, y, FRONT + 0.075], s: [0.1, 2, 0.15] },
    { c: [x + 0.75, y, FRONT + 0.075], s: [0.1, 2, 0.15] },
    { c: [x, y + 0.95, FRONT + 0.075], s: [1.6, 0.1, 0.15] },
    { c: [x, y - 0.95, FRONT + 0.075], s: [1.6, 0.1, 0.15] },
  ])

/** Every window's pane. */
const panes = (floors: number) =>
  windowsOf(floors).map(({ x, y }): FarDistrictBox => ({
    c: [x, y, FRONT + 0.02],
    s: [1.4, 1.8, 0.04],
  }))

/** The fins between the columns, full height, their thickness and depth graded across the front. */
function fins(floors: number): FarDistrictBox[] {
  const height = floors * FLATS.storey
  return Array.from({ length: COLUMNS + 1 }, (_, k) => {
    const thick = FIN_THICKNESS[k % 4]!,
      deep = FIN_DEPTH[Math.floor(k / 4) % 4]!
    return {
      c: [-FLATS.width / 2 + k * FLATS.pitch, height / 2, FRONT + deep / 2],
      s: [thick, height, deep],
    }
  })
}

/** A band at each floor over the ground floor. */
const bands = (floors: number) =>
  Array.from({ length: floors - 1 }, (_, f): FarDistrictBox => ({
    c: [0, (f + 1) * FLATS.storey, FRONT + 0.175],
    s: [FLATS.width, 0.2, 0.35],
  }))

/** The balconies, every other window of every other floor: their slabs. */
const balconies = (floors: number) =>
  windowsOf(floors).filter(({ k, f }) => f % 2 === 1 && k % 2 === 0)

const slabs = (floors: number) =>
  balconies(floors).map(({ x, f }): FarDistrictBox => ({
    c: [x, f * FLATS.storey + 0.075, FRONT + 0.6],
    s: [2.2, 0.15, 1.2],
  }))

/** Each balcony's railing: a top rail, two side rails and nine balusters 3 cm thick. */
function railings(floors: number): FarDistrictBox[] {
  return balconies(floors).flatMap(({ x, f }) => {
    const floor = f * FLATS.storey,
      edge = FRONT + 1.17
    const balusters = Array.from({ length: 9 }, (_, b): FarDistrictBox => ({
      c: [x - 1 + b * 0.25, floor + 0.6, edge],
      s: [0.03, 0.9, 0.03],
    }))
    return [
      { c: [x, floor + 1.05, edge], s: [2.2, 0.05, 0.05] },
      { c: [x - 1.075, floor + 1.05, FRONT + 0.6], s: [0.05, 0.05, 1.2] },
      { c: [x + 1.075, floor + 1.05, FRONT + 0.6], s: [0.05, 0.05, 1.2] },
      ...balusters,
    ]
  })
}

/** The shop signs over the ground floor. */
const signs = (): FarDistrictBox[] =>
  [-18, -6, 6, 18].map((x) => ({ c: [x, 2.95, FRONT + 0.3], s: [5, 0.6, 0.25] }))

/** Three masts on the roof, each with three cross bars 4 cm thick. */
function masts(floors: number): FarDistrictBox[] {
  const roof = floors * FLATS.storey
  return [
    [-12, 0],
    [4, -4],
    [16, 3],
  ].flatMap(([x, z]) => [
    { c: [x!, roof + 4, z!], s: [0.06, 8, 0.06] },
    ...[2, 4, 6].map((up): FarDistrictBox => ({ c: [x!, roof + up, z!], s: [2, 0.04, 0.04] })),
  ])
}

/** The block of flats of `floors` floors, its parts by tier. */
export function farDistrictFlats(floors: number): readonly FarDistrictPart[] {
  const height = floors * FLATS.storey
  const part = (
    tier: number,
    paint: FarDistrictPart['paint'],
    name: string,
    boxes: () => FarDistrictBox[],
  ) => ({
    tier,
    paint,
    key: `flats-${floors}-${name}`,
    boxes,
  })
  return [
    part(0, 'cell', 'body', () => [
      { c: [0, height / 2, 0], s: [FLATS.width, height, FLATS.depth] },
    ]),
    part(0, 'white', 'frames', () => frames(floors)),
    part(0, 'glass', 'panes', () => panes(floors)),
    part(1, 'metal', 'fins', () => fins(floors)),
    part(1, 'concrete', 'bands', () => bands(floors)),
    part(2, 'concrete', 'slabs', () => slabs(floors)),
    part(2, 'metal', 'railings', () => railings(floors)),
    part(3, 'sign', 'signs', signs),
    part(3, 'metal', 'masts', () => masts(floors)),
  ]
}

/** The house's walls of one floor `f` on its street front: a spandrel under its windows, a band
 *  over them and a pier between each two of its eight openings. */
function frontOf(f: number): FarDistrictBox[] {
  const { width, depth, storey, wall } = ROOMS,
    floor = f * storey,
    z = depth / 2 - wall / 2
  const piers = Array.from({ length: 9 }, (_, k): FarDistrictBox => ({
    c: [-width / 2 + 0.8 + k * 3.8, floor + 1.9, z],
    s: [1.6, 1.8, wall],
  }))
  return [
    { c: [0, floor + 0.5, z], s: [width, 1, wall] },
    { c: [0, floor + storey - 0.3, z], s: [width, 0.6, wall] },
    ...piers,
  ]
}

/** The house's shell: its street front, back and sides, its floors and roof, and a partition every
 *  eight metres, each 20 cm thick at most. */
function shell(): FarDistrictBox[] {
  const { width, depth, storey, floors, wall } = ROOMS,
    height = floors * storey
  const levels = Array.from({ length: floors + 1 }, (_, f): FarDistrictBox => ({
    c: [0, f * storey + (f === floors ? 0.15 : 0.1), 0],
    s: [width, f === floors ? 0.3 : 0.2, depth],
  }))
  const partitions = [-8, 0, 8].map((x): FarDistrictBox => ({
    c: [x, height / 2, 0],
    s: [0.12, height, depth - 2 * wall],
  }))
  return [
    ...Array.from({ length: floors }, (_, f) => frontOf(f)).flat(),
    { c: [0, height / 2, -depth / 2 + wall / 2], s: [width, height, wall] },
    { c: [-width / 2 + wall / 2, height / 2, 0], s: [wall, height, depth] },
    { c: [width / 2 - wall / 2, height / 2, 0], s: [wall, height, depth] },
    ...levels,
    ...partitions,
  ]
}

/** Each floor's rooms: the lining of their back wall, in the cell's colour. */
const linings = (): FarDistrictBox[] =>
  Array.from({ length: ROOMS.floors }, (_, f) => ({
    c: [0, f * ROOMS.storey + ROOMS.storey / 2, -ROOMS.depth / 2 + ROOMS.wall + 0.03],
    s: [ROOMS.width - 0.6, ROOMS.storey - 0.4, 0.04],
  }))

/** Each room's ceiling light, four rooms a floor. */
const ceilings = (): FarDistrictBox[] =>
  Array.from({ length: ROOMS.floors * 4 }, (_, k) => ({
    c: [-12 + (k % 4) * 8, (Math.floor(k / 4) + 1) * ROOMS.storey - 0.13, 0],
    s: [5, 0.06, ROOMS.depth - 3],
  }))

/** The house of rooms, every part always shown. */
export const farDistrictRooms = (): readonly FarDistrictPart[] => [
  { tier: 0, paint: 'shell', key: 'rooms-shell', boxes: shell },
  { tier: 0, paint: 'cell', key: 'rooms-linings', boxes: linings },
  { tier: 0, paint: 'room', key: 'rooms-ceilings', boxes: ceilings },
]
