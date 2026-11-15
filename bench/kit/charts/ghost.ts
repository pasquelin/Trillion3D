/**
 * What every ghost chart shares (#1598): a ghost is a trail of what moved, left by a pass that keeps
 * a history of the image. Three motions, each a pure function of time ending on one pose — the
 * mover goes and stops, the camera strafes past the foreground and stops, both at once —; their
 * speed, the same path walked in its time divided, from under a pixel an image to more than the
 * mover's own width; a ceiling on the images a second, the same world time walked in fewer, longer
 * steps, which makes a trail longer and never raises the rate; a pause. On a page the motion plays,
 * holds its stop for a person to watch the wake, and plays again (`ghostPlayer`); a proof walks it
 * once, on the world's fixed time step.
 */
import {
  turned,
  type ChartBox,
  type ChartEngine,
  type ChartMotion,
  type ChartNode,
  type ChartPose,
  type ChartWorld,
  type GhostDressed,
  type Isolation,
  type Vec3,
} from './chart.ts'
import { showContactSheet } from './sheetPage.ts'
import type { Value } from '../controls.ts'
import { lerp, saturate } from '../../../packages/math/src/scalar/reals.ts'
import { addVector3 } from '../../../packages/math/src/vector/vector.ts'

/** The motions a ghost chart offers, by the name its `motion` control gives. */
export const MOTIONS = ['object', 'camera', 'both'] as const
export type Motion = (typeof MOTIONS)[number]

/** The speeds a motion is walked at, by the factor its time is divided by, the slow one first:
 *  how far the mover goes an image decides whether it leaves the pass's neighbourhood, its
 *  reprojection's reach, the screen. */
export const SPEEDS = { slow: 0.25, normal: 1, fast: 4, veryFast: 16 } as const
export type Speed = keyof typeof SPEEDS

/** `motion` walked `factor` times as fast: the same path, its time divided. */
export const atSpeed = (motion: ChartMotion, factor: number): ChartMotion => ({
  seconds: motion.seconds / factor,
  at: (t) => motion.at(t * factor),
})

/** The ceiling on the images a second, a choice (`world.maxFrameRate`): `display` first, no
 *  ceiling, the display's own rate or what the frame holds under it; then 60, 30 and 12. A
 *  ceiling only lowers the rate: one above what the frame holds changes nothing. */
const AT_MOST = ['display', '60', '30', '12'] as const

/** What a page's player holds: the motion it plays as chosen, when it started at the world's time
 *  (null till its next frame), and what the `contactSheet` button does with it. */
interface Player {
  motion: ChartMotion
  start: number | null
  press(): void
}

/** The player of the page shown, which the `contactSheet` button presses: held weakly — its
 *  world's frame hook holds it —, so a page let go lets it go. A proof never plays one. */
let shownPlayer: WeakRef<Player> | null = null

/** The controls every ghost chart offers: the motion, its speed, the ceiling on the images a
 *  second, the pause, the freeze (`stand`), and the contact sheet of one play (`sheetPage.ts`). The
 *  key says what the control does, the panel's label is made of it. */
export const GHOST_CONTROLS = {
  motion: MOTIONS,
  speed: Object.keys(SPEEDS) as readonly Speed[],
  imagesPerSecondAtMost: AT_MOST,
  pause: false,
  freeze: false,
  contactSheet: () => shownPlayer?.deref()?.press(),
} as const

/**
 * The pause and the freeze of a page's panel, told its values: the pause stands the world's clock,
 * what moves with it, and the engine draws on — its histories converge on the still view, and a
 * trail they held fades away —; the freeze stands the clock and draws no image from the next frame
 * (`world.drawing`), the canvas keeping the last one shown, the trail in it, till it is let go.
 */
export function stand(
  world: Pick<ChartWorld, 'clock' | 'drawing'>,
  values: Readonly<Record<string, Value>>,
) {
  const frozen = values.freeze === true
  world.clock.paused = frozen || values.pause === true
  world.drawing = !frozen
}

/** How long a page holds the stop before the motion plays again, seconds: the time a person
 *  watches the wake. */
const HOLD_SECONDS = 2.5

/** The walk most ghost charts share where theirs leaves it out (`GhostWalk`): the camera strafed
 *  from 2.2 m to the left of its rest, a motion of 1.5 s at the normal speed, a field of 40°. */
const WALK = { strafe: [-2.2, 0, 0] as Vec3, seconds: 1.5, fov: 40 }

const between = (a: Vec3, b: Vec3, u: number): Vec3 => [
  lerp(a[0], b[0], u),
  lerp(a[1], b[1], u),
  lerp(a[2], b[2], u),
]

/** The share of a motion of `seconds` lived at `t`: 0 before it, 1 from its end on. A constant
 *  speed to the stop: the stop is where a history has the most to forget. */
const share = (t: number, seconds: number) => saturate(t / seconds)

/**
 * The three ghost motions over `seconds`, each ending on `rest`: `object`, the mover from `from`
 * to its rest place, the camera at rest; `camera`, the camera strafed from `strafe` off its rest
 * (its aim moved alike) to it, the mover at rest; `both` at once.
 */
export function ghostMotions(
  rest: ChartPose,
  from: Vec3,
  strafe: Vec3,
  seconds: number,
): Record<Motion, ChartMotion> {
  const eye = addVector3<[number, number, number]>([0, 0, 0], rest.eye, strafe),
    target = addVector3<[number, number, number]>([0, 0, 0], rest.target, strafe)
  const posed =
    (moves: boolean, strafes: boolean): ChartMotion['at'] =>
    (t) => {
      const u = share(t, seconds)
      return {
        mover: moves ? between(from, rest.mover, u) : rest.mover,
        eye: strafes ? between(eye, rest.eye, u) : rest.eye,
        target: strafes ? between(target, rest.target, u) : rest.target,
      }
    }
  return {
    object: { seconds, at: posed(true, false) },
    camera: { seconds, at: posed(false, true) },
    both: { seconds, at: posed(true, true) },
  }
}

/**
 * The page's side of the ghost controls, told as `Dressed.onChange`: the motion chosen, at the
 * speed chosen, plays from its start at the world's time — its pose placed ahead of each frame
 * (`world.beforeFrame`) —, holds its stop for `hold` seconds (`HOLD_SECONDS`; none, the motion
 * played again at once, the view never still), and plays again; the ceiling caps the world's
 * images a second (`world.maxFrameRate`, none for `display`); the pause and the freeze stand the
 * world's clock, the motion with it, the freeze its drawing too (`stand`). The frame hook is added
 * at the first call: a proof that never calls it walks
 * the motions itself. At that call it becomes the page's player, which the `contactSheet` button
 * presses (`press`, told the player).
 */
function ghostPlayer(
  world: Pick<ChartWorld, 'beforeFrame' | 'clock' | 'maxFrameRate' | 'drawing'>,
  motions: Readonly<Record<Motion, ChartMotion>>,
  place: (pose: ChartPose) => void,
  hold: number,
  press: (player: Player) => void,
) {
  const player: Player = { motion: motions.object, start: null, press: () => press(player) }
  let hooked = false
  return (values: Readonly<Record<string, Value>>, key?: string) => {
    if (turned(key, 'motion', 'speed')) {
      const chosen = motions[values.motion as Motion] ?? motions.object
      player.motion = atSpeed(chosen, SPEEDS[values.speed as Speed] ?? SPEEDS.normal)
      player.start = null
    }
    if (turned(key, 'imagesPerSecondAtMost')) {
      const most = values.imagesPerSecondAtMost
      world.maxFrameRate = most === 'display' ? Infinity : Number(most)
    }
    if (turned(key, 'pause', 'freeze')) stand(world, values)
    if (hooked) return
    hooked = true
    shownPlayer = new WeakRef(player)
    world.beforeFrame(({ time }) => {
      const start = (player.start ??= time)
      const { motion } = player
      place(motion.at((time - start) % (motion.seconds + hold)))
    })
  }
}

/** A material a chart makes (`ChartEngine.material`). */
type ChartMaterial = ReturnType<ChartEngine['material']['meshStandard']>

/** The grey of a colour, linear: the mean of its channels. Any grey carries no hue — a hue
 *  signature's weights sum to zero —; the mean keeps the colour's brightness near. */
const greyOf = ({ r, g, b }: { r: number; g: number; b: number }) => (r + g + b) / 3

/** The mark (`Isolation.mark`) of a mover whose `colour`, the `field` of `material`, carries its
 *  signature: shown, that colour; hidden, its grey (`greyOf`). */
export function colourMark(material: ChartMaterial, field: 'color' | 'emissive', colour: string) {
  return (shown: boolean) => {
    const held = material[field].set(colour)
    if (!shown) held.setScalar(greyOf(held))
  }
}

/** What a ghost chart walks: its rest, where its mover starts, how far off its rest the strafing
 *  camera starts, the motion's seconds at the normal speed, the camera's field — the three the
 *  shared walk's (`WALK`) where left out —, the mover's signature, the boxes its image moves
 *  (`GhostDressed.boxes`), how long a page holds the stop, what it isolates where a ghost proof
 *  holds it (`Isolation`), and how its mover is set at a pose's place where more than its position
 *  moves (the car's wheels turn). */
interface GhostWalk {
  rest: ChartPose
  from: Vec3
  strafe?: Vec3
  seconds?: number
  fov?: number
  signature: Vec3
  boxes(pose: ChartPose): readonly ChartBox[]
  hold?: number
  isolates?: Isolation
  move?: (at: Vec3) => void
}

/** A ghost chart's walk, `mover` its moving node, all a page's player aside: the motions
 *  (`ghostMotions`), the pose written — the mover's place, the camera's eye and aim, its field —
 *  and set at rest. What a chart that drives itself on its page hands back with its own
 *  `onChange` (the car's); `ghostDressed` gives it the page's player. */
export function ghostWalk(world: Pick<ChartWorld, 'camera'>, mover: ChartNode, walk: GhostWalk) {
  const { rest, from, strafe = WALK.strafe, seconds = WALK.seconds, fov = WALK.fov } = walk
  const { signature, boxes, isolates } = walk
  const { move = (at: Vec3) => mover.position.set(...at) } = walk
  const { camera } = world
  const place = (pose: ChartPose) => {
    move(pose.mover)
    camera.fov = fov
    camera.position.set(...pose.eye)
    camera.lookAt(...pose.target)
    camera.updateMatrixWorld(true)
  }
  const motions = ghostMotions(rest, from, strafe, seconds)
  place(rest)
  return { mover, ...(isolates ? { isolates } : {}), motions, fov, signature, place, boxes }
}

/** A ghost chart's `dress` hands back, `mover` its moving node: its walk (`ghostWalk`), the page's
 *  player (`ghostPlayer`) and its contact sheet (`showContactSheet`), which takes the page's
 *  engine's captures (`ChartEngine.capture`). */
export function ghostDressed(
  world: ChartWorld,
  { capture }: ChartEngine,
  mover: ChartNode,
  walk: GhostWalk,
): GhostDressed {
  const walked = ghostWalk(world, mover, walk)
  const { hold = HOLD_SECONDS } = walk
  const sheet = (player: Player) =>
    void showContactSheet(world, capture?.shown, {
      motion: player.motion,
      restart: () => (player.start = null),
      started: () => player.start,
      hold,
      fov: walked.fov,
      boxes: walked.boxes,
    })
  return { ...walked, onChange: ghostPlayer(world, walked.motions, walked.place, hold, sheet) }
}
