// A still page beside a view drawn rarely, whose light is not settled (#1773): the main view's images are held, and filed as such.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { holdWebgpuFrame } from '../../frame/loop/hold.ts'
import { heldImage, quietRt } from '../../frame/loop/holdFrame.fixture.ts'
import { advanceImageNumber } from '../../frame/loop/imageNumber.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { frameSeries } from './frameSeries.ts'

installGpuGlobals()

// Mutant: the wait for the view beside said by `frameHeld`, red: 120 images held are filed as drawn, and none has a number.
test('the images held while a slow view beside is awaited are held images: none is drawn, each has its number', () => {
  const { device } = fakeDevice()
  const rt = heldImage(quietRt(), device)
  const panel = { gpu: {}, drawnBeside: 0, scheduled: true }
  Object.assign(rt.views, { mainImages: 0, persistent: [panel] })
  const flying = viewKey(panel.gpu)
  Object.assign(rt.bounce, {
    probes: { viewAwaited: (key: object) => key === flying, workingFor: () => false },
  })
  const series = frameSeries(),
    clock = { images: 0 },
    from = rt.run.images
  let drawn = 0
  for (let image = 1; image <= 120; image++) {
    rt.views.mainImages++
    const held = holdWebgpuFrame(rt, device)
    advanceImageNumber(rt.run, held, clock)
    if (series.push({ frameHeld: rt.run.frameHeld } as FrameMetrics, image)) drawn++
    assert.equal(rt.run.besideAwaited, true, 'said by its own signal')
  }
  assert.equal(drawn, 0)
  assert.deepEqual([rt.run.images - from, clock.images], [120, 120])
})
