// The shadows of a ground after its load are those of a redraw of every page (#1728): the pages drawn
// while only its coarse clusters were resident, higher than the ground then shown, are drawn again as
// the finer ones land, and leave no dark patch on the flat. A plain that rises to dunes, under a sun
// and under a spot (`coarseLoadPage.ts`). The witness opens the same world with the redraw off
// (`shadowInvalidateOnLodDelta: false`): under the sun it must keep the patches, else the load drew no
// page from a coarse level and the proof says nothing.
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/coarse-load.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

/** Levels two images of one state may differ by: a page drawn again lands in another slot of the
 *  pool, which its filter reads a rounding apart. */
const BOUND_LEVELS = 4

test('the shadows of a plain with dunes after its load are those of a forced redraw, under a sun and a spot', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'coarseLoadPage.ts'),
    'coarseLoad',
  )) as typeof import('./coarseLoadPage.ts')
  const errors: string[] = []
  const readings = await runOnDawn(page.run, undefined, errors)
  console.log(JSON.stringify(readings))
  assert.deepEqual(errors, [])
  for (const [lamp, { cured, kept }] of Object.entries(readings)) {
    assert.deepEqual([cured.held, kept.held], [true, true], `${lamp}: every view held`)
    assert.ok(
      cured.maxChannelError <= BOUND_LEVELS,
      `${lamp}: ${cured.differing} pixels differ from the redraw, by up to ${cured.maxChannelError}`,
    )
  }
  assert.ok(
    readings.sun.kept.maxChannelError > BOUND_LEVELS,
    'the witness keeps the patches: the load drew pages from a coarse level',
  )
})
