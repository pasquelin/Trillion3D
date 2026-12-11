// An image composed onto the canvas alone, put on it again (`presentHeld`), is composed in the grade
// its view drew it in, as the display colour made fresh is (`freshDisplay`, `recomposeGraded`): the
// tone table baked first in that grade, or, for a view that drew no grade yet, the last bake
// submitted put back first — a frame dropped since may have left the table holding nothing known.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { CanvasOnly } from '../backend/state/gpu.ts'
import type { WebgpuView } from '../backend/state/view.ts'
import { settledRt } from './hold.fixture.ts'
import { presentHeld } from './present.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'

/** A settled session whose canvas shows an image composed onto it alone, its view's grade `grade`:
 *  what its lighting is asked as the image is put on the canvas again, in order. */
function heldImage(grade: WebgpuView['toneDrawn']) {
  const { device } = fakeDevice(),
    rt = settledRt(),
    asked: string[] = []
  const display = device.createTexture({
    size: [4, 4],
    format: 'rgba8unorm',
    usage: attachmentUsage(),
  })
  Object.assign(rt.gpu, {
    device,
    deferred: {
      recompose: () => void asked.push('composed'),
      toneLut: {
        encode: () => void asked.push('baked'),
        restore: () => void asked.push('put back'),
      },
    },
    presenter: {
      holds: () => false,
      targetView: () => display.createView(),
      composed() {},
      submitted() {},
    },
    displayTexture: display,
    displayView: display.createView(),
    composedDisplay: display,
    canvasOnly: {} as CanvasOnly,
    displaySize: [4, 4],
  })
  rt.run.imageRevision = 1
  rt.views.active.toneDrawn = grade
  return { put: () => presentHeld(rt, device, false), asked }
}

test('an image composed onto the canvas alone and put on it again is composed in its view’s grade, the last bake put back first where its view drew none yet', () => {
  const none = heldImage(undefined)
  assert.equal(none.put(), true, 'put on the canvas again')
  assert.deepEqual(none.asked, ['put back', 'composed'], 'no grade drawn yet: the last bake first')
  const graded = heldImage({
    values: {} as NonNullable<WebgpuView['toneDrawn']>['values'],
    rank: 0,
  })
  graded.put()
  assert.deepEqual(graded.asked, ['baked', 'composed'], 'baked in the grade its view drew it in')
})
