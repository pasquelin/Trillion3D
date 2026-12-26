// A pane shows, each apart, thin slats hung out of the image in front of it (`paneMeshesPage.ts`): the meshes' own fields meet its rays
// (`reflectionFrontMeshesOf`) where the surface behind the pane stands within the meshes' trace distance. Before, the pane's rays were
// marched through the scene's field alone, whose 20 cm voxels hold the row as one wall. The expected image is analytic: the slats turned
// about the pane's plane, seen from the eye. A pane before a deep room, whose cells list nothing near it, is read for the record.
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/pane-meshes.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { PaneReading } from './paneMeshesPage.ts'

test('a pane near a wall shows each of the thin slats the image does not hold, and the space between two', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'paneMeshesPage.ts'),
    'paneMeshes',
  )) as typeof import('./paneMeshesPage.ts')
  const errors: string[] = []
  const readings = (await runOnDawn(page.run, undefined, errors)) as PaneReading[]
  console.log(JSON.stringify(readings))
  assert.deepEqual(errors, [])
  for (const reading of readings) {
    assert.deepEqual(reading.errors, [], `${reading.gap} m: the devices raised errors`)
    assert.ok(reading.held, `${reading.gap} m: not held`)
  }
  const near = readings[0]!
  assert.ok(near.covered > 1000 && near.between > 1000, 'the mirror image is too small to judge')
  assert.ok(near.shown >= 0.9 * near.covered, `${near.shown} of ${near.covered} pixels show them`)
  assert.ok(
    near.filled <= 0.1 * near.between,
    `${near.filled} of ${near.between} pixels between two are lit`,
  )
})
