// What every ghost proof asserts of its chart (#1598), its page's numbers printed first as one JSON
// line, every failure listed at once. Its plan: every motion at 12 and at 120 images a second (the
// reached), slow, normal and very fast — under a pixel an image to past the mover's width —, and at
// 30 at the normal speed. At rest, for each motion, cadence and speed: the moved world's image
// the fresh world's past the floor nowhere — wake, mover, rim, room —, and no pixel of the wake past
// the room's signature once the pass's own forgetting images have passed. In motion: no pixel the
// mover left past the images the pass needs to forget it carries more of its signature than the
// room does anywhere — where the pass states that number (`ghostPasses.ts`); else printed alone,
// not asserted. The chart is sound: its mover's signature shows where it rests against an image of
// it at its start, above all the room differs by (`signatureShown`); its
// motion sweeps a wake, every world holds. No picture reaches the disk unless asked: on failure, the
// worst image, its reference and their difference eight times over; the contact sheets of the cases
// `TRILLION3D_GHOST_SHEETS` names (`sheetFiles.ts`), and the run's last line their count and bytes —
// both in `.mesure/out/ghost/<id>/<regime>/`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { differenceImage } from './ghostReading.ts'
import type { GhostReading, Regime } from './ghostPage.ts'
import { SIZE } from './ghostWorld.ts'
import { sheetFiles } from './sheetFiles.ts'

/** The regimes a ghost proof plays its chart in (`Regime`), each a test of its own.
 *
 *  `plain`: a small canvas, 320 × 180, which the engine draws at scale 1 — no upscale —, each
 *  cadence — the owner's 12 and 30, 120 the reached — at its speeds. With three motions, 47 small
 *  worlds: 21 moved, a fresh one a cadence, a still one a cadence and speed (7, each region's
 *  floor), the mover at its start once (the chart's soundness), 15 references of instants in
 *  motion (`ghostPage.ts`); about 6 minutes.
 *
 *  `page`: the Debug page's own display, 3132 × 2108 device pixels (1566 × 1054 at a density of
 *  2), which the engine draws at its default fraction for that display, about half a side, the
 *  temporal chain upscaling to the display; its render scale steps down a tenth at the motion's
 *  middle and back at its stop, as the page's automatic resolution moves while the mover does; at
 *  60 images a second, slow — the owner's setting where he saw the trail — and very fast. 22
 *  worlds of 6.6 million pixels: 6 moved, a fresh one, 2 still, the start, 12 references; by
 *  estimate 10 to 25 minutes, not measured. */
const REGIMES: readonly Regime[] = [
  {
    name: 'plain',
    size: SIZE,
    plan: [
      { cadence: 12, speeds: ['slow', 'normal', 'veryFast'] },
      { cadence: 30, speeds: ['normal'] },
      { cadence: 120, speeds: ['slow', 'normal', 'veryFast'] },
    ],
    scaleStep: null,
  },
  {
    name: 'page',
    size: { width: 3132, height: 2108 },
    plan: [{ cadence: 60, speeds: ['slow', 'veryFast'] }],
    scaleStep: 0.9,
  },
]
/** The regime a run plays alone, by its name (`TRILLION3D_GHOST_REGIME`); left out, each. */
const ONLY = process.env.TRILLION3D_GHOST_REGIME
/** The longest a regime's proof may take: its worlds (`REGIMES`), the slowest walk 720 images. */
const WITHIN_MS = 3_600_000

/** Every failure of `read`, in words. */
function failuresOf(read: GhostReading) {
  const failures: string[] = []
  const { signature, moving, black } = read
  for (const [place, pixels] of Object.entries(black ?? {}))
    if (pixels > 0)
      failures.push(
        `at rest, ${pixels} pixels of the mirror's ${place} black where the reference is not`,
      )
  if (!signature || signature.carried === 0)
    failures.push(
      `the mover's signature shows nowhere above the room: ${JSON.stringify(signature)}`,
    )
  for (const played of read.cases) {
    const name = `${played.motion} ${played.speed} at ${played.cadence}/s`
    const { rest } = played
    if (!played.startHeld || !played.holds) failures.push(`${name}: the view never held`)
    if (played.wakePixels === 0) failures.push(`${name}: the motion swept no wake`)
    const apart = Object.entries(rest.differing).filter(([, pixels]) => pixels > 0)
    if (apart.length)
      failures.push(
        `${name}, at rest: apart from the fresh world ${JSON.stringify(rest.differing)}`,
      )
    if (rest.atForget !== 0)
      failures.push(
        `${name}: ${rest.atForget} wake pixels past the room's signature ${rest.forget} images after the stop (clear after ${rest.trail})`,
      )
    for (const instant of played.moving)
      for (const [age, band] of Object.entries(instant.bands))
        if (moving !== null && Number(age) >= moving && band.over > 0)
          failures.push(
            `${name}, at ${instant.at.toFixed(3)} s: ${band.over} of the ${band.pixels} pixels left ${age} images before carry the mover past the room's ${instant.floor.max.toFixed(1)}`,
          )
  }
  return failures
}

/** Where a proof of chart `id` in `regime` writes its pictures, when it writes any. */
const picturesOf = (id: string, regime: Regime) =>
  join(REPOSITORY_ROOT, '.mesure', 'out', 'ghost', id, regime.name)

/** The worst image, its reference and their difference as PNGs (`picturesOf`). */
function writeWorst(read: GhostReading) {
  const { worst, regime, id } = read
  const { size } = regime
  if (!worst) return
  const dir = picturesOf(id, regime)
  mkdirSync(dir, { recursive: true })
  const images = {
    live: worst.live,
    reference: worst.reference,
    difference: differenceImage(worst.live, worst.reference),
  }
  for (const [kind, image] of Object.entries(images))
    writeFileSync(join(dir, `${kind}.png`), encodePng(size.width, size.height, image, true))
  console.log(`the worst image, ${worst.where}, and its reference are in ${dir}`)
}

/** The ghost proof of the chart `id`, as `title`, in each regime (`REGIMES`) or the one asked. */
export function proveChart(id: string, title: string) {
  for (const regime of REGIMES) {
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
