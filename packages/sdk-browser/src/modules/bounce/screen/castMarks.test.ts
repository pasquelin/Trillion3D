// The probes the last image cast, which the pool marks the cells from (`lastCastProbes`): the view's
// record of that turn written over, never a record made at each image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ensureScreenProbeView, imageGeometry, type ScreenProbeView } from './view.ts'
import { lastCastProbes } from './frame.ts'

// Caught: a record made at each ask (`probesOf` returned a new object each image).
test("the probes the last image cast are the view's record of that turn, written over", () => {
  const { device } = fakeDevice()
  const settings = screenProbeSettings({})
  const view = (ensureScreenProbeView(undefined, device, [64, 64], settings) as ScreenProbeView)
  assert.equal(lastCastProbes(view), undefined, 'no image cast yet')
  const geometry = imageGeometry(view, [64, 64], settings)
  view.history = true
  const cast = lastCastProbes(view)!
  assert.equal(cast, view.marks[1 - view.turn], "the record of the last image's turn")
  assert.equal(lastCastProbes(view), cast, 'the same record at the next ask')
  assert.deepEqual(
    [cast.info, cast.uniform, cast.maxAdaptive, cast.tilesX, cast.rows],
    [view.resources.info[1 - view.turn], geometry.uniform, geometry.maxAdaptive, geometry.tilesX, geometry.rows],
  )
})
