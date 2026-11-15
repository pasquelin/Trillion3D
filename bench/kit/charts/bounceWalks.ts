/**
 * What a ghost proof walks in each situation of the colour bounce (#1598, `colour-bounce.ts`,
 * `tests/gpu/ghost/colour-bounce.gpu.ts`): its mover goes from its way's start to its middle at the
 * chart's speed and stops — the blue column across the room's back, the green panel along the white
 * wall, the green lamp between the red and the blue, the red car along the wall —, the camera
 * strafed to its rest, or both. Its boxes are the mover's, then what its hue tints and what it
 * shades: the white wall a metre past it either way (`TINT`, the hand estimates' "fading to none
 * within a metre"), the floor or ground between it and the wall and its shadow's. Its signature is
 * its hue; where it shows at rest, the white it tints there off the mover itself. Its mark is its
 * colour made a grey (`paintMark`), every pass a page's world runs left on: it isolates no history
 * (`'every'`) — the bounce lags, which a world that always stood at its poses has none of (the
 * presence law).
 *
 * The lamp's mover is a light: what it covers is its pool on the floor — its cone's outer edge
 * there — and the wall its pool tints; nothing of it is seen. The pixels it left are the floor and
 * the wall its pool lit and tinted and no longer does: its direct light follows it at once, so what
 * stays there is the light the floor bounced; the room it never covered is the red and the blue
 * pools and the white beyond, which smoke of its green would tint.
 */
import type { ChartBox, ChartPose, ChartWorld, GhostDressed, Vec3 } from './chart.ts'
import { ghostWalk, paintMark } from './ghost.ts'
import { CAR_HALF_WIDTH, carBox, TOP } from './blockCar.ts'
import {
  CAR_LANE,
  COLUMN,
  LAMPS,
  PANEL,
  PANEL_FACE,
  ROOM,
  STREET,
  type Situation,
  type SituationName,
} from './bounceSituations.ts'

/** How far past a coloured face its tint reaches on a white surface, metres. */
const TINT = 1
/** The hues a mover carries, as signatures (`GhostDressed.signature`): its channel against the two
 *  others'. */
const RED: Vec3 = [1, -0.5, -0.5],
  GREEN: Vec3 = [-0.5, 1, -0.5],
  BLUE: Vec3 = [-0.5, -0.5, 1]

/** The box spanning `x0` to `x1`, `y0` to `y1`, `z0` to `z1`: a face where two are one. */
function span(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): ChartBox {
  const half = (a: number, b: number) => Math.max((b - a) / 2, 0.001)
  return {
    centre: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    half: [half(x0, x1), half(y0, y1), half(z0, z1)],
  }
}

/** What a situation's walk needs beside it: its pose's point with its mover at `x` on its way —
 *  the floor under it: only its place along the way moves (`SituationMover.along`), its height and
 *  its aim are its own, which its walk's `move` keeps —, how far the camera strafes, its hue, the
 *  boxes its image moves with it at `x`, where its hue shows with it resting at `x`. */
interface Walked {
  at(x: number): Vec3
  strafe: Vec3
  signature: Vec3
  boxes(x: number): readonly ChartBox[]
  showsAt(x: number): readonly ChartBox[]
}

/** The room's back wall's face; the column's half width and depth. */
const BACK = -ROOM.depth / 2
const [COLUMN_X, COLUMN_H, COLUMN_Z] = [COLUMN.size[0] / 2, COLUMN.size[1] / 2, COLUMN.size[2] / 2]

/** The room: the back wall over and round the column and the floor between; where its blue shows,
 *  the back wall half a metre over its top (+50 % blue by the hand estimate), which the camera sees
 *  past it. */
const ROOM_WALK: Walked = {
  at: (x) => [x, 0, COLUMN.z],
  strafe: [-1, 0, 0],
  signature: BLUE,
  boxes: (x) => [
    { centre: [x, COLUMN.y, COLUMN.z], half: [COLUMN_X, COLUMN_H, COLUMN_Z] },
    span(x - COLUMN_X - TINT, x + COLUMN_X + TINT, 0, 2 * COLUMN_H + TINT, BACK, BACK),
    span(x - COLUMN_X - TINT, x + COLUMN_X + TINT, 0, 0, BACK, COLUMN.z + COLUMN_Z + TINT),
  ],
  showsAt: (x) => [span(x - 0.5, x + 0.5, 2 * COLUMN_H + 0.2, 2 * COLUMN_H + 0.8, BACK, BACK)],
}

/** The panel's half width; the street's wall's face and height. */
const PANEL_X = PANEL[0] / 2
const { wallZ: WALL, height: WALL_HIGH } = STREET

/** The sunlit panel: the wall it faces, the ground between and its shadow past it, the sun behind
 *  the wall casting it a panel's height away at most; the camera craned down the corridor. */
const PANEL_WALK: Walked = {
  at: (x) => [x, 0, PANEL_FACE],
  strafe: [0, 0.6, 0],
  signature: GREEN,
  boxes: (x) => [
    { centre: [x, PANEL[1] / 2, PANEL_FACE], half: [PANEL_X, PANEL[1] / 2, PANEL[2] / 2] },
    span(x - PANEL_X - TINT, x + PANEL_X + TINT, 0, WALL_HIGH, WALL, WALL),
    span(x - PANEL_X - TINT, x + PANEL_X + TINT, 0, 0, WALL, PANEL_FACE + PANEL[1]),
  ],
  showsAt: (x) => [span(x - PANEL_X, x + PANEL_X, 0.2, PANEL[1], WALL, WALL)],
}

/** The lamps' pool: its radius on the floor, the lamp's cone's outer edge there; its depth. */
const POOL = LAMPS.height * Math.tan(LAMPS.outer)
const POOL_Z = LAMPS.wallZ + LAMPS.before

/** The lamps: the green's pool, the wall it tints up to the lamps' height. */
const LAMP_WALK: Walked = {
  at: (x) => [x, 0, POOL_Z],
  strafe: [-1.5, 0, 0],
  signature: GREEN,
  boxes: (x) => [
    span(x - POOL, x + POOL, 0, 0, POOL_Z - POOL, POOL_Z + POOL),
    span(x - POOL - TINT, x + POOL + TINT, 0, LAMPS.height, LAMPS.wallZ, LAMPS.wallZ),
  ],
  showsAt: (x) => [span(x - 0.6, x + 0.6, 0.2, 1, LAMPS.wallZ, LAMPS.wallZ)],
}

/** The car: the wall beside it, the ground between and its shadow past it, within its height; where
 *  its red shows, the wall over its roof, which the camera sees past it. */
const CAR_WALK: Walked = {
  at: (x) => [x, 0, CAR_LANE],
  strafe: [-2.2, 0, 0],
  signature: RED,
  boxes: (x) => {
    const { centre, half } = carBox(x)
    const [x0, x1] = [x - half[0] - TINT, x + half[0] + TINT]
    return [
      { centre: [centre[0], centre[1], CAR_LANE], half },
      span(x0, x1, 0, WALL_HIGH, WALL, WALL),
      span(x0, x1, 0, 0, WALL, CAR_LANE + CAR_HALF_WIDTH + TOP),
    ]
  },
  showsAt: (x) => [span(x - carBox(x).half[0], x + carBox(x).half[0], 1, WALL_HIGH, WALL, WALL)],
}

const WALKS: Readonly<Record<SituationName, Walked>> = {
  room: ROOM_WALK,
  'sunlit panel': PANEL_WALK,
  lamps: LAMP_WALK,
  car: CAR_WALK,
}

/** The ghost walk of `situation`, by its `name`, its mover going from its way's start to its middle
 *  at `speed` metres a second (`ghostWalk`), `world`'s camera at its rest: all of `GhostDressed` but
 *  the page's listener. */
export function walkIn(
  world: Pick<ChartWorld, 'camera'>,
  situation: Situation,
  name: SituationName,
  speed: number,
): Omit<GhostDressed, 'onChange'> {
  const { mover, eye, target, fov } = situation
  const walked = WALKS[name]
  const rest: ChartPose = { mover: walked.at(mover.middle), eye, target }
  const walk = ghostWalk(world, mover.node, {
    rest,
    from: walked.at(mover.middle - mover.reach),
    strafe: walked.strafe,
    seconds: mover.reach / speed,
    fov,
    signature: walked.signature,
    boxes: (pose) => walked.boxes(pose.mover[0]),
    isolates: { history: 'every', carrier: 'colour', mark: paintMark(mover.paints, mover.colour) },
    move: ([x]) => mover.along(x),
  })
  return { ...walk, showsAt: walked.showsAt(mover.middle) }
}
