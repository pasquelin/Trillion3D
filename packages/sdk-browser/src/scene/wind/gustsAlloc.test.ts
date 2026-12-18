// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { WindGusts } from './gusts.ts'

// The gusts advanced image after image at the default frequency, a gust every 5 s: an image that
// draws none allocates nothing; a gust's draw (`#draw`) is too rare an event for the optimiser to
// compile, and the interpreter boxes its numbers — about 450 bytes a gust, one every 5 s —, so it
// is bounded by the gust, its draws counted, so that a draw grown heavier shows. The blades' image
// is measured without gusts (`blades/bladesFrameAlloc.test.ts`).
test('the gusts allocate nothing an image, and under a kilobyte a gust drawn', () => {
  const gusts = new WindGusts(3)
  let runs = 0,
    rises = 0,
    blowing = false
  const image = () => {
    gusts.advance(1 / 60, 0.2)
    const now = gusts.value > 0
    if (now && !blowing) rises++
    blowing = now
    runs++
  }
  for (let i = 0; i < 600; i++) image()
  const bytes = grown(image, [image])
  // The gusts a measured round draws, from the rate over every run.
  const drawn = (rises * SAMPLES) / runs
  assert.ok(drawn > 10, `${drawn} gusts a round`)
  assert.ok(bytes < 1024 * drawn, `${bytes} bytes over ${SAMPLES} images, ${drawn} gusts`)
})
