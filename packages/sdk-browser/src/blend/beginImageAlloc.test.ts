// An image beginning its layers (`beginImage`, `translucency.ts`), run at every image: the targets and the late ones
// forgotten, nothing composed, and nothing made — measured as the optimiser compiles it, escape analysis off, on a
// process of its own (`heapGrowth.fixture.ts`, imported first). It made a list of the two sets at each image.
import { grown, SAMPLES } from '../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { beginImage, type TranslucencyTargets } from './translucency.ts'

test('an image beginning its layers makes nothing, both sets forgotten', () => {
  const late = { phase: 'shown', composed: true } as unknown as TranslucencyTargets
  const targets = { phase: 'drawn', composed: true, late } as unknown as TranslucencyTargets
  const image = () => beginImage(targets)
  image()
  assert.deepEqual(
    [targets.phase, targets.composed, late.phase, late.composed],
    ['idle', false, 'idle', false],
  )
  const bytes = grown(image, [image, beginImage]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
