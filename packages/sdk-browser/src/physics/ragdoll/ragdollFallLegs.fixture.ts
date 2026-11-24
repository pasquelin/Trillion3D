// What ragdollFallLegs.test.ts and ragdollFallBody.test.ts read of a falling body: the two falls
// (toppled, tackled), each frame of one — heights over its floor, its legs' bones, its trunk's
// tilt —, and the words that tell a frame in a message.
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { GROUND } from './ragdoll.fixture.ts'
import {
  angleOf,
  centreOf,
  dot,
  G,
  lowestOf,
  minus,
  once,
  tipOf,
  tune,
  UP,
  WAYS as WAY,
} from './ragdollBehaviour.fixture.ts'
import {
  DEG,
  deg,
  frames,
  jointOf,
  n,
  rankOf,
  seconds,
  trunkOf,
} from './ragdollBehaviourBody.fixture.ts'
import { solesHeight, solesOf, staged } from './ragdollBehaviourStand.fixture.ts'
import { massCentre, partMasses } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Each fall's shove, legs a second; how long each is watched from it, s — a second past a chest
 *  down as late as 2 s. */
const SPEED = { topple: 1, tackle: 2.3 } as const
type Fall = keyof typeof SPEED
export const FALLS = ['topple', 'tackle'] as const
export const WAYS = ['back', 'front'] as const
export const WATCHED = 3
/** A fall as a message's words. */
export const FELL: Record<Fall, string> = { topple: 'toppled', tackle: 'tackled' }
/** A part touches the floor with its lowest point this near it, m: nearer than the module's own
 *  touch (`fall.touch`, 2.9 cm on the test humanoid), so a part read down here is down for it. */
export const TOUCH = 0.02
/** A part of a leg; anything else of the body landing — its arms' ends aside, which brace it — is
 *  something other than its soles. */
const LEG_ROLES: readonly string[] = ['thigh', 'calf', 'foot']
/** A bone stands up off the ground risen past 30° over level from its joint (the sine). */
export const STANDS = Math.sin(30 * DEG)

/** A frame of a fall: its time from the shove, s; its knees' bend from straight, the more bent of
 *  the two, rad; how high over the floor its trunk's lowest part, its seat (its pelvis), its
 *  chest and its pelvis's centre stand; how far its centre of mass stands from its ankles' middle;
 *  its trunk's tilt from upright, rad, and its lean the way it falls — that tilt signed, from up
 *  toward the shove's way, less than none leaning against it —; each shin's rise from its knee to
 *  its ankle — the sine of its angle over level — and whether its knee is on the floor; the most
 *  any bone of its legs rises so from its joint; each sole's lowest point over where its stance
 *  stood it; the lowest of its arms' ends over the floor; and whether anything else is down: a
 *  part no leg's nor an arm's end, or a knee. */
interface Frame {
  t: number
  knees: number
  trunk: number
  seat: number
  chest: number
  hip: number
  onto: number
  tilt: number
  lean: number
  shins: { rise: number; kneeDown: boolean }[]
  legs: number
  soles: number[]
  hands: number
  landed: boolean
}

/** A bone of `ragdoll`'s from its joint to its far end. */
const boneOf = (ragdoll: Ragdoll, k: number) => minus(tipOf(ragdoll, k), jointOf(ragdoll, k))

/** The parts that end `ragdoll`'s arms, left then right: its hands, else its forearms
 *  (`ragdollArms.h` endOf). */
export const armEndsOf = (ragdoll: Ragdoll) =>
  ([-1, 1] as const).map((side) => {
    const hand = ragdoll.asset.parts.findIndex((p) => p.role === 'hand' && p.side === side)
    return hand >= 0 ? hand : ragdoll.part('lowerArm', side).index
  })

/** What reads a frame of `ragdoll`'s fall over the floor at `floor`, shoved along `way`, made
 *  before the shove — its soles' heights read from where its stance stands them — and read at time
 *  `t`. A bone's rise is over level from its joint; a part's height its lowest point's over the
 *  floor. A knee is down with its shin's near end on the floor: the humanoid stands on its shins'
 *  far ends. */
function framer(ragdoll: Ragdoll, floor: number, way: Vector3) {
  const stood = solesHeight(ragdoll)
  const [pelvis, spine, chest] = (['pelvis', 'spine', 'chest'] as const).map((role) =>
    rankOf(ragdoll, role),
  )
  const legs = ([-1, 1] as const).map((side) => [
    rankOf(ragdoll, 'thigh', side),
    rankOf(ragdoll, 'calf', side),
  ])
  const soles = solesOf(ragdoll)
  const { parts } = ragdoll.asset
  const roles = parts.map((part) => part.role as string)
  const ends = armEndsOf(ragdoll)
  const others = roles.flatMap((role, k) =>
    LEG_ROLES.includes(role) || ends.includes(k) ? [] : [k],
  )
  // Its centre of mass weighed as the module runs its parts (`partMasses`).
  const masses = partMasses(ragdoll.asset)
  const rise = (k: number) => boneOf(ragdoll, k).y / boneOf(ragdoll, k).length()
  const over = (k: number) => lowestOf(ragdoll, k) - floor
  const kneeOn = (k: number) => jointOf(ragdoll, k).y - floor <= parts[k].radius + TOUCH
  return (t: number): Frame => {
    const shins = legs.map(([, calf]) => ({ rise: rise(calf), kneeDown: kneeOn(calf) }))
    const centre = massCentre(ragdoll, masses)
    const [left, right] = legs.map(([, calf]) => tipOf(ragdoll, calf))
    const trunk = trunkOf(ragdoll)
    return {
      t,
      knees: maxOf(
        legs.map(([thigh, calf]) => angleOf(boneOf(ragdoll, thigh), boneOf(ragdoll, calf))),
      ),
      trunk: minOf([pelvis, spine, chest].map(over)),
      seat: over(pelvis),
      chest: over(chest),
      hip: centreOf(ragdoll, pelvis).y - floor,
      onto: centre.distanceTo(left.add(right).multiplyScalar(0.5)),
      tilt: angleOf(trunk, UP),
      lean: Math.atan2(dot(trunk, way), dot(trunk, UP)),
      shins,
      legs: maxOf(legs.flat().map(rise)),
      soles: soles.map((k) => lowestOf(ragdoll, k) - stood),
      hands: minOf(ends.map(over)),
      landed: minOf(others.map(over)) <= TOUCH || shins.some((shin) => shin.kneeDown),
    }
  }
}

/** The `balance` row staged, its steps turned off (`step.most` 0), and shown, `by`'s shove toward
 *  `toward`: every frame of its fall for `WATCHED`; the first its balance is lost in (`lostBalance`;
 *  −1 never); its pelvis's centre over the floor as it stood; the share of its weight its legs carry
 *  at the least (`fall.tone` as strongly as it reacts); the speed a drop of `fall.land` lands at,
 *  m/s; the error a joint bearing a load gives its whole torque at (`muscle.give`), rad; and its
 *  shin's length, m — run once a process for each. */
export const fallen = once(async (by: Fall, toward: 'back' | 'front') => {
  const { world, ragdoll, id } = await staged(ragdollBehaviour('balance'))
  tune(world, id, { step: { most: 0 } }, ragdoll.measures)
  const floor = world.ground.position.y + GROUND[1] / 2
  const stood = centreOf(ragdoll, rankOf(ragdoll, 'pelvis')).y - floor
  const frameAt = framer(ragdoll, floor, new Vector3(...WAY[toward]))
  ragdoll.show('balance', {}, { kind: 'shove', toward, speed: SPEED[by] })
  const seen: Frame[] = []
  let lost = -1
  for (let f = 0; f < frames(WATCHED); f++) {
    world.run(1)
    if (lost < 0 && ragdoll.is('lostBalance')) lost = f
    seen.push(frameAt(seconds(f + 1)))
  }
  const { tone, reactions, land } = ragdoll.tuning.fall
  const lands = Math.sqrt(2 * G * land * ragdoll.measures.leg)
  const { give } = ragdoll.tuning.muscle
  const shin = boneOf(ragdoll, rankOf(ragdoll, 'calf', -1)).length()
  return { seen, lost, stood, tone: tone * reactions, lands, give, shin }
})

/** Frame `k` of `seen` as its time from the shove, for a message. */
export const when = (seen: readonly Frame[], k: number) =>
  k < 0 ? 'never' : `${n(seen[k].t, 2)} s`
/** The angle of a rise (a sine), for a message. */
export const riseDeg = (rise: number) => deg(Math.asin(Math.min(1, Math.max(-1, rise))))
