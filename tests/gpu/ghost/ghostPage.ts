// The page of the ghost proofs (#1598): one chart (`bench/kit/charts/`), each of its motions at each
// cadence and speed of its regime's plan, in fresh worlds on Dawn (`ghostWorld.ts`) on the regime's
// canvas, their temporal sequences running as a page's run them. Each moved world is read against
// its twin, the same chart walking the same motion on the same sequences with its mover's mark
// hidden till the stop (`ghostPlay.ts`); the law it is held to is the one of the history its chart
// isolates (`ghostPasses.ts`). Before the plays, the chart's soundness: two fresh worlds at rest on
// one sequence, the mark shown and hidden, must differ by the mark's signature where it shows at
// rest (`GhostDressed.showsAt`, its boxes where left out); and on a mirror, the live image against
// the engine's reference at rest (`mirrorBlack.ts`).
import { CHARTS } from '../../../bench/kit/charts/index.ts'
import { atSpeed, MOTIONS } from '../../../bench/kit/charts/ghost.ts'
import type { ChartMotion } from '../../../bench/kit/charts/chart.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { coverOf } from './wake.ts'
import { signatureShown } from './ghostReading.ts'
import { dressedOf, freshImage, sequencesApart, type Size } from './ghostWorld.ts'
import { play, type Worst } from './ghostPlay.ts'
import { lawOf } from './ghostPasses.ts'
import { blackByPlace, blackPlaces } from './mirrorBlack.ts'
import type { Sheets } from './ghostSheet.ts'

/** The shares of a motion's path it is read at in motion, each taken to a whole twelfth of a
 *  second — an image at 12, 60 and 120 a second, at 30 where it is a sixth. */
const SHARES = [4 / 9, 8 / 9]
/** The step a reference world lives a frame: a still world, held, whose time no motion reads. */
const REFERENCE_STEP_MS = 1000 / 120

/** What a proof plays: each cadence, images a second, at its speeds — by name, the factor the
 *  chart's motions are walked faster by (`atSpeed`). */
export type Plan = readonly { cadence: number; speeds: Readonly<Record<string, number>> }[]

/** A regime a proof plays its chart in (`ghostProof.ts`): its name, its canvas, its plan, the
 *  share its render scale steps by mid-motion (`ghostPlay.ts`), none for a fixed one. */
export interface Regime {
  readonly name: string
  readonly size: Size
  readonly plan: Plan
  readonly scaleStep: number | null
}

/** The instants `motion` is read at at `cadence`, seconds: its shares (`SHARES`) on whole twelfths
 *  of a second, inside the motion, each an image at that cadence, each once. */
const instantsOf = ({ seconds }: ChartMotion, cadence: number) =>
  [...new Set(SHARES.map((share) => Math.round(share * seconds * 12) / 12))].filter(
    (t) => t > 0 && t < seconds && Math.abs(t * cadence - Math.round(t * cadence)) < 1e-6,
  )

/** The proof's reading of chart `id` in `regime`; the contact sheets its run asks written as each
 *  case ends (`sheets`, none: none built). */
export async function run({
  id,
  regime,
  sheets,
}: {
  id: string
  regime: Regime
  sheets: Sheets | null
}) {
  const { plan, size, scaleStep } = regime
  const chart = CHARTS.find((each) => each.id === id)
  if (!chart) throw new Error(`no chart ${id}`)
  const runtime = keepWorldRuntime()
  const errors: string[] = []
  const dressed = await dressedOf(chart)
  const { history } = dressed.isolates
  const law = lawOf(history)
  const normal = dressed.motions[MOTIONS[0]]!
  const final = normal.at(normal.seconds)
  const screen = { ...size, fov: dressed.fov }
  // The chart is sound where its mark shows: two fresh worlds at rest on one sequence, the mark
  // shown and hidden, over what its boxes cover there.
  const step = 1000 / plan[0]!.cadence
  const shown = await freshImage(chart, step, final, size)
  const hidden = await freshImage(chart, step, final, size, { marked: false })
  if (!shown.holds || !hidden.holds) errors.push('a fresh world at rest never held')
  const apart = sequencesApart(shown.sequences, hidden.sequences)
  if (apart) errors.push(`the fresh worlds, the mark shown and hidden, parted: ${apart}`)
  const carrier = coverOf(screen, final, dressed.showsAt ?? dressed.boxes(final))
  const signature = signatureShown(shown.image, hidden.image, dressed.signature, carrier)
  // A mirror's black at rest (`mirrorBlack.ts`): the live image against the reference of the rest.
  const places = blackPlaces(id)
  const truth =
    places && (await freshImage(chart, REFERENCE_STEP_MS, final, size, { reference: true }))
  if (truth && !truth.holds) errors.push('the reference at rest never held')
  const black =
    places && truth ? blackByPlace(shown.image, truth.image, screen, final, places) : null
  const cases: Awaited<ReturnType<typeof play>>['reading'][] = []
  let worst: Worst | null = null
  for (const { cadence, speeds } of plan)
    for (const [speed, factor] of Object.entries(speeds))
      for (const name of MOTIONS) {
        const motion = atSpeed(dressed.motions[name]!, factor)
        const played = await play({
          chart,
          dressed,
          name,
          speed,
          motion,
          cadence,
          size,
          scaleStep,
          instants: instantsOf(motion, cadence),
          law,
          runtime,
          sheets,
        })
        cases.push(played.reading)
        if (played.worst && played.worst.score > (worst?.score ?? 0)) worst = played.worst
      }
  const regimeRead = { name: regime.name, size, scaleStep }
  return { id, regime: regimeRead, history, errors, signature, black, cases, worst }
}

export type GhostReading = Awaited<ReturnType<typeof run>>
