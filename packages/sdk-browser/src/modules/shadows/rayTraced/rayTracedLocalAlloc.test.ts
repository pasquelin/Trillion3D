// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { queueDenoise } from './rayTracedLocal.ts'

// The denoiser's jobs of a ray traced shadow call are held and written in place, a sun's place in
// the suns' mask with its job: an image queues its lights allocating nothing, where each made a
// list, a record a light and a place a sun.

const view = (name: string) => ({ label: name }) as unknown as GPUTextureView
const visibility = [view('v0'), view('v1'), view('v2')]
const hits = [view('h0'), view('h1'), view('h2')]
const suns = [
  { mask: view('suns'), slot: 0 },
  { mask: view('suns'), slot: 3 },
]
const RECT = [0, 0, 64, 32] as const

/** One image's queue: two suns, then a local light. */
function image(i: number) {
  queueDenoise(0, 'sun0', 0, undefined, visibility[0]!, hits[0]!, suns[0])
  queueDenoise(1, 'sun1', 1, undefined, visibility[1]!, hits[1]!, suns[1])
  return queueDenoise(2, i, 5, RECT, visibility[2]!, hits[2]!)
}

test("an image's denoise jobs are the records held, written again", () => {
  const first = image(0)
  const jobs = [...first]
  const again = image(1)
  assert.equal(again, first, 'one queue')
  for (let at = 0; at < 3; at++) assert.equal(again[at], jobs[at], `job ${at} held`)
  assert.deepEqual(again[1]!.sun, { mask: suns[1]!.mask, slot: 3 }, "a sun's place written")
  assert.equal(again[2]!.sun, undefined, 'a local light has none')
  assert.equal(again[2]!.rect, RECT)
  assert.equal(again[2]!.key, 1)
})

test('an image queues its ray traced lights for the denoiser allocating nothing', () => {
  image(0)
  const bytes = grown(image, [queueDenoise])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
