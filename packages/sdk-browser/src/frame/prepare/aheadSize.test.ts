// The size the main image about to be drawn takes (`aheadSize.ts`), which the views drawn before it for it are sized by:
// in the targets the image's entry swaps in where the device granted some aside (`swapAsideTargets`: made and granted,
// whatever else its grant says), else in those in place — one rule for both (`sizeDrawnIn`), the one the image's entry
// draws by (`renderedSize`). Mutant, red: the targets aside read only once their grant also says it settled, which the
// swap does not ask.
import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime } from '../../post/taa/frameScale.fixture.ts'
import { renderedSize, sizeDrawnIn } from '../backend/state/renderScale.ts'
import { renderExtent } from '../scale/renderScaleOption.ts'
import { aheadImageSize } from './aheadSize.ts'

/** A view of 640 × 360 under the bounds {0.5; 1}, its targets in place at the display's whole size, its controller
 *  lowered (`runtime`). */
const display = [640, 360]
const sized = () => {
  const { rt, moving } = runtime(undefined, display)
  return { rt, moving, size: [0, 0] }
}

test('with no targets aside, the size the targets in place give, as the image’s entry draws it', () => {
  const { rt, moving, size } = sized()
  aheadImageSize(rt, size)
  const drawn = [0, 0]
  renderedSize(rt, moving, drawn)
  assert.deepEqual(size, drawn)
  assert.deepEqual(size, [renderExtent(640, moving), renderExtent(360, moving)])
})

test('targets granted aside, the size they give, made at their own scale; asked and not granted, those in place', () => {
  const { rt, moving, size } = sized()
  const aside = {
    mode: 'aside',
    set: {},
    granted: true,
    settled: false,
    apart: true,
    width: 640,
    height: 360,
    renderWidth: 320,
    renderHeight: 180,
    scale: 0.5,
  }
  Object.assign(rt.gpu, { targetGrant: aside })
  aheadImageSize(rt, size)
  const drawn = Math.min(moving, 0.5)
  assert.deepEqual(size, [renderExtent(640, drawn), renderExtent(360, drawn)], 'granted: theirs')
  aside.granted = false
  aheadImageSize(rt, size)
  assert.deepEqual(size, [renderExtent(640, moving), renderExtent(360, moving)], 'not granted')
  // Not apart: their whole size.
  Object.assign(aside, { granted: true, apart: false })
  aheadImageSize(rt, size)
  assert.deepEqual(size, [320, 180])
})

test('one rule: apart, the scale up to the one the targets were made at; not apart, their whole size at 1', () => {
  const out = [0, 0]
  assert.equal(sizeDrawnIn(true, [320, 180], 0.5, [640, 360], 0.75, out), 0.5)
  assert.deepEqual(out, [renderExtent(640, 0.5), renderExtent(360, 0.5)])
  assert.equal(sizeDrawnIn(false, [320, 180], 0.5, [640, 360], 0.75, out), 1)
  assert.deepEqual(out, [320, 180])
})
