/**
 * What a ghost proof walks in each of the colour bounce's charts (#1598, `bounceChart.ts`,
 * `tests/gpu/ghost/bounceProof.ts`): its mover goes from its way's start to its middle at the
 * chart's speed and stops — the blue column across the room's back, the green panel along the white
 * wall, the green lamp between the red and the blue, the red car along the wall —, the camera
 * strafed to its rest, or both. Its boxes are the mover's, then what its hue tints and what it
 * shades: the white wall a metre past it either way (`TINT`, the hand estimates' "fading to none
 * within a metre"), the floor or ground between it and the wall and its shadow's — in the room,
 * the side wall it comes within a metre of too. Its signature is its hue; where it shows at rest,
 * the white it tints there off the mover itself. Its mark is its colour made a grey (`paintMark`),
 * every pass a page's world runs left on: it isolates no history (`'every'`) — the bounce lags,
 * which a world that always stood at its poses has none of (the presence law).
 *
 * The lamp's mover is a light: what it covers is its pool on the floor — its cone's outer edge
 * there — and the wall its pool tints; nothing of it is seen. The pixels it left are the floor and
 * the wall its pool lit and tinted and no longer does: its direct light follows it at once, so what
 * stays there is the light the floor bounced. Its walk starts on the red pool, the green lamp where
 * the red one stands, and stops midway between the red and the blue: the room it never covered is
 * the blue pool and the white past it, and the white past the red pool, which smoke of its green
 * would tint.
 */
import {
  span,
  type ChartBox,
  type ChartPose,
  type ChartWorld,
  type GhostDressed,
  type Vec3,
} from './chart.ts'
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
} from './bounceSituations.ts'

/** How far past a coloured face its tint reaches on a white surface, metres. */
const TINT = 1
/** The hues a mover carries, as signatures (`GhostDressed.signature`): its channel against the two
 *  others'. */
const RED: Vec3 = [1, -0.5, -0.5],
  GREEN: Vec3 = [-0.5, 1, -0.5],
  BLUE: Vec3 = [-0.5, -0.5, 1]

/** What a situation's walk needs beside it: its way's depth, its pose's point with its mover at `x`
 *  on its way being `[x, 0, lane]` — the floor under it: only its place along the way moves
 *  (`SituationMover.along`), its height and its aim are its own, which its walk's `move` keeps —,
 *  how far the camera strafes, its hue, the boxes its image moves with it at `x`, where its hue
 *  shows with it resting at `x`. */
export interface Walked {
  lane: number
  strafe: Vec3
  signature: Vec3
  boxes(x: number): readonly ChartBox[]
  showsAt(x: number): readonly ChartBox[]
}

/** The room's back wall's face, its side walls' faces across; the column's half width and depth. */
const BACK = -ROOM.depth / 2
const SIDES = [-ROOM.width / 2, ROOM.width / 2]
const [COLUMN_X, COLUMN_H, COLUMN_Z] = [COLUMN.size[0] / 2, COLUMN.size[1] / 2, COLUMN.size[2] / 2]

/** The room: the back wall over and round the column, the floor between, and each side wall its
 *  tint reaches — the red one at the walk's start, where the lamp casts the column's shadow too —,
 *  from the back to the column's front and a metre past it, up to a metre over its top; where its
 *  blue shows, the back wall half a metre over its top (+50 % blue by the hand estimate), which the
 *  camera sees past it. */
export const ROOM_WALK: Walked = {
  lane: COLUMN.z,
  strafe: [-1, 0, 0],
  signature: BLUE,
  boxes: (x) => {
    const [x0, x1] = [x - COLUMN_X - TINT, x + COLUMN_X + TINT]
    const top = 2 * COLUMN_H + TINT,
      front = COLUMN.z + COLUMN_Z + TINT
    const sides = SIDES.filter((side) => x0 <= side && side <= x1)
    return [
      { centre: [x, COLUMN.y, COLUMN.z], half: [COLUMN_X, COLUMN_H, COLUMN_Z] },
      span(x0, x1, 0, top, BACK, BACK),
      span(x0, x1, 0, 0, BACK, front),
      ...sides.map((side) => span(side, side, 0, top, BACK, front)),
    ]
  },
  showsAt: (x) => [span(x - 0.5, x + 0.5, 2 * COLUMN_H + 0.2, 2 * COLUMN_H + 0.8, BACK, BACK)],
}

/** The panel's half width; the street's wall's face and height. */
const PANEL_X = PANEL[0] / 2
const { wallZ: WALL, height: WALL_HIGH } = STREET

/** The sunlit panel: the wall it faces, the ground between and its shadow past it, the sun behind
 *  the wall casting it a panel's height away at most; the camera craned down the corridor. */
export const PANEL_WALK: Walked = {
  lane: PANEL_FACE,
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
export const LAMP_WALK: Walked = {
  lane: POOL_Z,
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
export const CAR_WALK: Walked = {
  lane: CAR_LANE,
  strafe: [-2.2, 0, 0],
  signature: RED,
  boxes: (x) => {
    const car = carBox(x, CAR_LANE)
    const [x0, x1] = [x - car.half[0] - TINT, x + car.half[0] + TINT]
    return [
      car,
      span(x0, x1, 0, WALL_HIGH, WALL, WALL),
      span(x0, x1, 0, 0, WALL, CAR_LANE + CAR_HALF_WIDTH + TOP),
    ]
  },
  showsAt: (x) => {
    const { half } = carBox(x)
    return [span(x - half[0], x + half[0], 1, WALL_HIGH, WALL, WALL)]
  },
}

/** The ghost walk of `situation` by `walked`, its mover going from its way's start to its middle at
 *  `speed` metres a second (`ghostWalk`), `world`'s camera at its rest: all of `GhostDressed` but
 *  the page's listener. */
export function walkIn(
  world: Pick<ChartWorld, 'camera'>,
  situation: Situation,
  walked: Walked,
  speed: number,
): Omit<GhostDressed, 'onChange'> {
  const { mover, eye, target, fov } = situation
  const at = (x: number): Vec3 => [x, 0, walked.lane]
  const rest: ChartPose = { mover: at(mover.middle), eye, target }
  const walk = ghostWalk(world, mover.node, {
    rest,
    from: at(mover.middle - mover.reach),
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
