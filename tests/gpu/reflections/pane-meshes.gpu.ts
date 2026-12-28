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
import type { PaneReading } from './paneMeshesPage.ts'

test('a pane, near a wall or before a deep room, shows each of the thin slats the image does not hold, and the space between two', async () => {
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
  for (const { gap, covered, shown, between, filled } of readings) {
    assert.ok(covered > 1000 && between > 1000, `${gap} m: the mirror image is too small to judge`)
    assert.ok(shown >= 0.9 * covered, `${gap} m: ${shown} of ${covered} pixels show them`)
    assert.ok(
      filled <= 0.1 * between,
      `${gap} m: ${filled} of ${between} pixels between two are lit`,
    )
  }
})
