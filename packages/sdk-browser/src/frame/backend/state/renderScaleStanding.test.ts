import test from 'node:test'
import assert from 'node:assert/strict'
import { followStanding, scaleOfImage } from './renderScale.ts'
import { settledRt } from '../../loop/hold.fixture.ts'

// A view stands once its camera has not moved for three images, or never, whatever its scene does:
// its image is drawn at the most, measured there (`scaleOfImage`), as the display's default draws it,
// within the page's throttle. A camera that moves at an image's entry ends it at once.
test('a view stands after three images of a still camera, whatever its scene does', () => {
  const rt = settledRt()
  Object.assign(rt.setup, { viewport: [4, 4] })
  // The camera's moves alone, as the frame entry counts them (`ViewHold.moves`).
  const gate = { moves: 0, revisions: rt.run.gate.revisions }
  Object.assign(rt.run, { gate })
  // The controller asks less than the most: a standing image is told by its scale.
  Object.assign(rt.views.active.scale, { wanted: () => 0.55 })
  const stands = () => scaleOfImage(rt, false).scale === 1
  assert.equal(rt.views.active.scale.bounds.auto, true, 'the default is the dynamic scale')
  followStanding(rt)
  assert.equal(stands(), true, 'a camera that never moved stands at once')
  gate.moves++
  assert.equal(stands(), false, 'a move at the entry ends it at once')
  followStanding(rt)
  followStanding(rt)
  assert.equal(stands(), false, 'moved, then two images')
  rt.vis.graphsAnimated = true
  gate.revisions.scene++
  gate.revisions.view++
  followStanding(rt)
  assert.equal(stands(), true, 'three, a scene that moves and a view the engine replaced aside')
  assert.equal(scaleOfImage(rt, false).scale, 1, 'at the most')
  rt.views.main.scale.rules.dynamicResolutionThrottlingMaxPercent = 60
  assert.equal(scaleOfImage(rt, false).scale, 0.6, 'within the throttle')
  // A move counted on an image the hold kept, which counts no image: the custom depth's call ahead
  // of the next entry sees it too, and the image it sizes moves.
  gate.moves++
  assert.equal(scaleOfImage(rt, false, true).scale, 0.55, 'ahead, after a held move')
  assert.equal(stands(), false, 'and at the entry')
})
