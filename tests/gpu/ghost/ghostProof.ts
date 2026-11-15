// What every ghost proof asserts of its chart (#1598), its page's numbers printed first as one JSON
// line, every failure listed at once. At rest, for each motion and cadence: the moved world's image
// the fresh world's past the floor nowhere — wake, mover, rim, room —, and no pixel of the wake past
// the room's signature once the pass's own forgetting images have passed. In motion: no pixel the
// mover left past the images the pass needs to forget it carries more of its signature than the
// room does anywhere. The chart is sound: its mover's signature reads above all of the room's, its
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

/** The cadences a ghost proof plays, images a second: the owner's 12 and 30, and 120, reached. */
const PROOF_CADENCES = [12, 30, 120]
/** The longest a proof may take: 21 small worlds, each opened and held in seconds. */
const WITHIN_MS = 1_800_000

/** Every failure of `read`, in words. */
function failuresOf(read: GhostReading) {
  const failures: string[] = []
  const { signature, moving } = read
  if (!signature || signature.mover <= signature.roomMax)
    failures.push(`the mover's signature reads under the room's: ${JSON.stringify(signature)}`)
  for (const played of read.cases) {
    const name = `${played.motion} at ${played.cadence}/s`
    const { rest } = played
    if (!played.startHeld || !played.holds) failures.push(`${name}: the view never held`)
    if (played.wakePixels === 0) failures.push(`${name}: the motion swept no wake`)
    const apart = Object.entries(rest.differing).filter(([, pixels]) => pixels > 0)
    if (apart.length)
      failures.push(`${name}, at rest: apart from the fresh world ${JSON.stringify(rest.differing)}`)
    if (rest.atForget !== 0)
      failures.push(
        `${name}: ${rest.atForget} wake pixels past the room's signature ${rest.forget} images after the stop (clear after ${rest.trail})`,
      )
    for (const instant of played.moving)
      for (const [age, band] of Object.entries(instant.bands))
        if (Number(age) >= moving && band.over > 0)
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
    const read = await runOnDawn(page.run, { id, cadences: PROOF_CADENCES }, pageErrors)
    const { worst, ...numbers } = read
    const where = worst && { score: worst.score, where: worst.where }
    console.log(JSON.stringify({ ...numbers, worst: where }))
    assert.deepEqual([...read.errors, ...pageErrors], [])
    const failures = failuresOf(read)
    if (failures.length) writeWorst(read)
    assert.deepEqual(failures, [])
  })
}
