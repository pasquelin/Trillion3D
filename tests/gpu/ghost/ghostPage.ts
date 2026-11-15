// The page of the ghost proofs (#1598): one chart (`bench/kit/charts/`), each of its motions at each
// cadence and speed of the plan, in fresh worlds on Dawn (`ghostWorld.ts`). At rest, the moved world
// (`ghostPlay.ts`) against a fresh world set at the final pose from its first frame, after their
// holds, up to what two fresh worlds differ by — a second one drawn on past its hold for the moved
// one's images, which nothing moved —; in motion, against the engine's reference of each instant, a
// fresh world in reference mode at that pose: no history of the image, the light's converged there.
import { CHARTS } from '../../../bench/kit/charts/index.ts'
import { atSpeed, MOTIONS, SPEEDS, type Speed } from '../../../bench/kit/charts/ghost.ts'
import type { ChartMotion } from '../../../bench/kit/charts/chart.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { AGES, coverOf, grown } from './wake.ts'
import { signatureShown } from './ghostReading.ts'
import { dressedOf, drawnOnImage, freshImage, SIZE } from './ghostWorld.ts'
import { play, type Worst } from './ghostPlay.ts'
import { PASSES } from './ghostPasses.ts'

/** The shares of a motion's path it is read at in motion, each taken to a whole twelfth of a
 *  second — an image at 12, 60 and 120 a second, at 30 where it is a sixth. */
const SHARES = [4 / 9, 8 / 9]
/** The step a reference world lives a frame: a still world, held, whose time no motion reads. */
const REFERENCE_STEP_MS = 1000 / 120

/** What a proof plays: each cadence, images a second, at its speeds. */
type Plan = readonly { cadence: number; speeds: readonly Speed[] }[]

/** The instants `motion` is read at, seconds: its shares (`SHARES`) on whole twelfths of a second,
 *  inside the motion, each once. */
const instantsOf = ({ seconds }: ChartMotion) =>
  [...new Set(SHARES.map((share) => Math.round(share * seconds * 12) / 12))].filter(
    (t) => t > 0 && t < seconds,
  )

/** Whether the instant `t` is an image at `cadence` with the images of every band behind it. */
const readAt = (t: number, cadence: number) =>
  Math.abs(t * cadence - Math.round(t * cadence)) < 1e-6 && Math.round(t * cadence) >= AGES

export async function run({ id, plan }: { id: string; plan: Plan }) {
  const chart = CHARTS.find((each) => each.id === id)
  const forgets = PASSES[id]
  if (!chart || !forgets) throw new Error(`no chart ${id} with a pass's forgetting`)
  const runtime = keepWorldRuntime()
  const errors: string[] = []
  const dressed = await dressedOf(chart)
  const normal = dressed.motions[MOTIONS[0]]!
  const final = normal.at(normal.seconds)
  // The references of each motion's instants at each speed, drawn once: still worlds, read at
  // every cadence the instant is an image of.
  const references = new Map<string, Map<number, Uint8Array>>()
  for (const name of MOTIONS)
    for (const speed of new Set(plan.flatMap(({ speeds }) => speeds))) {
      const motion = atSpeed(dressed.motions[name]!, SPEEDS[speed])
      const cadences = plan.filter(({ speeds }) => speeds.includes(speed))
      const instants = new Map<number, Uint8Array>()
      for (const at of instantsOf(motion)) {
        if (!cadences.some(({ cadence }) => readAt(at, cadence))) continue
        const reference = await freshImage(chart, REFERENCE_STEP_MS, motion.at(at), true)
        if (!reference.holds) errors.push(`the reference of ${name} ${speed} at ${at} s never held`)
        instants.set(at, reference.image)
      }
      references.set(`${name} ${speed}`, instants)
    }
  // The chart is sound where its mover's signature shows: a fresh world with the mover at its
  // start, camera at rest, against the first fresh world at rest — over what the rest boxes cover
  // and the start's do not, against the room off both and their edges.
  const screen = { ...SIZE, fov: dressed.fov }
  const start = normal.at(0)
  const [atRest, atStart] = [final, start].map((pose) => coverOf(screen, pose, dressed.boxes(pose)))
  const carrier = atRest!.map((on, p) => on & ~atStart![p]! & 1)
  const around = grown(
    screen,
    atRest!.map((on, p) => on | atStart![p]!),
  )
  const away = await freshImage(chart, 1000 / plan[0]!.cadence, start)
  if (!away.holds) errors.push('the fresh world of the mover at its start never held')
  const cases: Awaited<ReturnType<typeof play>>['reading'][] = []
  const floors: Record<number, { maxChannel: number; differing: number }> = {}
  let signature: ReturnType<typeof signatureShown> | null = null
  let worst: Worst | null = null
  for (const { cadence, speeds } of plan) {
    const step = 1000 / cadence
    const fresh = await freshImage(chart, step, final)
    const again = await drawnOnImage(chart, step, final, Math.round(normal.seconds * cadence))
    if (!fresh.holds || !again.holds) errors.push(`a fresh world at ${cadence}/s never held`)
    const apart = compareImages(fresh.image, again.image, { alpha: false })
    floors[cadence] = { maxChannel: apart.maxChannelError, differing: apart.differentPixels }
    signature ??= signatureShown(fresh.image, away.image, dressed.signature, carrier, around)
    for (const speed of speeds)
      for (const name of MOTIONS) {
        const kept = references.get(`${name} ${speed}`)!
        const played = await play({
          chart,
          dressed,
          name,
          speed,
          motion: atSpeed(dressed.motions[name]!, SPEEDS[speed]),
          cadence,
          fresh: fresh.image,
          floor: apart.maxChannelError,
          references: new Map([...kept].filter(([at]) => readAt(at, cadence))),
          forgets,
          runtime,
        })
        cases.push(played.reading)
        if (played.worst && played.worst.score > (worst?.score ?? 0)) worst = played.worst
      }
  }
  return { id, errors, size: SIZE, moving: forgets.moving, signature, floors, cases, worst }
}

export type GhostReading = Awaited<ReturnType<typeof run>>
