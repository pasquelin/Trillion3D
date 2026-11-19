import assert from 'node:assert/strict'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { axisAngleQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/engine.ts'
import { GROUND, ragdollWorld } from './ragdoll.fixture.ts'
import { block, type World } from './ragdollBehaviour.fixture.ts'
import { felled } from './ragdollGetUp.fixture.ts'
import {
  capsuleIn,
  capsulesOf,
  deepestIn,
  lowOf,
  madeOf,
  mm,
  nameOf,
  SINK,
  surfaceOf,
  type Surface,
} from './ragdollGetUpGround.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A training mat's raised top on the world's floor, m: 4 cm thick, 3 m wide across the body's
 *  fall, 2.6 m long, laid before the body is felled with its near edge `before` ahead of where its
 *  hips lie felled on plain flat ground (`hipsOnFloor`) — under its spine —: felled across that
 *  edge, its hips and its legs lie on the floor beside the mat, its chest and its head on it. Its
 *  clip kneels on the floor — its knees under its hips — and plants its hands under its shoulders,
 *  0.55 m ahead of its hips (`ragdollHumanoid.fixture.ts`): a quarter of a metre over the mat. */
export const MAT = { size: [3, 0.04, 2.6], before: 0.3 } as const

/** The height of the mat's raised top over the world's floor, whose top is at 0, m. */
export const MAT_HEIGHT = MAT.size[1]

/** How long the get-up clip moves on all fours, s, and its hips' height over its own floor at its
 *  first frame and from the end of that motion on, m. */
export const SECONDS = 1
const HIPS = [0.5, 0.44] as const
/** How long the clip that stands (`Staging.stands`) rises from all fours onto its feet, then
 *  stands still there, s. */
const UP = 1
const STILL = 0.5
/** The most steps a get-up of `felledOn` is read over: its blend and its clip, and more. */
export const LONGEST = 600
/** A bone's turn at rest: the humanoid's bones stand unturned (`ragdollHumanoid.fixture.ts`). */
const REST = [0, 0, 0, 1] as const

/** How `felledOn` stages its get-up's clip: its last pose on all fours held `hold` seconds more,
 *  still; or, `stands`, from there up onto its feet and held there — never both (`onAllFours`
 *  refuses them together). */
export interface Staging {
  readonly hold?: number
  readonly stands?: boolean
}

/** A turn of `angle` radians about the unit `axis`, as a clip's track holds it. */
const about = (axis: readonly number[], angle: number) =>
  Array.from(axisAngleQuaternion(new Float64Array(4), axis, angle))

/** The get-up clip, either side: on all fours, face down — its trunk level, its thighs upright
 *  under its hips, its shins laid back along its floor, its arms straight down under its shoulders
 *  —, its hips let down over `SECONDS` from `HIPS[0]` to `HIPS[1]` over that floor: its hands
 *  pressed from 3 cm to 9 cm under it, its shins laid from on it to 6 cm under it, lower than the
 *  body lay at rest — as a fitted ragdoll's capsules, fatter than the body a clip is made for,
 *  reach under its floor where it plants them. Its last pose held `hold` seconds more, still; or,
 *  `stands`, risen from it over `UP` seconds onto its feet — its hips `standing` over its floor,
 *  every bone at its rest — and held there `STILL` seconds. */
function onAllFours(standing: number, { hold = 0, stands = false }: Staging): Clip {
  if (stands && hold > 0)
    throw new Error(
      `onAllFours: a staging both held (hold ${hold} s) and standing (stands): the clip that stands holds no pose on all fours`,
    )
  const keys = stands
    ? [0, SECONDS, SECONDS + UP, SECONDS + UP + STILL]
    : hold > 0
      ? [0, SECONDS, SECONDS + hold]
      : [0, SECONDS]
  const risen = (k: number) => stands && k > 1
  const times = new Float32Array(keys)
  const height = (k: number) => (risen(k) ? standing : k > 0 ? HIPS[1] : HIPS[0])
  const hips = new Float32Array(keys.flatMap((_, k) => [0, height(k), 0]))
  // Each bone's turn at each key: its pose on all fours, then, risen, its rest.
  const turned = (bone: string, turn: readonly number[]) => ({
    name: `${bone}.quaternion`,
    kind: 'quaternion' as const,
    times,
    values: new Float32Array(keys.flatMap((_, k) => (risen(k) ? REST : turn))),
  })
  // Turned down about its right, its spine points ahead and its front at the floor; turned back,
  // a thigh hangs upright again under it.
  const [right, up] = [
    [1, 0, 0],
    [0, 1, 0],
  ]
  const [down, back] = [about(right, -HALF_PI), about(right, HALF_PI)]
  return {
    name: stands ? 'onAllFoursThenUp' : 'onAllFours',
    duration: keys[keys.length - 1],
    tracks: [
      { name: 'hips.position', kind: 'vector' as const, times, values: hips },
      turned('hips', down),
      turned('thighL', back),
      turned('thighR', back),
      turned('calfL', down),
      turned('calfR', down),
      turned('upperArmL', about(up, -HALF_PI)),
      turned('upperArmR', about(up, HALF_PI)),
    ],
  }
}

/** The humanoid felled forward (`felled`) — the mat laid centred at `matAt` first, static or, of
 *  `mass` kg, dynamic, or on plain flat ground (null) —, its writhe off and its get-up at 1 by
 *  `onAllFours` staged as `staging` says,
 *  run a frame at a time until it rises: its world, its ragdoll, model and asset, what it told, its
 *  clips' advance, the mat's mesh (null without) and where its bodies lie as it rises
 *  (`PART_POSE_WORDS` a part, as its page last heard them). Its page rises as it hears a step tell
 *  it at rest, after that step: risen, it is `'animated'`, its model set on what it lies on, but
 *  no step has run set on its ground. Its next frame sends its first pose and its grounded drive;
 *  that frame's step takes its targets from where its bodies lie (`takeFromBodies`) and puts its
 *  pose up at once by what its ground asks (`applyDrive`). */
async function fellOn(matAt: readonly number[] | null, staging: Staging, mass = 0) {
  const world = await ragdollWorld()
  const mat = matAt ? block(world, MAT.size, matAt, mass) : null
  const fell = felled(world, (model) => {
    const clip = onAllFours(model.bone('hips')!.position.y, staging)
    return { faceUp: clip, faceDown: clip }
  })
  for (let f = 0; f < 900 && fell.ragdoll.mode === 'active'; f++) world.run(1, fell.clips)
  return { ...fell, mat, lay: madeOf(world).to.slice() }
}

/** Where the humanoid's hips lie felled on plain flat ground as it rises, along the world's z, m:
 *  it falls toward -z, its head ahead. Read once a process, off the first such fall of its plain
 *  staging, a test's or the mat's own: its fall is the same each time. */
let hipsOnFloor: number | undefined

/** The humanoid of `fellOn` felled across the mat's edge (`onMat`, `MAT`) — static, or dynamic of
 *  `mass` kg —, or on plain flat ground. */
export async function felledOn(onMat: boolean, staging: Staging = {}, mass = 0) {
  if (!onMat) {
    const fell = await fellOn(null, staging)
    if (!staging.hold && !staging.stands) hipsOnFloor ??= fell.lay[2]
    return fell
  }
  const edge = (hipsOnFloor ??= (await fellOn(null, {})).lay[2]) - MAT.before
  return fellOn([0, MAT_HEIGHT / 2, edge - MAT.size[2] / 2], staging, mass)
}

/** What flat ground, its top at 0, asks of the pose `targets` holds (`PART_POSE_WORDS` a part),
 *  its clip made on a floor at `plane`, m: the most a part must rise to stand clear of it, each
 *  part read on that floor — its capsule raised to it when its clip holds it under it —, so that
 *  how deep its capsule reaches under that floor asks nothing (`ragdollGrounded.cpp`). */
export function floorAsks(ragdoll: Ragdoll, targets: Float32Array, plane: number) {
  let most = 0
  for (let k = 0; k < ragdoll.parts.length; k++)
    most = Math.max(most, -Math.max(lowOf(capsuleIn(ragdoll, targets, k)), plane))
  return most
}

/** How `world`'s one ragdoll stands off the pose its targets hold raised by `raise` along up, m —
 *  its bodies as its page last heard them (`Made.to`), its targets as its page last sent them —:
 *  the part farthest from it and how far, and the part highest over it and how high (under 0:
 *  under it). */
export function offRaised(world: World, ragdoll: Ragdoll, raise: number) {
  const { to, pose } = madeOf(world),
    { targets } = pose
  let far = { by: -Infinity, part: '' },
    high = { by: -Infinity, part: '' }
  for (let k = 0; k < ragdoll.parts.length; k++) {
    const o = k * PART_POSE_WORDS,
      part = nameOf(ragdoll.parts[k])
    const over = to[o + 1] - targets[o + 1] - raise
    const off = Math.hypot(to[o] - targets[o], over, to[o + 2] - targets[o + 2])
    // A body, a target or the raise not a number would pass every bound read off these maxima.
    assert.ok(Number.isFinite(off), `its ${part} stood ${off} m off its target raised ${raise} m`)
    if (off > far.by) far = { by: off, part }
    if (over > high.by) high = { by: over, part }
  }
  return { far, high }
}

/** Asserts that `world`'s one ragdoll stands on the pose its targets hold raised by `raise`, what
 *  `ground` asks of it: each body within `SINK` of it. */
export function assertRaised(world: World, ragdoll: Ragdoll, raise: number, ground: string) {
  const { far } = offRaised(world, ragdoll, raise)
  assert.ok(
    far.by <= SINK,
    `${ground} asks ${mm(raise)} mm of its pose: its ${far.part} stood ${mm(far.by)} mm off where its target held it raised so`,
  )
}

/** Asserts that its get-up set its model `placed` over the floor, m, on its lowest lying part
 *  there: on it or under it within the slop a body at rest sinks into it, never more than `SINK`
 *  over it — never on the mat's top. */
export function assertOnFloor(placed: number) {
  const off =
    placed < -DEFAULT_PENETRATION_SLOP
      ? `under it past the ${mm(DEFAULT_PENETRATION_SLOP)} mm a body at rest sinks into it`
      : `over it by more than ${mm(SINK)} mm`
  assert.ok(
    placed >= -DEFAULT_PENETRATION_SLOP && placed <= SINK,
    `its model set ${mm(placed)} mm over the floor: ${off}`,
  )
}

/** On the mat laid centred at `matAt`, what lies under the humanoid: the world's floor and the mat
 *  (`surfaceOf`), and how deep each part's capsule lay in the deeper of them where its bodies lay
 *  as its get-up began (`lay`, `PART_POSE_WORDS` a part; `deepestIn`), m. */
export interface Under {
  readonly surfaces: readonly Surface[]
  readonly lain: readonly number[]
}
export function underMat(ragdoll: Ragdoll, lay: Float32Array, matAt: readonly number[]): Under {
  const surfaces = [
    surfaceOf('floor', GROUND, [0, -GROUND[1] / 2, 0]),
    surfaceOf('mat', MAT.size, matAt),
  ]
  const lain = capsulesOf(ragdoll, lay).map((capsule) => deepestIn(capsule, surfaces).depth)
  return { surfaces, lain }
}

/** How much deeper part `k`, its body in `bodies`, stands in what lies under it (`under`) than it
 *  lay as its get-up began, or than `SINK` if that is more, m, and in which; null for a part its
 *  target in `targets` holds under its clip's floor at `plane`, which asks the world's ground's
 *  height over that floor whatever its depth. Held on or over that floor, a part asks what lies
 *  under it (`ragdollGrounded.cpp`): it sinks into it no deeper. */
export function sunkDeeper(
  ragdoll: Ragdoll,
  under: Under,
  { bodies, targets }: { bodies: Float32Array; targets: Float32Array },
  k: number,
  plane: number,
) {
  if (lowOf(capsuleIn(ragdoll, targets, k)) < plane) return null
  const { depth, surface } = deepestIn(capsuleIn(ragdoll, bodies, k), under.surfaces)
  return { by: depth - Math.max(under.lain[k], SINK), surface }
}
