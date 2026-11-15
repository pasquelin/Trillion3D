// The page of the ghost proofs (#1598): one chart (`bench/kit/charts/`), each of its motions at
// each cadence and speed of its regime's plan, in fresh worlds on Dawn (`ghostWorld.ts`) on the
// regime's canvas, at the run's quality preset (`Opening.preset`) — never `'auto'` —, their temporal
// sequences running as a page's run them; a chart of situations in the one the run names
// (`situated`). A moved world is read by
// the law of what its chart's pass spreads (`PassLaw.spreads`, `ghostPasses.ts`), whatever carries
// its mark: against its twin, the same chart walking the same motion on the same sequences with its
// mover's mark hidden till the stop, for a pass that keeps the mover within its boxes
// (`ghostPlay.ts`); or, for one that carries it past them — the bounce, a shadow's filtered tail,
// the reflections' cards, every pass at once —,
// against worlds that always stood at the poses it shows (`presencePlay.ts`, `references.ts`). The
// bounds it is held to are those of the history its chart isolates (`ghostPasses.ts`). Before the
// plays, the chart's soundness: two fresh worlds at rest on one sequence, the mark shown and
// hidden, must differ by the mark's signature where it shows at rest (`GhostDressed.showsAt`, its
// boxes where left out); and on a mirror, the live image against the engine's reference at rest
// (`mirrorBlack.ts`).
import { CHARTS } from '../../../bench/kit/charts/index.ts'
import { atSpeed, MOTIONS } from '../../../bench/kit/charts/ghost.ts'
import {
  situated,
  type Chart,
  type ChartMotion,
  type ChartPose,
} from '../../../bench/kit/charts/chart.ts'
import type { QualityPreset } from '../../../packages/sdk-core/src/runtime/qualityNames.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { coverOf } from './wake.ts'
import { signatureShown } from './ghostReading.ts'
import { dressedOf, freshImage, freshPair, type Size } from './ghostWorld.ts'
import { play } from './ghostPlay.ts'
import { playPresence } from './presencePlay.ts'
import { readsOf, referenceStore } from './references.ts'
import type { Worst } from './playWalk.ts'
import { lawOf } from './ghostPasses.ts'
import { blackByPlace } from './mirrorBlack.ts'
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
 *  share its render scale steps by mid-motion (`playWalk.ts`), none for a fixed one. */
export interface Regime {
  readonly name: string
  readonly size: Size
  readonly plan: Plan
  readonly scaleStep: number | null
}

type Dressed = Awaited<ReturnType<typeof dressedOf>>
type Played = Awaited<ReturnType<typeof play>> | Awaited<ReturnType<typeof playPresence>>

/** The instants `motion` is read at at `cadence`, seconds: its shares (`SHARES`) on whole twelfths
 *  of a second, inside the motion, each an image at that cadence, each once — none where no share
 *  falls so, a case its reading then fails by name (`failuresOf`). */
const instantsOf = ({ seconds }: ChartMotion, cadence: number) =>
  [...new Set(SHARES.map((share) => Math.round(share * seconds * 12) / 12))].filter(
    (t) => t > 0 && t < seconds && Math.abs(t * cadence - Math.round(t * cadence)) < 1e-6,
  )

/** Each play of `plan`, in its order: a cadence, a speed by its name, a motion by its name walked
 *  at that speed (`atSpeed`), and the instants it is read at. */
const casesOf = (plan: Plan, { motions }: Dressed) =>
  plan.flatMap(({ cadence, speeds }) =>
    Object.entries(speeds).flatMap(([speed, factor]) =>
      MOTIONS.map((name) => {
        const motion = atSpeed(motions[name]!, factor)
        return { cadence, speed, name, motion, instants: instantsOf(motion, cadence) }
      }),
    ),
  )
type Case = ReturnType<typeof casesOf>[number]

/** Where every motion of a run stops: the canvas, the pose, the step the soundness pair lives, the
 *  preset every world of the run opens at. */
type Rest = { size: Size; final: ChartPose; step: number; preset: QualityPreset }

/** The chart's soundness at `final`, its errors told `errors`: two fresh worlds at rest on one
 *  sequence living `step`, the mark shown and hidden (`freshPair`), over what its boxes cover there;
 *  a mirror's black at rest (`mirrorBlack.ts`), the live image against the reference of the rest.
 *  The image of the world whose mark shows, whether it held, the scale the engine drew it at, and
 *  what it drew at (`qualityOf`). */
async function soundness(
  chart: Chart,
  dressed: Dressed,
  { size, final, step, preset }: Rest,
  errors: string[],
) {
  const screen = { ...size, fov: dressed.fov }
  const fresh = await freshPair(chart, step, final, size, preset)
  if (!fresh.holds) errors.push('a fresh world at rest never held')
  if (fresh.apart)
    errors.push(`the fresh worlds, the mark shown and hidden, parted: ${fresh.apart}`)
  const carrier = coverOf(screen, final, dressed.showsAt ?? dressed.boxes(final))
  const signature = signatureShown(fresh.shown, fresh.hidden, dressed.signature, carrier)
  const places = dressed.mirrorPlaces
  const truth =
    places && (await freshImage(chart, REFERENCE_STEP_MS, final, size, { preset, reference: true }))
  if (truth && !truth.holds) errors.push('the reference at rest never held')
  const black =
    places && truth ? blackByPlace(fresh.shown, truth.image, screen, final, places) : null
  const { holds, shown: image, scale, quality } = fresh
  return { signature, black, quality, shown: { holds, image, scale } }
}

/** The references the plays of a presence chart read (`references.ts`), each case's reads by its
 *  rank in `cases`: a fresh world of `chart` at each pose read on `regime`'s canvas, drawn at the
 *  share of the engine's scale its image is, of the `shown` world's scale; the rest's that world's
 *  image, drawn at `final` living `step`, kept by the store till its last reader took it — what
 *  opens the others holds the scale alone. */
function presenceOf(
  chart: Chart,
  { size, scaleStep }: Regime,
  cases: readonly Case[],
  { final, step, preset }: Rest,
  shown: { holds: boolean; image: Uint8Array; scale: number },
) {
  const reads = cases.map((each) =>
    readsOf(each.motion, each.cadence, each.instants, scaleStep, final),
  )
  const all = reads.flatMap(({ at, rest }) => [...at.values(), rest])
  const drawn = { at: { pose: final, share: 1, stepMs: step }, ...shown }
  const { scale } = shown
  const store = referenceStore(
    (at) =>
      freshImage(
        chart,
        at.stepMs,
        at.pose,
        size,
        at.share === 1 ? { preset } : { preset, renderScale: scale * at.share },
      ),
    all,
    size.width,
    drawn,
  )
  return { reads, store }
}

/** What a run reads before its plays: the law its chart's history holds it to (`lawOf`), its
 *  soundness (`soundness`), and for a chart whose pass spreads past its boxes (`PassLaw.spreads`)
 *  the references its plays read (`presenceOf`) — the image of the soundness pair's world whose
 *  mark shows handed to them alone, none kept by the run: a twin chart's plays read none, and a
 *  presence chart's store lets it go after its last reader. */
async function beforePlays(
  chart: Chart,
  dressed: Dressed,
  regime: Regime,
  cases: readonly Case[],
  rest: Rest,
  errors: string[],
) {
  const law = lawOf(dressed.isolates.history)
  const { signature, black, quality, shown } = await soundness(chart, dressed, rest, errors)
  const presence = law.spreads ? presenceOf(chart, regime, cases, rest, shown) : null
  return { law, signature, black, quality, presence }
}

/** What a run asks: its chart by its id and the situation of it it walks (none: the chart's
 *  own), its regime, the quality preset its worlds open at, and the contact sheets written as each
 *  case ends (`sheets`, none: none built). */
type RunAsk = {
  id: string
  situation?: string
  regime: Regime
  preset: QualityPreset
  sheets: Sheets | null
}

/** The proof's reading of a chart in a regime (`readChart`), the runtime of the world opened last
 *  kept for its plays alone (`keepWorldRuntime`): released as the run ends, whatever it ends on. */
export async function run(ask: RunAsk) {
  const runtime = keepWorldRuntime()
  try {
    return await readChart(ask, runtime)
  } finally {
    runtime.release()
  }
}

/** The reading of chart `id`, in its `situation` where named, in `regime` at `preset`, `runtime`
 *  the runtime of the world opened last. */
async function readChart(
  { id, situation, regime, preset, sheets }: RunAsk,
  runtime: () => WebgpuPagesRuntime | undefined,
) {
  const { plan, size, scaleStep } = regime
  const found = CHARTS.find((each) => each.id === id)
  if (!found) throw new Error(`no chart ${id}`)
  const chart = situated(found, situation)
  const errors: string[] = []
  const dressed = await dressedOf(chart)
  const { history } = dressed.isolates
  const normal = dressed.motions[MOTIONS[0]]!
  const final = normal.at(normal.seconds)
  const rest = { size, final, step: 1000 / plan[0]!.cadence, preset }
  const cases = casesOf(plan, dressed)
  const { law, signature, black, quality, presence } = await beforePlays(
    chart,
    dressed,
    regime,
    cases,
    rest,
    errors,
  )
  const readings: Played['reading'][] = []
  let worst: Worst | null = null
  for (const [k, each] of cases.entries()) {
    const ask = { chart, dressed, ...each, size, scaleStep, preset, law, runtime, sheets }
    const played: Played = presence
      ? await playPresence({ ...ask, references: presence.store, reads: presence.reads[k]! })
      : await play(ask)
    readings.push(played.reading)
    if (played.worst && played.worst.score > (worst?.score ?? 0)) worst = played.worst
  }
  const regimeRead = { name: regime.name, size, scaleStep }
  const opened = presence ? { referencesOpened: presence.store.opened() } : {}
  const read = presence ? 'presence' : 'twin'
  return {
    id,
    ...(situation === undefined ? {} : { situation }),
    regime: regimeRead,
    quality,
    history,
    law: read,
    errors,
    signature,
    black,
    cases: readings,
    worst,
    ...opened,
  }
}

export type GhostReading = Awaited<ReturnType<typeof run>>
