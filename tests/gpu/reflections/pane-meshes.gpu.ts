// A pane shows, each apart, thin slats hung out of the image in front of it (`paneMeshesPage.ts`): the meshes' own fields meet its rays
// (`reflectionFrontMeshesOf`), whatever stands behind the pane: the grid lists the meshes about the pane too, not about the opaque surface
// alone. Before, the rays of a pane before a deep room were marched through the scene's field alone, whose 20 cm voxels hold the row as one
// wall. The expected image is analytic: the slats turned about the pane's plane, seen from the eye.
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/pane-meshes.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { Before, PaneReading } from './paneMeshesPage.ts'

/** The readings of every case, drawn once. */
async function drawn() {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'paneMeshesPage.ts'),
    'paneMeshes',
  )) as typeof import('./paneMeshesPage.ts')
  const errors: string[] = []
  const readings = (await runOnDawn(page.run, undefined, errors)) as PaneReading[]
  console.log(JSON.stringify(readings))
  assert.deepEqual(errors, [])
  for (const { gap, before, errors, held, covered, between } of readings) {
    assert.deepEqual(errors, [], `${gap} m, ${before}: the devices raised errors`)
    assert.ok(held, `${gap} m, ${before}: not held`)
    assert.ok(covered > 1000 && between > 1000, `${gap} m: the mirror image is too small to judge`)
  }
  return readings
}
const readings = drawn()
const of = async (...cases: Before[]) =>
  (await readings).filter(({ before }) => cases.includes(before))

test('a pane, near a wall or before a deep room, shows each of the thin slats the image does not hold, and the space between two, past the empty box of a wide mesh too', async () => {
  const seen = await of('nothing', 'arch')
  assert.equal(seen.length, 3)
  for (const { gap, before, covered, shown, between, filled } of seen) {
    const at = `${gap} m, ${before}`
    assert.ok(shown >= 0.9 * covered, `${at}: ${shown} of ${covered} pixels show them`)
    assert.ok(filled <= 0.1 * between, `${at}: ${filled} of ${between} pixels between two are lit`)
  }
})

// The wall's lower edge stands out of the image, ten centimetres over the slats': their feet show under it.
const hidden = ({ shown, covered }: PaneReading) =>
  assert.ok(shown <= 0.5 * covered, `${shown} of ${covered} pixels show the slats through the wall`)

test('a wall of a wide mesh hides the slats behind it from the pane', async () => {
  const [wall] = await of('wall')
  hidden(wall!)
})

test('a wall thinner than the voxel of its mesh hides them too', async () => {
  const [thin] = await of('thin')
  hidden(thin!)
})
