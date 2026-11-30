/**
 * The building of the indirect light's hard chart (`bounce-rooms.ts`) and the street that repeats
 * it: its bays in a row along x, their places (`BAYS`, `bayAt`), what varies from one building to
 * the next (`bounceRoomsVariant`), one building made (`bounceRoomsBuilding`) and where the n-th
 * repeat stands (`streetPlace`): along the row, or across the yard turned to face it.
 */
import { mulberry32 } from '../../../packages/math/src/sequence/random.ts'
import type { ChartEngine } from './chart.ts'
import {
  bounceRoomsKit,
  WALL,
  type BounceRoomsKit,
  type BounceRoomsVariant,
} from './bounceRoomsShell.ts'
import {
  beadRoom,
  colouredBox,
  doorAjarRoom,
  matterRoom,
  ROOM,
  skyWellRoom,
  thinWallRoom,
} from './bounceRoomsSealed.ts'
import {
  HALL,
  movingSuite,
  S_WIDTH,
  sCorridor,
  SUITE,
  tableRoom,
  whiteHall,
} from './bounceRoomsOpen.ts'

/** A bay's maker: its building's kit, its inner left face, the building's variant. */
type Bay = (kit: BounceRoomsKit, x0: number, variant: BounceRoomsVariant) => void

/** The bays, left to right, each by its name, its inner width and its maker. The thin wall stands
 *  first, its left side to the sun, which comes from the left. */
const ROW = [
  ['thin', ROOM, thinWallRoom],
  ['ajar', ROOM, doorAjarRoom],
  ['colour', ROOM, colouredBox],
  ['bead', ROOM, beadRoom],
  ['matter', ROOM, matterRoom],
  ['well', ROOM, skyWellRoom],
  ['corridor', S_WIDTH, sCorridor],
  ['suite', SUITE, movingSuite],
  ['hall', HALL.width, whiteHall],
  ['table', ROOM, tableRoom],
] as const satisfies readonly (readonly [string, number, Bay])[]

export type BayName = (typeof ROW)[number][0]

/** The yard's gap between two bays' outer faces, metres. */
const GAP = 1

/** Each bay's inner left face along x, the first's outer face at 0, and its inner width. */
export const BAYS: ReadonlyMap<BayName, { x0: number; width: number }> = (() => {
  const bays = new Map<BayName, { x0: number; width: number }>()
  let x0 = WALL
  for (const [name, width] of ROW) {
    bays.set(name, { x0, width })
    x0 += width + 2 * WALL + GAP
  }
  return bays
})()

/** Where the bay `name` stands: its inner left face, its inner width. */
export const bayAt = (name: BayName) => BAYS.get(name)!

/** The building's length along x, outer face to outer face. */
const last = bayAt('table')
export const LENGTH = last.x0 + last.width + WALL
/** The street's repeats: how far apart along x, the yard's depth to the facing row's fronts. */
export const PITCH = LENGTH + 8
export const YARD = 20

/** The first building's variant: red and green, a door ajar four degrees, walls 3 cm thin. */
export const FIRST: BounceRoomsVariant = {
  sides: ['#c81e1e', '#1ea83c'],
  ajar: (4 * Math.PI) / 180,
  thin: 0.03,
  well: 0.25,
  hallOpening: 6,
  panel: '#e86a10',
  phase: 0,
}

/** The coloured walls a repeat draws its pair from, saturated and matte. */
const HUES = ['#c81e1e', '#1ea83c', '#1e40d8', '#e0b020', '#a020c0', '#10b0b0', '#e86a10']

/** The variant of the `k`-th repeat, from a seeded draw: its colours, a door ajar two to ten
 *  degrees, walls 2 to 5 cm, a well 30 to 80 cm wide, a hall open 3 to 7 m, its lamps' phase. */
export function bounceRoomsVariant(k: number): BounceRoomsVariant {
  const draw = mulberry32(0x5eed + k)
  const pick = () => HUES[Math.floor(draw() * HUES.length)]!
  const left = pick()
  let right = pick()
  while (right === left) right = pick()
  return {
    sides: [left, right],
    ajar: ((2 + 8 * draw()) * Math.PI) / 180,
    thin: 0.02 + 0.03 * draw(),
    well: 0.15 + 0.25 * draw(),
    hallOpening: 3 + 4 * draw(),
    panel: pick(),
    phase: 12 * draw(),
  }
}

/** One building of `variant`, its lamps casting as `casting()` says when made: its kit, whose group
 *  holds it, its lamps and its motions (`BounceRoomsKit`). */
export function bounceRoomsBuilding(
  engine: ChartEngine,
  variant: BounceRoomsVariant,
  casting: () => boolean,
) {
  const kit = bounceRoomsKit(engine, casting)
  for (const [name, , make] of ROW) (make as Bay)(kit, bayAt(name).x0, variant)
  return kit
}

/** Where the `k`-th repeat stands, from 0: the even ones across the yard, turned to face the first
 *  building — the turn mirrors x, so the row is shifted by its length —, the odd ones along the
 *  first's row. Its place along x and z, and its turn about y. */
export function streetPlace(k: number) {
  const across = k % 2 === 0
  const slot = across ? k / 2 : (k + 1) / 2
  return across
    ? { x: slot * PITCH + LENGTH, z: YARD, turn: Math.PI }
    : { x: slot * PITCH, z: 0, turn: 0 }
}
