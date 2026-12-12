// The run-time proxy's family reads its grid in the image the engine drew: under a render scale below 1 the image
// is drawn in the corner of targets kept at the larger size they were made at (`renderedSize`), so the grid's
// pixels are those of the drawn size, read at the target's own row stride (`gridTexels`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { gridPixels, gridTexels } from './runtimeFamilyCases.ts'

test('the grid of an image drawn in the corner of a wider target reads its texels at the target’s row stride', () => {
  const drawn = gridPixels(60, 30)
  const texels = gridTexels(100, 60, 30)
  assert.equal(texels.length, drawn.length)
  for (const [k, [i, j]] of drawn.entries()) assert.equal(texels[k], j * 100 + i)
  // Drawn at the target's whole size, the stride is the image's own.
  assert.deepEqual(
    gridTexels(60, 60, 30),
    drawn.map(([i, j]) => j * 60 + i),
  )
})
