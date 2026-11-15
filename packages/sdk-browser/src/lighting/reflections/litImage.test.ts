// The one rule by which a ray takes its light from the view's last lit image where it meets the screen — the reflections' trace and
// the screen probes' (`screenTraceable`): the depth drawn, an image held, and no cut of the view since.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NEVER_SEEN } from '../../frame/backend/state/previousCamera.ts'
import { screenTraceable, type HeldImage } from './litImage.ts'

const held = (valid: boolean): HeldImage => ({
  valid,
  viewProjection: new Float64Array(16),
  size: [8, 4],
  preExposure: 1,
  jitter: [0, 0],
  image: valid ? 3 : NEVER_SEEN,
})

test('a ray reads the last lit image where the depth is drawn and an image of this view is held, never across a cut', () => {
  assert.equal(screenTraceable({ depthDrawn: true }, held(true)), true)
  assert.equal(screenTraceable({ depthDrawn: true, historyCut: false }, held(true)), true)
  assert.equal(
    screenTraceable({ depthDrawn: true, historyCut: true }, held(true)),
    false,
    'the image held is the view before the cut’s',
  )
  assert.equal(screenTraceable({ depthDrawn: true }, held(false)), false, 'none held')
  assert.equal(screenTraceable({ depthDrawn: false }, held(true)), false, 'no whole depth')
})
