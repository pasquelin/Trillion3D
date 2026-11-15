// A quiet view whose offsets sway with a moving clock: no image of it is still (`imageStill`), so its
// temporal history converges on nothing while the clock runs, and every image is drawn for that clock
// (`graphsAnimated`), never for a convergence that cannot end — `hiddenClocks.test.ts`'s member shown
// again, whose images all named `taaConverging` or what a change left unsettled once 298e06162e made
// such images not still. The clock stood, the images are still and the history converges on them,
// the view drawn for it till it is whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { temporalRt } from './hold.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { createPresentClasses, noteClass } from '../../gpu/core/presentClasses.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'
import { classReadingTime } from '../../materials/graph/offsetClocks.fixture.ts'

installGpuGlobals()

/** A quiet temporal view, its history not whole, the views drawing a class whose `output` reads the
 *  world's time, that time at 2 s; `moving(true)` has the view's last image drawn at another time,
 *  `moving(false)` at this one. */
function swayingView(output: 'worldPositionOffset' | 'emissive') {
  const { rt } = temporalRt()
  const drawnClasses = createPresentClasses()
  noteClass(drawnClasses, classReadingTime(output), 1)
  // The graphs the views draw read the world's time (`encodeMaterialPasses`).
  Object.assign(rt.vis, { drawnClasses, graphsAnimated: WORLD_TIME })
  Object.assign(rt.context, { worldClock: Float64Array.of(2) })
  const moving = (moves: boolean) => void (rt.run.drawnTime = moves ? 1 : 2)
  return { rt, moving }
}

test('a quiet view whose offsets sway with a moving clock is drawn for that clock; the clock stood, for its history till it is whole', () => {
  const { device } = fakeDevice()
  const { rt, moving } = swayingView('worldPositionOffset')
  moving(true)
  assert.equal(holdWebgpuFrame(rt, device), false, 'drawn')
  assert.equal(rt.run.drawnBecause, 'graphsAnimated', 'for the clock that sways it')
  moving(false)
  assert.equal(holdWebgpuFrame(rt, device), false, 'drawn')
  assert.equal(rt.run.drawnBecause, 'taaConverging', 'the clock stood: for its history')
})

test('a quiet view whose colour alone reads a moving clock is still: drawn for its history first, as ever', () => {
  const { device } = fakeDevice()
  const { rt, moving } = swayingView('emissive')
  moving(true)
  assert.equal(holdWebgpuFrame(rt, device), false, 'drawn')
  assert.equal(rt.run.drawnBecause, 'taaConverging')
})
