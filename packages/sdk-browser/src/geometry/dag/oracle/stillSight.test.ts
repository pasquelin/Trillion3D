// A still view's cut (`OCCLUSION_STILL`, `../shader/occlusionWgsl.ts`), its shipped text run as JavaScript: a box that passed the
// frustum is seen whatever pixel centres it covers — a jitter moves the centres by half a pixel, and a cut that stands for every
// image of the still view (`../cutStands.ts`) must keep a cluster small enough to fall between two centres on one image and cover one
// on the next —; no pyramid is read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OCCLUSION_STILL } from '../shader/occlusionWgsl.ts'
import { C, CULLED, SEEN, sight } from './sight.fixture.ts'

/** `boxSight` over a box that covers no pixel centre, under the occlusion word `occlusion`. */
const sightBetweenCentres = (occlusion: number) =>
  sight({ w: 3, pass: C.CUT_MAIN, occlusion, covers: false })

// Mutant: the still word not read in `boxSight`, red: the box between two centres culled.
test('a still view keeps a box that covers no pixel centre on this image; a cut in one pass culls it', () => {
  assert.equal(sightBetweenCentres(0).verdict, CULLED, 'one pass: the pixel centres cull')
  const still = sightBetweenCentres(OCCLUSION_STILL)
  assert.equal(still.verdict, SEEN, 'a still view: seen')
  assert.equal(still.read.pyramid, 0)
})
