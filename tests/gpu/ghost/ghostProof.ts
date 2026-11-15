// What every ghost proof asserts of its chart (#1598), its page's numbers printed first as one JSON
// line, every failure listed at once. Its plan, unless the chart's proof names its own: every
// motion at 12 and at 120 images a second (the reached), slow, normal and very fast — under a pixel
// an image to past the mover's width —, and at 30 at the normal speed. Each moved world is played
// beside its twin, the same chart walking the same motion on the same sequences, its mover's mark
// hidden till the stop (`ghostPlay.ts`), the temporal sequences running as a page's run them. In
// motion, at its instants, and after the stop, each image till both hold: every pixel the mover
// left is the twin's to the bit past the images its pass takes to follow a mover (`ghostPasses.ts`:
// none stated, none) and, in motion, the motion blur's streak. From the pass's forgetting images
// after the stop on: every pixel, every channel, the twin's, to the two histories' residue under
// one display step each — to the bit for a pass that keeps no history. The two worlds draw each
// image from the same sequences, or the proof fails where they part. The chart is sound: its mark's
// signature shows where it rests (`signatureShown`, `showsAt`); its motion sweeps a wake; every
// world holds, and not before its pass forgot the motion: a view held sooner keeps what it held.
// No picture reaches the disk unless asked: on failure, the worst image, its twin's and their
// difference eight times over; the contact sheets of the cases `TRILLION3D_GHOST_SHEETS` names
// (`sheetFiles.ts`), and the run's last line their count and bytes — both in
// `.mesure/out/ghost/<id>/<regime>/`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { differenceImage } from './ghostReading.ts'
import type { GhostReading, Plan, Regime } from './ghostPage.ts'
import { SPEEDS, type Speed } from '../../../bench/kit/charts/ghost.ts'
import { SIZE } from './ghostWorld.ts'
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
 *  to 30 minutes, not measured. */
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
/** The regime a run plays alone, by its name (`TRILLION3D_GHOST_REGIME`); left out, each. */
const ONLY = process.env.TRILLION3D_GHOST_REGIME
/** The longest a regime's proof may take: its worlds (`PLANS`), the slowest walk 720 images. */
const WITHIN_MS = 3_600_000

/** Every failure of `read`, in words. */
function failuresOf(read: GhostReading) {
  const failures: string[] = []
  const { signature, black } = read
  for (const [place, pixels] of Object.entries(black ?? {}))
    if (pixels > 0)
      failures.push(
        `at rest, ${pixels} pixels of the mirror's ${place} black where the reference is not`,
      )
  if (signature.carried === 0) failures.push("the mover's mark shows nowhere where it rests")
  for (const played of read.cases) {
    const name = `${played.motion} ${played.speed} at ${played.cadence}/s`
    if (played.parted)
      failures.push(`${name}: the moved world and its twin parted at ${played.parted}`)
    if (!played.startHeld || !played.holds) failures.push(`${name}: the view never held`)
    // A view held before its pass forgot the motion shows what it held then for good.
    else if (played.heldAfter < played.forget)
      failures.push(
        `${name}: the view held ${played.heldAfter} images after the stop, before its pass forgets in ${played.forget}`,
      )
    if (played.wakePixels === 0) failures.push(`${name}: the motion swept no wake`)
    for (const { at, left, over } of [...played.moving, ...played.after])
      for (const [age, pixels] of Object.entries(over))
        failures.push(
          `${name}, at ${at}: ${pixels} of the ${left} pixels left carry the mover ${age} images after it left`,
        )
    const { apart, restLevels, forget } = played
    if (apart)
      failures.push(
        `${name}, ${apart.image} images after the stop (forgotten in ${forget}): apart from the twin past ${restLevels} levels ${JSON.stringify(apart.counts)} in ${JSON.stringify(apart.box)}`,
      )
  }
  return failures
}

/** Where a proof of chart `id` in a regime, by its `name`, writes its pictures, when it writes
 *  any. */
const picturesOf = (id: string, { name }: Pick<Regime, 'name'>) =>
  join(REPOSITORY_ROOT, '.mesure', 'out', 'ghost', id, name)

/** The worst image, its twin's and their difference as PNGs (`picturesOf`). */
function writeWorst(read: GhostReading) {
  const { worst, regime, id } = read
  const { size } = regime
  if (!worst) return
  const dir = picturesOf(id, regime)
  mkdirSync(dir, { recursive: true })
  const images = {
    live: worst.live,
    twin: worst.twin,
    difference: differenceImage(worst.live, worst.twin),
  }
  for (const [kind, image] of Object.entries(images))
    writeFileSync(join(dir, `${kind}.png`), encodePng(size.width, size.height, image, true))
  console.log(`the worst image, ${worst.where}, and its twin's are in ${dir}`)
}

/** The ghost proof of the chart `id`, as `title`, in each regime (`regimesOf`) or the one asked, on
 *  the default plans or the chart's own. */
export function proveChart(id: string, title: string, plans: Plans = PLANS) {
  for (const regime of regimesOf(plans)) {
    const skip = ONLY !== undefined && ONLY !== regime.name
    test(`${title}, ${regime.name}`, { timeout: WITHIN_MS, skip }, () => proveIn(id, regime))
  }
}

/** The proof of the chart `id` in `regime`. */
async function proveIn(id: string, regime: Regime) {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'ghostPage.ts'),
    'ghostCharts',
  )) as typeof import('./ghostPage.ts')
  const pageErrors: string[] = []
  const dir = picturesOf(id, regime)
  const sheets = sheetFiles(process.env.TRILLION3D_GHOST_SHEETS, dir)
  try {
    const read = await runOnDawn(page.run, { id, regime, sheets }, pageErrors)
    const { worst, ...numbers } = read
    const where = worst && { score: worst.score, where: worst.where }
    console.log(JSON.stringify({ ...numbers, worst: where }))
    assert.deepEqual([...read.errors, ...pageErrors], [])
    const failures = failuresOf(read)
    if (failures.length) writeWorst(read)
    assert.deepEqual(failures, [])
  } finally {
    const written = sheets?.written()
    if (written)
      console.log(`contact sheets: ${written.files} files, ${written.bytes} bytes in ${dir}`)
  }
}
