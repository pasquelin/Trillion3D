// What every ghost proof asserts of its chart (#1598), its page's numbers printed first as one JSON
// line — the pixels over as a total and a span of ages, the images after the stop folded —, then
// its failures, one line a case, bounded (`ghostFailures.ts`). Its plan, unless the chart's proof
// names its own: every motion at 12 and at 120 images a second (the reached), slow, normal and very
// fast — under a pixel an image to past the mover's width —, and at 30 at the normal speed, the
// temporal sequences running as a page's run them. A chart is read by one of two laws, by whether
// its pass carries the mover past its boxes (`PassLaw.spreads`, `ghostPasses.ts`), whatever carries
// its mark:
//
// - THE TWIN LAW, a pass that keeps the mover within its boxes — the image's history, its own
//   chart's and the contact shadow's it resolves —: each moved world beside its twin, the same
//   chart walking the same motion on the same sequences, its mover's mark hidden till the stop
//   (`ghostPlay.ts`). In motion, at its instants, and after the stop, each image till both hold:
//   every pixel the mover left is the twin's, past the images its pass takes to follow a mover
//   (`ghostPasses.ts`: none stated, none) and, in motion, the motion blur's streak, to its
//   tolerance (`tolerance.ts`): each pixel, each channel, to the two histories' residue under one
//   display step each (`residueLevels`) — under a step is the engine's own definition of
//   forgotten, in both worlds; to the bit for a pass that keeps no history — and one step of the
//   store the history rounds it into, its own; the block round each pixel, by its mean, to the
//   residue — the reading saying beside it how many differ at all and by how many levels. From the
//   pass's forgetting images after the stop on: every pixel, every channel, the twin's, to that
//   tolerance. The two worlds draw each image from the same sequences, or the proof fails where
//   they part.
// - THE PRESENCE LAW, a pass that carries the mover's mark past its boxes — the light it bounces
//   (the indirect light's, the colour bounce's), the tail its filters spread a shadow by (the
//   shadow cache's), the cards a reflection's rays read (the mirror's, the rough metal's), its
//   presence in every pass (the car's) —: no twin, which would carry none of it, one moved world
//   against worlds that always stood at the poses it shows (`presencePlay.ts`, `references.ts`),
//   on the pixels round which they are smooth, to the same tolerance, the display's dither besides,
//   which a reference draws at an image of its own: in motion the pixels it left past the same
//   images and the room it never covered; after the stop the pixels it left, and from the
//   forgetting images on every pixel, against the rest's.
//
// The chart is sound: its mark's signature shows where it rests (`signatureShown`, `showsAt`); its
// motion sweeps a wake; every world holds, and not before its pass forgot the motion: a view held
// sooner keeps what it held. No picture reaches the disk unless asked: on failure, the worst image,
// the one it was read against and their difference eight times over; the contact sheets of the
// cases `TRILLION3D_GHOST_SHEETS` names (`sheetFiles.ts`), and the run's last line their count and
// bytes — both in `.mesure/out/ghost/<id>/[<situation>/]<regime>/<preset>/`.
//
// Every world opens at a named quality preset, never `'auto'`, whose benchmark gives the bench
// other levels than a browser on the same machine: the chart is proved at each preset its judged
// pass runs at by a path of its own, read from the engine's quality tables (`PassLaw.presets`) — a
// test a regime and a preset —, a preset whose path the engine states no law of declared owed and
// skipped with why (`PassLaw.owed`). A run's first line, and a failing report's, say what its
// worlds drew at (`qualityWords`): a reading is never another level's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { differenceImage } from './ghostReading.ts'
import { failuresOf, qualityWords, skippedPresets, skippedRegimes } from './ghostFailures.ts'
import type { GhostReading, Plan, Regime } from './ghostPage.ts'
import { SPEEDS, type Speed } from '../../../bench/kit/charts/ghost.ts'
import { CHARTS } from '../../../bench/kit/charts/index.ts'
import { situated, type History } from '../../../bench/kit/charts/chart.ts'
import type { QualityPreset } from '../../../packages/sdk-core/src/runtime/qualityNames.ts'
import { dressedOf, SIZE } from './ghostWorld.ts'
import { lawOf } from './ghostPasses.ts'
import { sheetFiles } from './sheetFiles.ts'

/** The plans of the regimes a ghost proof plays its chart in (`Regime`), each regime a test of its
 *  own, unless the chart's proof names its own (`proveChart`).
 *
 *  `plain`: a small canvas, 320 × 180, which the engine draws at scale 1 — no upscale —, each
 *  cadence — the owner's 12 and 30, 120 the reached — at its speeds. With three motions, 21 moved
 *  worlds and their 21 twins, drawn image for image, two fresh worlds at rest (the chart's
 *  soundness), a mirror's reference at rest; by estimate 8 to 12 minutes, not measured.
 *
 *  `page`: the Debug page's own display, 3132 × 2108 device pixels (1566 × 1054 at a density of
 *  2), which the engine draws at its default fraction for that display, about half a side, the
 *  temporal chain upscaling to the display; its render scale steps down a tenth at the motion's
 *  middle and back at its stop, as the page's automatic resolution moves while the mover does; at
 *  60 images a second, slow — the owner's setting where he saw the trail — and very fast. 6 moved
 *  worlds and their twins, two fresh, a mirror's reference, of 6.6 million pixels; by estimate 10
 *  to 30 minutes, not measured.
 *
 *  A chart of the presence law plays no twin: a moved world a case, and a fresh world a pose it is
 *  read at in motion — two a case, one where two cases read one pose —; at the rest, for the cases
 *  of the plan's first cadence, the step the soundness pair lived, that pair's image, drawn
 *  already, and for another cadence's a fresh world of its step, one for all its cases
 *  (`references.ts`). */
const PLANS: Plans = {
  plain: [
    { cadence: 12, speeds: pick('slow', 'normal', 'veryFast') },
    { cadence: 30, speeds: pick('normal') },
    { cadence: 120, speeds: pick('slow', 'normal', 'veryFast') },
  ],
  page: [{ cadence: 60, speeds: pick('slow', 'veryFast') }],
}

/** The plan of each regime (`Regime`): the default's (`PLANS`), or a chart's own. */
type Plans = Readonly<Record<'plain' | 'page', Plan>>

/** The page's canvas, in device pixels. */
const PAGE = { width: 3132, height: 2108 }

/** The speeds of `names`, each the factor `SPEEDS` names it by. */
function pick(...names: Speed[]) {
  return Object.fromEntries(names.map((name) => [name, SPEEDS[name]]))
}

/** The regimes, each on its plan of `plans`. */
const regimesOf = (plans: Plans): readonly Regime[] => [
  { name: 'plain', size: SIZE, plan: plans.plain, scaleStep: null },
  { name: 'page', size: PAGE, plan: plans.page, scaleStep: 0.9 },
]
/** The regime a run plays alone, by its name (`TRILLION3D_GHOST_REGIME`); left out, each; a name
 *  of none, refused (`skippedRegimes`). The preset alike (`TRILLION3D_GHOST_PRESET`,
 *  `skippedPresets`). */
const ONLY = process.env.TRILLION3D_GHOST_REGIME
const ONLY_PRESET = process.env.TRILLION3D_GHOST_PRESET
/** The longest a regime's proof may take: its worlds (`PLANS`), the slowest walk 720 images. */
const WITHIN_MS = 3_600_000

/** One test of a proof: its chart by its id, the situation of it, its regime, its preset. */
type Run = { id: string; situation?: string; regime: Regime; preset: QualityPreset }

/** Where a run writes its pictures, when it writes any. */
const picturesOf = ({ id, situation, regime, preset }: Run) =>
  join(
    REPOSITORY_ROOT,
    ...['.mesure', 'out', 'ghost', id, ...(situation ? [situation.replaceAll(' ', '-')] : [])],
    regime.name,
    preset,
  )

/** The worst image of `run`'s reading `read`, the image it was read against — its twin's, or a
 *  reference's — and their difference as PNGs (`picturesOf`). */
function writeWorst(run: Run, read: GhostReading) {
  const { worst, regime } = read
  const { size } = regime
  if (!worst) return
  const dir = picturesOf(run)
  mkdirSync(dir, { recursive: true })
  const images = {
    live: worst.live,
    [worst.of]: worst.against,
    difference: differenceImage(worst.live, worst.against),
  }
  for (const [kind, image] of Object.entries(images))
    writeFileSync(join(dir, `${kind}.png`), encodePng(size.width, size.height, image, true))
  console.log(`the worst image, ${worst.where}, and its ${worst.of}'s are in ${dir}`)
}

/** What a chart's proof may name of its own: its plans (`PLANS` where left out), the situation of
 *  the chart it walks, and the pass it judges where its chart isolates every pass but judges one —
 *  the presets it is proved at are that pass's (`PassLaw.presets`). */
type ProofAsk = { plans?: Plans; situation?: string; judges?: History }

/** The history `id`'s chart, in its `situation` where named, isolates, read of it dressed in a
 *  world that draws nothing (`dressedOf`). */
async function historyOf(id: string, situation: string | undefined) {
  const chart = CHARTS.find((each) => each.id === id)
  if (!chart) throw new Error(`no chart ${id}`)
  return (await dressedOf(situated(chart, situation))).isolates.history
}

/** The ghost proof of the chart `id`, as `title`, in each regime (`regimesOf`) at each preset its
 *  judged pass runs at by a path of its own (`PassLaw.presets`), or the regime and the preset asked;
 *  the presets the engine states no law of declared owed, skipped with why. */
export async function proveChart(id: string, title: string, ask: ProofAsk = {}) {
  const { plans = PLANS, situation, judges } = ask
  const regimes = regimesOf(plans)
  const skipped = skippedRegimes(
    regimes.map(({ name }) => name),
    ONLY,
  )
  const { presets, owed } = lawOf(judges ?? (await historyOf(id, situation)))
  const notPlayed = skippedPresets(presets, Object.keys(owed), ONLY_PRESET)
  for (const [k, regime] of regimes.entries()) {
    for (const [p, preset] of presets.entries()) {
      const skip = skipped[k] || notPlayed[p]
      const run = { id, ...(situation ? { situation } : {}), regime, preset }
      test(`${title}, ${regime.name}, ${preset}`, { timeout: WITHIN_MS, skip }, () => proveIn(run))
    }
    for (const [preset, why] of Object.entries(owed))
      test(`${title}, ${regime.name}, ${preset}`, { skip: `owed a law: ${why}` }, () => {})
  }
}

/** The proof of `run`. */
async function proveIn(run: Run) {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'ghostPage.ts'),
    'ghostCharts',
  )) as typeof import('./ghostPage.ts')
  const pageErrors: string[] = []
  const dir = picturesOf(run)
  const sheets = sheetFiles(process.env.TRILLION3D_GHOST_SHEETS, dir)
  try {
    const read = await runOnDawn(page.run, { ...run, sheets }, pageErrors)
    const { worst, ...numbers } = read
    const where = worst && { score: worst.score, where: worst.where }
    console.log(qualityWords(read.quality))
    console.log(JSON.stringify({ ...numbers, worst: where }))
    // The report whole — what its worlds drew at, the run's errors, then its cases —, and the
    // worst image written, before the one assertion.
    const failures = failuresOf(read, pageErrors)
    if (failures.length) writeWorst(run, read)
    assert.deepEqual(failures, [])
  } finally {
    const written = sheets?.written()
    if (written)
      console.log(`contact sheets: ${written.files} files, ${written.bytes} bytes in ${dir}`)
  }
}
