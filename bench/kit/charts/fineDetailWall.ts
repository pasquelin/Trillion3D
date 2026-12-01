/**
 * The fine detail chart's test cards of geometry (`fine-detail.ts`), black ink on white boards on
 * the back wall, each the edges of triangles, which no filter of a picture softens: the star of
 * wedges, the zone plate, the bar targets, the grid of wires, and the band of single wires below
 * them, still, drifting and fast.
 */
import { HALF_PI, TAU } from '../../../packages/math/src/constants.ts'
import {
  CARD_Z,
  INK_Z,
  WALL_Z,
  fineDetailBoard,
  fineDetailHash,
  fineDetailPlacements,
  fineDetailSet,
  type FineDetailBay,
  type FineDetailKit,
  type FineDetailPose,
} from './fineDetailPlace.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'

/** The height of the cards' centres, the side of the star's and the zone plate's boards, and the
 *  radius of their figures, metres. */
export const CARD_Y = 3.4
const CARD_SIDE = 2.7
const FIGURE = 1.25

/** A card's board centred at `x` on the wall, `width` by `height`, in `paint`: white where none
 *  is named. */
export const fineDetailCard = (
  kit: FineDetailKit,
  x: number,
  [width, height]: readonly [number, number],
  paint = kit.white,
) => fineDetailBoard(kit, paint, [x, CARD_Y, (WALL_Z + CARD_Z) / 2], [width, height, 0.01])

/** The star's black wedges: as many white between them, each 1.4° wide. */
const WEDGES = 128

/** The star of wedges, its centre at `x`: black sectors meeting at a point, of every orientation and
 *  finer toward the centre, each a fan of three thin triangles from the point — the fewest pieces
 *  `geometry.circle` cuts an arc in —, its two straight edges the ones read. Where the pitch passes
 *  what a pixel resolves, a right image is a grey disc: never a false pattern, never a crawl as the
 *  camera moves. */
export function fineDetailStar(kit: FineDetailKit, x: number): FineDetailBay {
  fineDetailCard(kit, x, [CARD_SIDE, CARD_SIDE])
  const wedge = kit.engine.geometry.circle(FIGURE, 3, 0, Math.PI / WEDGES)
  const wedges = fineDetailPlacements(kit, wedge, kit.black, WEDGES, (k, _time, pose) => {
    fineDetailSet(pose, x, CARD_Y, INK_Z, 0, 0, (k * TAU) / WEDGES, 1, 1, 1)
  })
  wedges.show(WEDGES)
  return {}
}

/** The zone plate's ring edges: the radius of edge `n` grows as its square root, so the rings close
 *  in outward, the last 1.7 mm apart. */
const ZONE_EDGES = 360
/** The sag a ring's straight pieces leave from its circle, metres. */
const RING_SAG = 0.0001

/** The zone plate, its centre at `x`: concentric black rings whose spacing shrinks outward, each its
 *  own ring of triangles cut fine enough to stay round. Past what a pixel resolves it is grey; a
 *  ring seen where none is drawn is aliasing. */
export function fineDetailZonePlate(kit: FineDetailKit, x: number): FineDetailBay {
  const { geometry, object } = kit.engine
  fineDetailCard(kit, x, [CARD_SIDE, CARD_SIDE])
  const edge = (n: number) => FIGURE * Math.sqrt(n / ZONE_EDGES)
  for (let n = 1; n < ZONE_EDGES; n += 2) {
    const outer = edge(n + 1)
    const pieces = Math.max(16, Math.ceil(Math.PI * Math.sqrt(outer / (2 * RING_SAG))))
    const ring = object.mesh(geometry.ring(edge(n), outer, pieces), kit.black)
    ring.position.set(x, CARD_Y, INK_Z)
    kit.world.scene.add(ring)
  }
  return {}
}

/** The bar targets' pitches, metres: groups of five bars, each half its pitch wide, halving from
 *  64 mm to 2 mm — at the whole wall's station a pixel is 13 mm, so the last three are under it. */
const PITCHES = [0.064, 0.032, 0.016, 0.008, 0.004, 0.002]
/** The rows' turns of an upright bar and their heights over the cards' centre: upright, lying,
 *  slanted 30° from lying, and slanted 3° — the near-level edge whose steps crawl. */
const ROWS: readonly (readonly [number, number])[] = [
  [0, 0.95],
  [HALF_PI, 0.3],
  [TAU / 6, -0.35],
  [HALF_PI - 0.0524, -0.95],
]
const BARS = 5
const GROUP_GAP = 0.09

/** A bar's length: eight pitches, within 10 and 45 cm. */
const barLength = (pitch: number) => clamp(8 * pitch, 0.1, 0.45)

/** Where each group of a row starts along it, from its left end. */
const GROUP_AT = PITCHES.reduce<number[]>((at, pitch, k) => {
  const before =
    k === 0
      ? 0
      : at[k - 1]! + Math.max(barLength(PITCHES[k - 1]!), BARS * PITCHES[k - 1]!) + GROUP_GAP
  at.push(before)
  return at
}, [])
const ROW_LENGTH = GROUP_AT.at(-1)! + Math.max(barLength(PITCHES.at(-1)!), BARS * PITCHES.at(-1)!)

/** The bar targets, centred at `x`: for each row's turn, groups of bars of halving pitch. Each bar
 *  is a box half its pitch wide; a bar group past the pixel is grey, never a coarser false set of
 *  bars, and a slanted edge holds still while the camera glides. */
export function fineDetailBars(kit: FineDetailKit, x: number): FineDetailBay {
  fineDetailCard(kit, x, [3.4, CARD_SIDE])
  const groups = PITCHES.length * BARS
  const place = (k: number, _time: number, pose: FineDetailPose) => {
    const [turn, up] = ROWS[Math.floor(k / groups)]!
    const group = Math.floor((k % groups) / BARS)
    const pitch = PITCHES[group]!
    const span = Math.max(barLength(pitch), BARS * pitch)
    const along = x - ROW_LENGTH / 2 + GROUP_AT[group]! + span / 2
    // Bar `k % BARS` of the group, offset across its own length.
    const across = ((k % BARS) - (BARS - 1) / 2) * pitch
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    fineDetailSet(
      pose,
      along + across * c,
      CARD_Y + up + across * s,
      INK_Z,
      0,
      0,
      turn,
      pitch / 2,
      barLength(pitch),
      0.002,
    )
  }
  const bars = fineDetailPlacements(
    kit,
    kit.engine.geometry.box(1, 1, 1),
    kit.black,
    ROWS.length * groups,
    place,
  )
  bars.show(ROWS.length * groups)
  return {}
}

/** The wire grid: 1 mm wires 5 cm apart over a frame of 2.4 m, 15 cm before its board so that each
 *  casts its own shadow on it. */
const GRID_SPAN = 2.4
const GRID_PITCH = 0.05
const GRID_WIRES = Math.round(GRID_SPAN / GRID_PITCH) - 1
const WIRE = 0.001

/** A wire's shape: a cylinder of unit diameter and length, its length on y, six sides. */
const wireShape = (kit: FineDetailKit) => kit.engine.geometry.cylinder(0.5, 0.5, 1, 6)

/** The grid of wires, centred at `x`: at the whole wall a wire is a twelfth of a pixel, and a
 *  right image shows the grid as an even grey veil over its shadows, no beat between them. */
export function fineDetailWireGrid(kit: FineDetailKit, x: number): FineDetailBay {
  fineDetailCard(kit, x, [CARD_SIDE, CARD_SIDE])
  const z = CARD_Z + 0.15
  const grid = fineDetailPlacements(
    kit,
    wireShape(kit),
    kit.black,
    2 * GRID_WIRES,
    (k, _time, pose) => {
      const lying = k >= GRID_WIRES
      const offset = ((k % GRID_WIRES) - (GRID_WIRES - 1) / 2) * GRID_PITCH
      fineDetailSet(
        pose,
        lying ? x : x + offset,
        lying ? CARD_Y + offset : CARD_Y,
        z,
        0,
        0,
        lying ? HALF_PI : 0,
        WIRE,
        GRID_SPAN,
        WIRE,
      )
    },
  )
  grid.show(2 * GRID_WIRES)
  return {}
}

/** The band of single wires along the whole wall, below the cards: its lowest and highest wire,
 *  its depth, its length; the still wires' diameters, metres. */
const BAND_LOW = 1.6
const BAND_HIGH = 1.95
const BAND_Z = WALL_Z + 0.4
const BAND_LENGTH = 27.6
const STILL_WIRES = [0.00025, 0.0005, 0.001, 0.002]
/** The drifting wires a load adds: two drifting slowly, two fast. */
export const DRIFTING_WIRES_PER_LOAD = 4

/** Wire `k` of the drifting ones at `time`: its height and diameter, a hash each. Two of four drift
 *  a few centimetres a second — at the whole wall a hundredth to a tenth of a pixel an image —, two
 *  sweep at a metre or more a second. */
function driftingWireAt(k: number, time: number, pose: FineDetailPose) {
  const fast = k % 4 >= 2
  const [amplitude, pace] = fast
    ? [0.06 + 0.06 * fineDetailHash(k, 1), 6 + 5 * fineDetailHash(k, 2)]
    : [0.02 + 0.03 * fineDetailHash(k, 1), 0.4 + 0.8 * fineDetailHash(k, 2)]
  const middle =
    BAND_LOW + amplitude + (BAND_HIGH - BAND_LOW - 2 * amplitude) * fineDetailHash(k, 3)
  const y = middle + amplitude * Math.sin(pace * time + TAU * fineDetailHash(k, 4))
  const diameter = 0.0003 + 0.0012 * fineDetailHash(k, 5)
  fineDetailSet(
    pose,
    0,
    y,
    BAND_Z - 0.05 * fineDetailHash(k, 6),
    0,
    0,
    HALF_PI,
    diameter,
    BAND_LENGTH,
    diameter,
  )
}

/** The band of single wires thinner than a pixel, across the whole wall: four still, of a quarter to
 *  two millimetres, and the drifting ones the load lays. A right wire is an unbroken faint line,
 *  never dashed, and a slow one creeps without flicker. */
export function fineDetailWireBand(kit: FineDetailKit, mostLoad: number): FineDetailBay {
  const shape = wireShape(kit)
  const still = fineDetailPlacements(
    kit,
    shape,
    kit.black,
    STILL_WIRES.length,
    (k, _time, pose) => {
      const diameter = STILL_WIRES[k]!
      const y = BAND_LOW + ((k + 0.5) * (BAND_HIGH - BAND_LOW)) / STILL_WIRES.length
      fineDetailSet(pose, 0, y, BAND_Z, 0, 0, HALF_PI, diameter, BAND_LENGTH, diameter)
    },
  )
  still.show(STILL_WIRES.length)
  const drifting = fineDetailPlacements(
    kit,
    shape,
    kit.black,
    DRIFTING_WIRES_PER_LOAD * mostLoad,
    driftingWireAt,
    true,
  )
  drifting.mesh.name = 'drifting wires'
  return {
    lay: (load) => drifting.show(DRIFTING_WIRES_PER_LOAD * load),
    animate: drifting.animate,
  }
}
