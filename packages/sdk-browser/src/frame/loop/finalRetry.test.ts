// The noise's clock and the settling count the images drawn (#1618): the final image of a view's
// establishment asked and not drawn — its cut held, its encode thrown, nothing submitted — moves
// neither (`advanceImageNumber`), so its retry is that very final image, drawn at the noise's
// canonical phase (index 0) and told `noiseFinal`: two worlds reaching the same view give the same
// image whatever frame failed on the way.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawFinalImage, temporalRt } from './hold.fixture.ts'
import { deferredLightingHarness } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { holdWebgpuFrame, imageNotDrawn } from './hold.ts'
import { advanceImageNumber } from './imageNumber.ts'
import { isFinalImage } from '../render/finalImage.ts'
import { imagesSinceChange, noiseFrame } from '../render/noiseFrame.ts'
import { NOT_DRAWN, VERDICT } from '../../diagnostic/why/names.ts'

test('a final image not drawn is drawn again as the final one, at the noise index 0', () => {
  const { rt, frame } = temporalRt()
  const { device } = deferredLightingHarness()
  Object.assign(frame, { hasHistory: true, accumulated: 22, sample: 0 })
  let retried = false
  drawFinalImage(rt, device, (final) => {
    if (!final || retried) return
    retried = true
    const since = imagesSinceChange(rt.run)
    // The final image fails: asked, not drawn.
    imageNotDrawn(rt, NOT_DRAWN.unsubmitted)
    advanceImageNumber(rt.run, false, rt.timing.clock, false)
    assert.equal(imagesSinceChange(rt.run), since, 'no image drawn: none counted since the change')
    assert.equal(holdWebgpuFrame(rt, device), false, 'asked again')
    assert.ok(isFinalImage(rt.run), 'the final image still')
    assert.equal(noiseFrame(rt), 0, 'at the canonical phase')
    assert.equal(rt.run.imageAsked.verdict, VERDICT.noiseFinal, 'asked as the final one')
  })
  assert.ok(retried, 'the final image was retried')
  assert.equal(rt.run.frameVerdict, 'noiseFinal', 'told final once drawn')
})
