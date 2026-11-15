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
// motion sweeps a wake, every world holds. On failure, the worst image, its reference and their
// difference eight times over are written to `.mesure/out/ghost/<id>/`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { differenceImage } from './ghostReading.ts'
import type { GhostReading } from './ghostPage.ts'

/** What a ghost proof plays: each cadence, images a second — the owner's 12 and 30, 120 the
 *  reached —, at its speeds. With three motions, 43 small worlds: 21 moved, a fresh pair a cadence,
 *  the mover at its start once (the chart's soundness),
 *  15 references of instants in motion (`ghostPage.ts`). */
const PLAN = [
  { cadence: 12, speeds: ['slow', 'normal', 'veryFast'] },
  { cadence: 30, speeds: ['normal'] },
  { cadence: 120, speeds: ['slow', 'normal', 'veryFast'] },
] as const
/** The longest a proof may take: its small worlds (`PLAN`), each opened and held in seconds, the
 *  slowest walk 720 images. */
const WITHIN_MS = 3_600_000

/** Every failure of `read`, in words. */
function failuresOf(read: GhostReading) {
  const failures: string[] = []
  const { signature, moving } = read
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

/** The worst image, its reference and their difference as PNGs, under `.mesure/out/ghost/<id>/`. */
function writeWorst(read: GhostReading) {
  const { worst, size, id } = read
  if (!worst) return
  const dir = join(REPOSITORY_ROOT, '.mesure', 'out', 'ghost', id)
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

/** The ghost proof of the chart `id`, as `title`. */
export function proveChart(id: string, title: string) {
  test(title, { timeout: WITHIN_MS }, async () => {
    const page = (await loadPage(
      resolve(import.meta.dirname, 'ghostPage.ts'),
      'ghostCharts',
    )) as typeof import('./ghostPage.ts')
    const pageErrors: string[] = []
    const read = await runOnDawn(page.run, { id, plan: PLAN }, pageErrors)
    const { worst, ...numbers } = read
    const where = worst && { score: worst.score, where: worst.where }
    console.log(JSON.stringify({ ...numbers, worst: where }))
    assert.deepEqual([...read.errors, ...pageErrors], [])
    const failures = failuresOf(read)
    if (failures.length) writeWorst(read)
    assert.deepEqual(failures, [])
  })
}
