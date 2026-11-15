// The page of the ghost proofs (#1598): one chart (`bench/kit/charts/`), each of its motions at each
// cadence asked, in fresh worlds on Dawn (`ghostWorld.ts`). At rest, the moved world (`ghostPlay.ts`)
// against a fresh world set at the final pose from its first frame, after their holds, up to what
// two fresh worlds differ by — a second one drawn on past its hold for the moved one's images, which
// nothing moved —; in motion, against the engine's reference of each instant, a fresh world in
// reference mode at that pose: no history of the image, the light's converged there.
import { CHARTS } from '../../../bench/kit/charts/index.ts'
import { MOTIONS, type Motion } from '../../../bench/kit/charts/ghost.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { coverOf, grown } from './wake.ts'
import { signatureContrast } from './ghostReading.ts'
import { dressedOf, drawnOnImage, freshImage, SIZE } from './ghostWorld.ts'
import { play, type Worst } from './ghostPlay.ts'
import { PASSES } from './ghostPasses.ts'

/** The instants a motion is read at in motion, seconds: whole images at 12, 30 and 120 a second,
 *  each with eight images of 12 a second behind it, so its eight bands are all drawn. */
const INSTANTS = [2 / 3, 4 / 3]
/** The step a reference world lives a frame: a still world, held, whose time no motion reads. */
const REFERENCE_STEP_MS = 1000 / 120

interface GhostAsk {
  id: string
  /** The cadences played, images a second. */
  cadences: readonly number[]
}

export async function run({ id, cadences }: GhostAsk) {
  const chart = CHARTS.find((each) => each.id === id)
  const forgets = PASSES[id]
  if (!chart || !forgets) throw new Error(`no chart ${id} with a pass's forgetting`)
  const runtime = keepWorldRuntime()
  const errors: string[] = []
  const dressed = await dressedOf(chart)
  const first = dressed.motions[MOTIONS[0]]!
  const final = first.at(first.seconds)
  // The references of each motion's instants, drawn once: still worlds, whatever the cadence.
  const references = new Map<Motion, Map<number, Uint8Array>>()
  for (const name of MOTIONS) {
    const motion = dressed.motions[name]!
    const instants = new Map<number, Uint8Array>()
    for (const at of INSTANTS.filter((t) => t < motion.seconds)) {
      const reference = await freshImage(chart, REFERENCE_STEP_MS, motion.at(at), true)
      if (!reference.holds) errors.push(`the reference of ${name} at ${at} s never held`)
      instants.set(at, reference.image)
    }
    references.set(name, instants)
  }
  // The mover where it rests (its box, the first): what its signature is read over, the room off
  // its edges.
  const screen = { ...SIZE, fov: dressed.fov }
  const mover = coverOf(screen, final, dressed.boxes(final).slice(0, 1))
  const around = grown(screen, mover)
  const cases: Awaited<ReturnType<typeof play>>['reading'][] = []
  const floors: Record<number, { maxChannel: number; differing: number }> = {}
  let signature: ReturnType<typeof signatureContrast> | null = null
  let worst: Worst | null = null
  for (const cadence of cadences) {
    const step = 1000 / cadence
    const fresh = await freshImage(chart, step, final)
    const again = await drawnOnImage(chart, step, final, Math.round(first.seconds * cadence))
    if (!fresh.holds || !again.holds) errors.push(`a fresh world at ${cadence}/s never held`)
    const apart = compareImages(fresh.image, again.image, { alpha: false })
    floors[cadence] = { maxChannel: apart.maxChannelError, differing: apart.differentPixels }
    signature ??= signatureContrast(fresh.image, dressed.signature, mover, around)
    for (const motion of MOTIONS) {
      const played = await play({
        chart,
        dressed,
        motion,
        cadence,
        fresh: fresh.image,
        floor: apart.maxChannelError,
        references: references.get(motion)!,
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
